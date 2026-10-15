"""Quadros que chegam aos pares: é o ACK atrasado do Windows (15/10)?

Pela rede os quadros das câmeras chegam aos pares (0 ms e ~130 ms de intervalo) embora a câmera os
marque em intervalos certos. Hipótese: Nagle no transmissor (segura o pedaço final de cada quadro até
o ACK do anterior) + ACK atrasado do Windows (o Windows só confirma de 2 em 2 segmentos ou depois de
um timer): o fim do quadro N só sai quando os dados do N+1 forçam o ACK. Ver:
https://learn.microsoft.com/archive/blogs/nettracer/tcp-delayed-ack-combined-with-nagle-algorithm-can-badly-impact-communication-performance

Teste sem mexer no sistema: um cliente RTSP mínimo (RTP intercalado no TCP) que, num modo, pede ao
Windows para confirmar CADA segmento só neste socket (SIO_TCP_SET_ACK_FREQUENCY = 1) e, no outro,
deixa o padrão. Rodadas intercaladas; mede o intervalo entre quadros completos (bit de marcador do
RTP) na chegada. Só câmeras sem autenticação RTSP (as Xiongmai levam usuário/senha no caminho).
Uso (em apps/detector): .venv/Scripts/python ../../scripts/bateria/ack_rtsp.py <câmera> [segundos=12] [rodadas=2]
"""

import ctypes
import socket
import sys
import time
from urllib.parse import urlsplit

from zelo_detector.config import load_config

SIO_TCP_SET_ACK_FREQUENCY = 0x98000017  # _WSAIOW(IOC_VENDOR, 23)


def ack_um(s: socket.socket) -> bool:
    ws2 = ctypes.WinDLL("ws2_32")
    freq = ctypes.c_ulong(1)
    ret = ctypes.c_ulong(0)
    r = ws2.WSAIoctl(
        ctypes.c_size_t(s.fileno()),
        ctypes.c_ulong(SIO_TCP_SET_ACK_FREQUENCY),
        ctypes.byref(freq),
        ctypes.sizeof(freq),
        None,
        0,
        ctypes.byref(ret),
        None,
        None,
    )
    return r == 0


def pede(s: socket.socket, linhas: list[str]) -> str:
    s.sendall(("\r\n".join(linhas) + "\r\n\r\n").encode())
    dados = b""
    while b"\r\n\r\n" not in dados:
        dados += s.recv(4096)
    cab, _, resto = dados.partition(b"\r\n\r\n")
    texto = cab.decode(errors="replace")
    n = 0
    for ln in texto.split("\r\n"):
        if ln.lower().startswith("content-length:"):
            n = int(ln.split(":")[1])
    while len(resto) < n:
        resto += s.recv(4096)
    return texto + "\n" + resto[:n].decode(errors="replace")


def mede(url: str, seg: float, rapido: bool) -> list[float]:
    u = urlsplit(url)
    s = socket.create_connection((u.hostname, u.port or 554), timeout=8)
    ok = ack_um(s) if rapido else False
    if rapido and not ok:
        print("  (SIO_TCP_SET_ACK_FREQUENCY recusado)")
    base = url
    r = pede(s, [f"DESCRIBE {base} RTSP/1.0", "CSeq: 1", "Accept: application/sdp"])
    controle = None
    for ln in r.split("\n"):
        ln = ln.strip()
        if ln.startswith("m=video"):
            controle = ""
        elif controle == "" and ln.startswith("a=control:"):
            controle = ln.split(":", 1)[1]
            break
    alvo = controle if controle and controle.startswith("rtsp://") else f"{base.rstrip('/')}/{controle or ''}"
    r = pede(s, [f"SETUP {alvo} RTSP/1.0", "CSeq: 2", "Transport: RTP/AVP/TCP;unicast;interleaved=0-1"])
    sessao = next(ln.split(":", 1)[1].strip().split(";")[0] for ln in r.split("\n") if ln.lower().startswith("session:"))
    s.sendall(f"PLAY {base} RTSP/1.0\r\nCSeq: 3\r\nSession: {sessao}\r\nRange: npt=0.000-\r\n\r\n".encode())
    buf = b""
    quadros: list[float] = []
    t0 = time.time()
    s.settimeout(3)
    while time.time() - t0 < seg:
        buf += s.recv(65536)
        while True:
            if buf.startswith(b"RTSP/1.0"):
                fim = buf.find(b"\r\n\r\n")
                if fim < 0:
                    break
                buf = buf[fim + 4 :]
                continue
            if len(buf) < 4 or buf[0] != 0x24:
                i = buf.find(b"$")
                if i < 0:
                    buf = b""
                    break
                buf = buf[i:]
                if len(buf) < 4:
                    break
            canal, n = buf[1], int.from_bytes(buf[2:4], "big")
            if len(buf) < 4 + n:
                break
            pkt = buf[4 : 4 + n]
            buf = buf[4 + n :]
            if canal == 0 and len(pkt) >= 12 and pkt[1] & 0x80:  # marcador: fim do quadro
                quadros.append(time.time())
    s.close()
    return quadros


def resumo(q: list[float]) -> str:
    iv = sorted((b - a) * 1000 for a, b in zip(q, q[1:]))
    if not iv:
        return "sem quadros"
    p = lambda x: iv[min(len(iv) - 1, int(len(iv) * x))]  # noqa: E731
    colados = sum(1 for x in iv if x < 20)
    return f"{len(q) / ((q[-1] - q[0]) or 1):.1f} q/s | intervalo p10 {p(.1):.0f} p50 {p(.5):.0f} p90 {p(.9):.0f} max {iv[-1]:.0f} ms | colados (<20 ms) {100 * colados / len(iv):.0f}%"


if __name__ == "__main__":
    cam = int(sys.argv[1])
    seg = float(sys.argv[2]) if len(sys.argv) > 2 else 12
    rodadas = int(sys.argv[3]) if len(sys.argv) > 3 else 2
    cfg = load_config()
    url = cfg.rtsp_url(cam, cfg.subs(cam)[1])
    for r in range(rodadas):
        for rapido in (False, True):
            q = mede(url, seg, rapido)
            print(f"rodada {r + 1} {'ACK a cada segmento' if rapido else 'padrão do Windows  '}: {resumo(q)}", flush=True)
