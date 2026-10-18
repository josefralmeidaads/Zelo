"""Câmera RTSP de mentira, para testar uma câmera de endereço próprio (ZELO_RTSP_<n>) sem a
câmera de verdade: serve gravações por RTSP sobre TCP em 127.0.0.1, em laço e no ritmo do
vídeo, sem recodificar (H.264 ou H.265, os pacotes saem como estão no arquivo).

Uso (dentro de apps/detector):
  .venv/Scripts/python ../../scripts/rtsp-teste.py 8601=gravacoes/x.dav 8602=gravacoes/sub2-x.mkv
e no .env da pilha de teste:
  ZELO_RTSP_5=rtsp://teste:senha123@127.0.0.1:8601/v|rtsp://teste:senha123@127.0.0.1:8602/v

É um servidor RTSP mínimo (OPTIONS, DESCRIBE, SETUP em TCP intercalado, PLAY), o bastante
para o FFmpeg do detector: não confere senha nem fala UDP. Só para teste, só em 127.0.0.1.

RTSP_ATRASO_MS=<ms> (14/10): espera esse tempo ao aceitar a conexão e antes de cada resposta,
como a ida e volta do caminho até a câmera de verdade (DVR pelo Tailscale: ~50–60 ms). Sem
isso abrir a câmera aqui leva ~0 e o tempo de "abrir o ao vivo" não pode ser medido.
"""

from __future__ import annotations

import base64
import os
import socket
import struct
import sys
import threading
import time

import av
from av.bitstream import BitStreamFilterContext

MTU = 1400
ATRASO_S = max(0.0, float(os.environ.get("RTSP_ATRASO_MS", "0") or 0) / 1000)


def _nals(dados: bytes) -> list[bytes]:
    """Unidades de um pacote com códigos de início (Annex B)."""
    out, ini, i, n = [], -1, 0, len(dados)
    while i + 2 < n:
        if dados[i] == 0 and dados[i + 1] == 0 and (dados[i + 2] == 1 or (i + 3 < n and dados[i + 2] == 0 and dados[i + 3] == 1)):
            if ini >= 0:
                out.append(dados[ini:i])
            ini = i + (3 if dados[i + 2] == 1 else 4)
            i = ini
        else:
            i += 1
    if 0 <= ini < n:
        out.append(dados[ini:])
    return [u.rstrip(b"\x00") if u.endswith(b"\x00\x00") else u for u in out if u]


class Fonte:
    """Um arquivo lido em laço, entregando (tempo em s, quadro-chave, unidades)."""

    def __init__(self, arquivo: str) -> None:
        self.arquivo = arquivo
        c = av.open(arquivo)
        s = c.streams.video[0]
        self.codec = s.codec_context.name  # h264 | hevc
        self.largura, self.altura = s.width, s.height
        self.sps_pps: list[bytes] = []
        for _, _, nals in self._le(c, s):
            tipos = [self._tipo(u) for u in nals]
            if self.codec == "h264" and 7 in tipos and 8 in tipos:
                self.sps_pps = [nals[tipos.index(7)], nals[tipos.index(8)]]
            break
        c.close()

    def _tipo(self, u: bytes) -> int:
        return u[0] & 0x1F if self.codec == "h264" else (u[0] >> 1) & 0x3F

    def _le(self, c, s):
        ed = s.codec_context.extradata
        anexo_b = not ed or ed[:4] == b"\x00\x00\x00\x01" or ed[:3] == b"\x00\x00\x01"
        filtro = None if anexo_b else BitStreamFilterContext("h264_mp4toannexb" if self.codec == "h264" else "hevc_mp4toannexb", s)
        for pacote in c.demux(s):
            if pacote.size == 0 or pacote.dts is None:
                continue
            t, chave = float(pacote.dts * s.time_base), pacote.is_keyframe
            for p in filtro.filter(pacote) if filtro else [pacote]:
                yield t, chave, _nals(bytes(p))

    def quadros(self):
        while True:
            c = av.open(self.arquivo)
            try:
                yield from self._le(c, c.streams.video[0])
            finally:
                c.close()
            yield None  # fim da volta


def _rtp(fonte: Fonte, nal: bytes, seq: int, ts: int, ultimo: bool) -> list[bytes]:
    """Uma unidade -> pacotes RTP (inteira, ou fragmentada quando passa do MTU)."""

    def cab(marca: bool, n: int) -> bytes:
        return struct.pack("!BBHII", 0x80, 96 | (0x80 if marca else 0), n & 0xFFFF, ts & 0xFFFFFFFF, 0x5A454C4F)

    if len(nal) <= MTU:
        return [cab(ultimo, seq) + nal]
    out = []
    if fonte.codec == "h264":
        ind, tipo, corpo = bytes([(nal[0] & 0xE0) | 28]), nal[0] & 0x1F, nal[1:]
    else:
        ind, tipo, corpo = bytes([(nal[0] & 0x81) | (49 << 1), nal[1]]), (nal[0] >> 1) & 0x3F, nal[2:]
    partes = [corpo[i : i + MTU] for i in range(0, len(corpo), MTU)]
    for k, parte in enumerate(partes):
        fim = k == len(partes) - 1
        fu = bytes([tipo | (0x80 if k == 0 else 0) | (0x40 if fim else 0)])
        out.append(cab(ultimo and fim, seq + k) + ind + fu + parte)
    return out


