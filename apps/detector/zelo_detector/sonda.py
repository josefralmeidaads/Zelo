"""Sonda de uma câmera que não está no DVR: acha os streams RTSP dela e diz o que cada um
entrega (codec, tamanho, quadros/s, kbps, intervalo entre quadros-chave, custo de decodificar)
e as linhas prontas para o `.env`. Não muda nada na câmera e fala só com o endereço pedido.

Uso (dentro de apps/detector; a senha é perguntada, nunca vai na linha de comando nem em log):
  .venv/Scripts/python -m zelo_detector.sonda 100.64.1.2             # procura os streams
  .venv/Scripts/python -m zelo_detector.sonda 100.64.1.2 --usuario admin --portas 8554,554
  .venv/Scripts/python -m zelo_detector.sonda --camera 5             # confere a ZELO_RTSP_5 do .env

Procura, nesta ordem: ONVIF (pergunta à câmera quais são os endereços; portas 6688, 80, 8899,
2020) e, se não houver, os caminhos RTSP comuns das câmeras do app CareCam Pro e parecidas
(porta 8554: /profile0 e /profile1). Fontes: docs/specs/camera-rtsp-propria.md.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import os
import re
import socket
import sys
import time
import urllib.request
from datetime import UTC, datetime
from urllib.parse import quote, urlsplit, urlunsplit

import av

from .config import load_config

PORTAS_RTSP = (8554, 554)
PORTAS_ONVIF = (6688, 80, 8899, 2020)
# Serviços que as câmeras do app CareCam Pro costumam deixar abertos na rede local e que são
# risco (desmonte de uma câmera da família, 2026: docs/specs/camera-rtsp-propria.md). A sonda
# só confere se a porta abre, para avisar; não fala com esses serviços.
PORTAS_DE_RISCO = {
    23: "telnet",
    1300: "serviço de comando que aceita ordens sem senha (CVE-2026-31077)",
}
CAMINHOS = {
    # /main e /sub: firmware ZJ_CG32-2201 (câmera da chácara), que não tem /profileN
    8554: ("/main", "/sub", "/profile0", "/profile1", "/profile2", "/profile3"),
    # Intelbras/Dahua fora do DVR (câmera IP avulsa) usa o mesmo caminho do DVR, canal 1
    554: (
        "/cam/realmonitor?channel=1&subtype=0",
        "/cam/realmonitor?channel=1&subtype=1",
        "/live/ch00_0",
        "/live/ch00_1",
        "/onvif1",
        "/onvif2",
        "/11",
        "/12",
    ),
}
_CRED = re.compile(r"(rtsps?://[^\s:/@]+:)[^\s@]+@")


def mascara(texto: str, senha: str = "") -> str:
    if senha:
        texto = texto.replace(senha, "***").replace(quote(senha, safe=""), "***")
    return _CRED.sub(r"\1***@", texto)


def porta_aberta(host: str, porta: int, prazo: float = 3.0) -> bool:
    try:
        with socket.create_connection((host, porta), timeout=prazo):
            return True
    except OSError:
        return False


def com_credencial(url: str, usuario: str, senha: str) -> str:
    """Põe usuário e senha (escapados) numa URL RTSP que veio sem eles."""
    p = urlsplit(url)
    if p.username or not usuario:
        return url
    onde = f"{quote(usuario, safe='')}:{quote(senha, safe='')}@{p.hostname}" + (f":{p.port}" if p.port else "")
    return urlunsplit((p.scheme, onde, p.path, p.query, p.fragment))


# ── ONVIF: só o bastante para perguntar os endereços dos streams ─────────────
def _soap(url: str, corpo: str, usuario: str, senha: str, prazo: float = 5.0) -> str:
    seguranca = ""
    if usuario:
        nonce = os.urandom(16)
        criado = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        resumo = base64.b64encode(hashlib.sha1(nonce + criado.encode() + senha.encode()).digest()).decode()  # noqa: S324
        seguranca = (
            '<s:Header><Security xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">'
            f"<UsernameToken><Username>{usuario}</Username>"
            '<Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">'
            f"{resumo}</Password>"
            '<Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">'
            f"{base64.b64encode(nonce).decode()}</Nonce>"
            f'<Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">{criado}</Created>'
            "</UsernameToken></Security></s:Header>"
        )
    envelope = f'<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">{seguranca}<s:Body>{corpo}</s:Body></s:Envelope>'
    req = urllib.request.Request(url, envelope.encode(), {"Content-Type": "application/soap+xml; charset=utf-8"})  # noqa: S310
    with urllib.request.urlopen(req, timeout=prazo) as r:  # noqa: S310
        return r.read().decode("utf-8", "replace")


def onvif(host: str, usuario: str, senha: str, portas: tuple[int, ...] = PORTAS_ONVIF) -> list[tuple[str, str]]:
    """[(descrição do perfil, url rtsp)] pelo ONVIF, ou [] se a câmera não responder."""
    for porta in portas:
        if not porta_aberta(host, porta):
            continue
        base = f"http://{host}:{porta}/onvif/"
        try:
            cap = _soap(base + "device_service", '<GetCapabilities xmlns="http://www.onvif.org/ver10/device/wsdl"><Category>Media</Category></GetCapabilities>', usuario, senha)
            m = re.search(r"Media>.*?XAddr>([^<]+)<", cap, re.S)
            media = m.group(1) if m else base + "media_service"
            # a câmera às vezes anuncia o endereço interno dela: fala sempre com o host pedido
            p = urlsplit(media)
            media = urlunsplit((p.scheme, f"{host}:{p.port or porta}", p.path, "", ""))
            perfis = _soap(media, '<GetProfiles xmlns="http://www.onvif.org/ver10/media/wsdl"/>', usuario, senha)
        except Exception as erro:  # noqa: BLE001
            print(f"  ONVIF na porta {porta}: {type(erro).__name__} ({mascara(str(erro), senha)[:70]})")
            continue
        achados = []
        for token, resto in re.findall(r'Profiles[^>]*token="([^"]+)"[^>]*>(.*?)</[^>]*Profiles>', perfis, re.S):
            cod = re.search(r"Encoding>([^<]+)<", resto)
            larg, alt = re.search(r"Width>(\d+)<", resto), re.search(r"Height>(\d+)<", resto)
            desc = f"perfil {token}: {cod.group(1) if cod else '?'} {larg.group(1) if larg else '?'}x{alt.group(1) if alt else '?'}"
            try:
                uri = _soap(media, f'<GetStreamUri xmlns="http://www.onvif.org/ver10/media/wsdl"><StreamSetup><Stream xmlns="http://www.onvif.org/ver10/schema">RTP-Unicast</Stream><Transport xmlns="http://www.onvif.org/ver10/schema"><Protocol>RTSP</Protocol></Transport></StreamSetup><ProfileToken>{token}</ProfileToken></GetStreamUri>', usuario, senha)
                m = re.search(r"Uri>([^<]+)<", uri)
                if m:
                    p = urlsplit(m.group(1).replace("&amp;", "&"))
                    achados.append((desc, urlunsplit((p.scheme, f"{host}:{p.port or 554}", p.path, p.query, ""))))
            except Exception as erro:  # noqa: BLE001
                print(f"  {desc}: sem endereço ({type(erro).__name__})")
        if achados:
            print(f"  ONVIF respondeu na porta {porta}: {len(achados)} perfil(is)")
            return achados
    return []


# ── RTSP: abre o stream e mede ───────────────────────────────────────────────
def mede(url: str, segundos: float = 6.0) -> dict | None:
    """Abre o stream como o detector abre e mede por `segundos`. None = não abriu."""
    opcoes = {"rtsp_transport": "tcp", "stimeout": "5000000", "analyzeduration": "200000", "probesize": "65536"}
    t0 = time.time()
    try:
        c = av.open(url, options=opcoes, timeout=(8.0, 5.0))
    except Exception as erro:  # noqa: BLE001
        return {"erro": f"{type(erro).__name__}: {mascara(str(erro))[:90]}"}
    try:
        s = c.streams.video[0]
        s.thread_type = "SLICE"
        s.codec_context.thread_count = 1
        abriu = time.time() - t0
        pacotes = quadros = octetos = 0
        chaves: list[float] = []
        decode = 0.0
        ini = time.time()
        for p in c.demux(s):
            if p.size == 0:
                continue
            agora = time.time()
            pacotes += 1
            octetos += p.size
            if p.is_keyframe:
                chaves.append(agora)
            t = time.perf_counter()  # 1 thread: tempo de relógio = tempo de CPU
            quadros += len(p.decode())
            decode += time.perf_counter() - t
            if agora - ini >= segundos:
                break
        dur = max(time.time() - ini, 0.001)
        cc = s.codec_context
        ed = cc.extradata or b""
        entre = [b - a for a, b in zip(chaves, chaves[1:])]
        return {
            "codec": cc.name,
            "perfil": cc.profile or "",
            "largura": s.width,
            "altura": s.height,
            "abriu_s": round(abriu, 2),
            "fps": round(quadros / dur, 1),
            "kbps": round(octetos * 8 / dur / 1000),
            "chave_s": round(sum(entre) / len(entre), 1) if entre else None,
            "decode_ms": round(decode * 1000 / max(quadros, 1), 2),
            "nucleo_pct": round(decode / dur * 100, 1),
            "audio": len(c.streams.audio),
            # o ao vivo econômico repassa o H.264 como veio: precisa de códigos de início
            "economico": cc.name == "h264" and (not ed or ed[:4] == b"\x00\x00\x00\x01" or ed[:3] == b"\x00\x00\x01"),
        }
    except Exception as erro:  # noqa: BLE001
        return {"erro": f"{type(erro).__name__}: {mascara(str(erro))[:90]}"}
    finally:
        c.close()


def _linha(desc: str, m: dict) -> str:
    if "erro" in m:
        return f"  {desc}: não abriu ({m['erro']})"
    chave = f"quadro-chave a cada {m['chave_s']} s" if m["chave_s"] else "quadro-chave: não deu para medir"
    return (
        f"  {desc}: {m['codec']} {m['perfil']} {m['largura']}x{m['altura']}, {m['fps']} quadros/s, {m['kbps']} kbps, "
        f"{chave}; abre em {m['abriu_s']} s; decodificar custa {m['decode_ms']} ms por quadro "
        f"({m['nucleo_pct']}% de um núcleo){'; com áudio' if m['audio'] else ''}"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description="Sonda de câmera RTSP fora do DVR")
    ap.add_argument("host", nargs="?", help="endereço da câmera (IP ou nome)")
    ap.add_argument("--usuario", default="admin")
    ap.add_argument("--portas", default="", help="portas RTSP a tentar (padrão 8554,554)")
    ap.add_argument("--camera", type=int, help="confere a ZELO_RTSP_<n> que já está no .env")
    ap.add_argument("--segundos", type=float, default=6.0)
    a = ap.parse_args()

    if a.camera:
        cfg = load_config()
        par = cfg.urls.get(a.camera)
        if not par:
            print(f"ZELO_RTSP_{a.camera} não está no .env (ou não começa com rtsp://).")
            return 2
        print(f"Câmera {a.camera} ({cfg.cameras[a.camera][1]}), como está no .env:")
        for papel, url in zip(("detecção", "ao vivo"), par):
            print(_linha(f"{papel} {cfg.mascara(url)}", mede(url, a.segundos) or {}))
        return 0
    if not a.host:
        ap.print_usage()
        return 2

    senha = os.environ.get("ZELO_SONDA_SENHA") or getpass.getpass(f"Senha do usuário {a.usuario} na câmera (Enter = sem senha): ")
    portas = tuple(int(p) for p in a.portas.split(",") if p.strip()) or PORTAS_RTSP
    print(f"Sondando {a.host} (usuário {a.usuario}); nada é alterado na câmera.")
    abertas = [p for p in portas if porta_aberta(a.host, p)]
    print(f"  portas RTSP abertas: {abertas or 'nenhuma'} (tentadas: {list(portas)})")
    risco = [f"{p} ({oque})" for p, oque in PORTAS_DE_RISCO.items() if porta_aberta(a.host, p, 2.0)]
    if risco:
        print("  ATENÇÃO, portas de risco abertas nesta câmera: " + "; ".join(risco) + ".")
        print("  Ela deve ficar numa rede só dela, sem acesso pela internet nem às outras máquinas.")

    candidatos = onvif(a.host, a.usuario, senha)
    if not candidatos:
        candidatos = [(f"porta {p} {c}", f"rtsp://{a.host}:{p}{c}") for p in abertas for c in CAMINHOS.get(p, ("/",))]
    if not candidatos:
        print("Nenhum stream para tentar: a câmera não responde em RTSP nem em ONVIF neste endereço.")
        print("Confira se o endereço é alcançável daqui e se a câmera tem RTSP/ONVIF (docs/specs/camera-rtsp-propria.md).")
        return 1

    bons: list[tuple[str, dict]] = []
    for desc, url in candidatos:
        m = mede(com_credencial(url, a.usuario, senha), a.segundos) or {}
        print(_linha(desc, m))
        if "erro" not in m:
            bons.append((url, m))
    if not bons:
        print("Nenhum stream abriu. Usuário/senha errados, ou esta câmera não serve RTSP.")
        return 1

    # detecção: o de mais pixels; ao vivo: o H.264 de menos pixels (o econômico precisa de H.264)
    det = max(bons, key=lambda x: x[1]["largura"] * x[1]["altura"])
    h264 = [b for b in bons if b[1]["economico"]]
    vivo = min(h264 or bons, key=lambda x: x[1]["largura"] * x[1]["altura"])

    def no_env(url: str) -> str:
        p = urlsplit(url)
        onde = f"{quote(a.usuario, safe='')}:<SENHA>@{p.hostname}" + (f":{p.port}" if p.port else "")
        return urlunsplit((p.scheme, onde, p.path, p.query, ""))

    print("\nPara o .env (troque <SENHA> pela senha da câmera; N = número da câmera no painel):")
    print(f'  ZELO_RTSP_N="{no_env(det[0])}|{no_env(vivo[0])}"')
    print('  ZELO_CAMERA_N="|Nome da câmera"')
    if not vivo[1]["economico"]:
        print("  Aviso: o stream do ao vivo não é H.264; no celular esta câmera fica no modo normal (JPEG).")
    if det[1]["altura"] > det[1]["largura"] * 0.75:
        print("  Aviso: imagem mais alta que 4:3 (duas lentes empilhadas?). A detecção perde precisão sem recorte por lente.")
    if det[1]["nucleo_pct"] > 12:
        print(f"  Aviso: decodificar o stream da detecção custa {det[1]['nucleo_pct']}% de um núcleo (o do DVR custa ~6%).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