def _cliente(con: socket.socket, fonte: Fonte, porta: int) -> None:
    con.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    if ATRASO_S:
        time.sleep(ATRASO_S)  # aperto de mão do TCP pelo caminho longo
    trava = threading.Lock()
    tocando = threading.Event()
    fim = threading.Event()

    def manda(dados: bytes) -> None:
        with trava:
            con.sendall(dados)

    def toca() -> None:
        seq, t0, inicio, base = 0, None, time.time(), 0.0
        ultimo_t = 0.0
        for item in fonte.quadros():
            if fim.is_set():
                return
            if item is None:  # nova volta do laço: o tempo continua crescendo
                base, t0, inicio = ultimo_t + 1 / 15, None, time.time()
                continue
            t, _chave, nals = item
            t0 = t if t0 is None else t0
            espera = (t - t0) - (time.time() - inicio)
            if espera > 1.0:  # buraco na gravação
                base, t0, inicio, espera = ultimo_t + 1 / 15, t, time.time(), 0.0
            if espera > 0:
                time.sleep(espera)
            ultimo_t = base + (t - t0)
            ts = int(ultimo_t * 90000)
            try:
                for k, u in enumerate(nals):
                    for p in _rtp(fonte, u, seq, ts, k == len(nals) - 1):
                        manda(b"$\x00" + struct.pack("!H", len(p)) + p)
                        seq += 1
            except OSError:
                return

    buf = b""
    try:
        while not fim.is_set():
            dados = con.recv(4096)
            if not dados:
                break
            buf += dados
            while buf:
                if buf[:1] == b"$":  # RTCP do cliente, intercalado: descarta
                    if len(buf) < 4:
                        break
                    n = struct.unpack("!H", buf[2:4])[0]
                    if len(buf) < 4 + n:
                        break
                    buf = buf[4 + n :]
                    continue
                if b"\r\n\r\n" not in buf:
                    break
                pedido, buf = buf.split(b"\r\n\r\n", 1)
                linhas = pedido.decode("latin-1").split("\r\n")
                metodo = linhas[0].split(" ")[0]
                cseq = next((x.split(":", 1)[1].strip() for x in linhas if x.lower().startswith("cseq:")), "0")
                base_url = f"rtsp://127.0.0.1:{porta}/v/"
                resp = ["RTSP/1.0 200 OK", f"CSeq: {cseq}"]
                corpo = ""
                if metodo == "OPTIONS":
                    resp.append("Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN, GET_PARAMETER")
                elif metodo == "DESCRIBE":
                    nome = "H264" if fonte.codec == "h264" else "H265"
                    sdp = ["v=0", "o=- 0 0 IN IP4 127.0.0.1", "s=zelo-teste", "t=0 0", "m=video 0 RTP/AVP 96", f"a=rtpmap:96 {nome}/90000"]
                    if fonte.codec == "h264":
                        extra = ""
                        if fonte.sps_pps:
                            extra = ";sprop-parameter-sets=" + ",".join(base64.b64encode(u).decode() for u in fonte.sps_pps)
                        sdp.append("a=fmtp:96 packetization-mode=1" + extra)
                    sdp.append("a=control:trackID=0")
                    corpo = "\r\n".join(sdp) + "\r\n"
                    resp += [f"Content-Base: {base_url}", "Content-Type: application/sdp", f"Content-Length: {len(corpo)}"]
                elif metodo == "SETUP":
                    resp += ["Transport: RTP/AVP/TCP;unicast;interleaved=0-1", "Session: 1;timeout=60"]
                elif metodo == "PLAY":
                    resp += ["Session: 1", "Range: npt=0.000-"]
                elif metodo == "TEARDOWN":
                    fim.set()
                if ATRASO_S:
                    time.sleep(ATRASO_S)
                manda(("\r\n".join(resp) + "\r\n\r\n" + corpo).encode("latin-1"))
                if metodo == "PLAY" and not tocando.is_set():
                    tocando.set()
                    threading.Thread(target=toca, daemon=True).start()
    except OSError:
        pass
    finally:
        fim.set()
        con.close()


def serve(porta: int, arquivo: str) -> None:
    fonte = Fonte(arquivo)
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", porta))
    s.listen(8)
    print(f"[rtsp-teste] {porta}: {fonte.codec} {fonte.largura}x{fonte.altura} de {arquivo}", flush=True)
    while True:
        con, _ = s.accept()
        threading.Thread(target=_cliente, args=(con, fonte, porta), daemon=True).start()


if __name__ == "__main__":
    for par in sys.argv[1:]:
        porta, _, arquivo = par.partition("=")
        threading.Thread(target=serve, args=(int(porta), arquivo), daemon=True).start()
    while True:
        time.sleep(3600)
