"""Procura de uma câmera que mudou de endereço (só as que têm ZELO_BUSCA_<n> no .env).

Câmera Wi-Fi sem reserva no roteador troca de IP quando o roteador reinicia, e some do Zelo.
Aqui o detector percorre a faixa configurada (no máximo 256 endereços, e só ela: nunca a rede
do DVR) e reconhece a câmera pelo que ela responde: a mesma porta aberta e o mesmo vídeo RTSP
com a senha e o caminho dela. De fora da rede da câmera o MAC não aparece — por isso o teste é
o vídeo, não o MAC. Achou uma só: troca o endereço (guardado fora do .env) e o stream religa
sozinho na tentativa seguinte.

Parado não custa nada: só roda quando o stream falha várias vezes seguidas (no máximo uma vez
a cada AUTO_CADA_S) ou quando alguém aperta o botão no painel.
"""

from __future__ import annotations

import base64
import hashlib
import ipaddress
import json
import re
import socket
import subprocess
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .config import Config, normaliza_mac, troca_host

MAX_ENDERECOS = 256
AUTO_CADA_S = 600.0  # busca automática: no máximo uma a cada 10 min por câmera
FALHAS_PARA_BUSCAR = 3  # tentativas seguidas sem vídeo antes de procurar sozinho
_PARALELO = 32
_PRAZO_PORTA_S = 1.5
_PRAZO_RTSP_S = 4.0


def candidatos(faixa: str) -> list[str]:
    """Endereços da faixa (CIDR IPv4 ou IPv6). Faixa grande demais é recusada: a busca é
    para a rede de uma câmera, não para varrer o que estiver ao alcance."""
    rede = ipaddress.ip_network(faixa.strip(), strict=False)
    if rede.num_addresses > MAX_ENDERECOS:
        raise ValueError(f"faixa com {rede.num_addresses} endereços (máximo {MAX_ENDERECOS})")
    if rede.num_addresses == 1:
        return [str(rede.network_address)]
    return [str(h) for h in rede.hosts()]


def _md5(s: str) -> str:
    return hashlib.md5(s.encode()).hexdigest()  # noqa: S324 (é o que o RTSP Digest pede)


def _pede(s: socket.socket, texto: str) -> str:
    s.sendall(texto.encode())
    dados = b""
    while b"\r\n\r\n" not in dados and len(dados) < 65536:
        parte = s.recv(4096)
        if not parte:
            break
        dados += parte
    cab, _, corpo = dados.partition(b"\r\n\r\n")
    m = re.search(rb"Content-Length:\s*(\d+)", cab, re.I)
    falta = min(int(m.group(1)), 65536) - len(corpo) if m else 0
    while falta > 0:
        parte = s.recv(4096)
        if not parte:
            break
        corpo += parte
        falta -= len(parte)
    return (cab + b"\r\n\r\n" + corpo).decode("latin-1", "replace")


def responde(url: str, prazo: float = _PRAZO_RTSP_S) -> bool:
    """A URL entrega vídeo? Um DESCRIBE do RTSP com a credencial da própria URL (Digest ou
    Basic). Não abre o stream: é uma pergunta e uma resposta."""
    p = urlsplit(url)
    host, porta = p.hostname or "", p.port or 554
    usuario, senha = unquote(p.username or ""), unquote(p.password or "")
    onde = f"[{host}]" if ":" in host else host
    alvo = f"rtsp://{onde}:{porta}{p.path}" + (f"?{p.query}" if p.query else "")

    def describe(n: int, aut: str = "") -> str:
        return (
            f"DESCRIBE {alvo} RTSP/1.0\r\nCSeq: {n}\r\nUser-Agent: zelo\r\n"
            f"Accept: application/sdp\r\n{aut}\r\n"
        )

    try:
        with socket.create_connection((host, porta), timeout=prazo) as s:
            s.settimeout(prazo)
            r = _pede(s, describe(1))
            if r.startswith("RTSP/1.0 401"):
                m = re.search(r'Digest realm="([^"]*)",\s*nonce="([^"]*)"', r)
                if m:
                    realm, nonce = m.groups()
                    ha1, ha2 = _md5(f"{usuario}:{realm}:{senha}"), _md5(f"DESCRIBE:{alvo}")
                    aut = (
                        f'Authorization: Digest username="{usuario}", realm="{realm}", '
                        f'nonce="{nonce}", uri="{alvo}", response="{_md5(f"{ha1}:{nonce}:{ha2}")}"\r\n'
                    )
                elif "Basic" in r:
                    aut = "Authorization: Basic " + base64.b64encode(f"{usuario}:{senha}".encode()).decode() + "\r\n"
                else:
                    return False
                r = _pede(s, describe(2, aut))
            return r.startswith("RTSP/1.0 200") and "m=video" in r
    except (OSError, ValueError):
        return False


def _porta_aberta(host: str, porta: int, prazo: float) -> bool:
    try:
        with socket.create_connection((host, porta), timeout=prazo):
            return True
    except OSError:
        return False


# Linha da tabela ARP, no Windows e no Linux: o endereço e a placa, em qualquer idioma.
_LINHA_ARP = re.compile(r"(\d{1,3}(?:\.\d{1,3}){3})\D+([0-9a-fA-F]{2}(?:[:-][0-9a-fA-F]{2}){5})")


def vizinhos() -> dict[str, str]:
    """Endereço -> placa de rede, da tabela ARP desta máquina (quem ela falou há pouco).

    Só enxerga a rede local: de fora dela o MAC não atravessa o roteador e isto volta vazio —
    aí a busca decide pelo vídeo, como sempre fez. Chamada só durante uma busca."""
    try:
        saida = subprocess.run(  # noqa: S603, S607 (comando fixo, sem shell)
            ["arp", "-a"], capture_output=True, text=True, timeout=5, check=False
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    tabela: dict[str, str] = {}
    for linha in saida.splitlines():
        achou = _LINHA_ARP.search(linha)
        if achou:
            mac = normaliza_mac(achou.group(2))
            if mac and mac != "ffffffffffff":  # difusão não é câmera nenhuma
                tabela[achou.group(1)] = mac
    return tabela


def mesma_placa(hosts: list[str]) -> bool:
    """Esses endereços são todos da MESMA câmera? Xiongmai às vezes atende no endereço novo do
    DHCP e no antigo ao mesmo tempo: duas respostas iguais, um aparelho só. Fora da rede dela
    (sem tabela ARP) a resposta é não, e quem chamou continua sem trocar nada no escuro."""
    tabela = vizinhos()
    placas = {tabela.get(h, "") for h in hosts}
    return len(placas) == 1 and "" not in placas


def procura(url: str, faixa: str, parar: threading.Event | None = None, mac: str = "") -> list[str]:
    """Endereços da faixa que respondem como a câmera da URL. Primeiro só a porta (barato,
    em paralelo); o RTSP com a senha vai só para quem tem a porta aberta. Com a placa dela
    conhecida (ZELO_MAC_<n>), o RTSP vai só para quem tem essa placa: além de separar duas
    câmeras de mesma senha, é menos conexão aberta à toa na rede do cliente."""
    p = urlsplit(url)
    porta = p.port or 554
    tabela = vizinhos() if mac else {}

    # Atalho: a máquina costuma já saber onde essa placa está (a câmera fala sozinha na rede).
    # Um DESCRIBE resolve, em vez de 254 conexões. Medido em 29/10: 12,7 s -> 0,1 s.
    conhecidos = [h for h, m in tabela.items() if m == mac]
    for h in conhecidos:
        if responde(troca_host(url, h)):
            return [h]

    hosts = [h for h in candidatos(faixa) if h not in conhecidos]

    def aberta(h: str) -> bool:
        return not (parar and parar.is_set()) and _porta_aberta(h, porta, _PRAZO_PORTA_S)

    with ThreadPoolExecutor(max_workers=_PARALELO) as pool:
        abertos = [h for h, ok in zip(hosts, pool.map(aberta, hosts)) if ok]
    if mac:
        # A placa é prova melhor que a senha — mas só vale onde ela aparece: a varredura acabou
        # de falar com esses endereços, então a tabela é relida aqui, já com as respostas novas.
        tabela = vizinhos()
        dela = [h for h in abertos if tabela.get(h) == mac]
        if dela:
            abertos = dela
    return [h for h in abertos if responde(troca_host(url, h))]


class Buscador:
    """Estado da busca de todas as câmeras: endereços achados (em arquivo, fora do .env),
    uma busca por câmera de cada vez e o intervalo das automáticas."""

    def __init__(self, cfg: Config, emite: Callable[[dict], None], arquivo: Path | None) -> None:
        self.cfg = cfg
        self._emite = emite
        self._arquivo = arquivo
        self._trava = threading.Lock()
        self._rodando: set[int] = set()
        self._ultima_auto: dict[int, float] = {}
        self._procura = procura  # trocável nos testes
        self.auto = True  # varredura sozinha quando a câmera some (chave no painel)

    def tem(self, channel: int) -> bool:
        return channel in self.cfg.busca and channel in self.cfg.urls

    def define_auto(self, ligado: bool) -> bool:
        """Liga/desliga só a busca SOZINHA; o botão do painel e o terminal continuam valendo
        sempre — é o que tira a câmera do escuro sem ninguém ir ao local."""
        mudou = self.auto != ligado
        self.auto = ligado
        return mudou

    def pede_todas(self, manual: bool = False) -> int:
        return sum(1 for ch in sorted(self.cfg.busca) if self.pede(ch, manual=manual))

    def pede(self, channel: int, manual: bool = False, agora: float | None = None) -> bool:
        """Começa uma busca em segundo plano. False = não é câmera com busca, já tem uma
        rodando, a busca sozinha está desligada, ou a última automática foi há menos de
        AUTO_CADA_S."""
        if not self.tem(channel) or (not manual and not self.auto):
            return False
        agora = time.time() if agora is None else agora
        with self._trava:
            if channel in self._rodando:
                return False
            if not manual and agora - self._ultima_auto.get(channel, -AUTO_CADA_S) < AUTO_CADA_S:
                return False
            if not manual:
                self._ultima_auto[channel] = agora
            self._rodando.add(channel)
        threading.Thread(target=self._roda, args=(channel, manual), daemon=True).start()
        return True

    def _roda(self, channel: int, manual: bool) -> None:
        def diz(estado: str, **mais: object) -> None:
            self._emite({"type": "busca", "channel": channel, "estado": estado, "manual": manual, **mais})

        try:
            diz("procurando")
            original = self.cfg.urls[channel][0]
            atual = urlsplit(self.cfg.rtsp_url(channel, 0)).hostname or ""
            achados = self._procura(original, self.cfg.busca[channel], mac=self.cfg.macs.get(channel, ""))
            if not achados:
                diz("nao_achou")
            elif atual in achados:
                diz("igual", endereco=atual)  # ela está onde sempre esteve: o problema é outro
            elif len(achados) > 1 and not mesma_placa(achados):
                diz("varias", quantas=len(achados))  # duas câmeras iguais: não escolhe no escuro
            else:
                self.define(channel, achados[0])
                diz("achou", endereco=achados[0])
        except Exception as erro:  # noqa: BLE001
            diz("erro", detalhe=self.cfg.mascara(str(erro))[:120])
        finally:
            with self._trava:
                self._rodando.discard(channel)

    def define(self, channel: int, host: str) -> None:
        """Passa a usar este endereço (ou volta ao do .env, se for o mesmo) e guarda.

        Tira também a escolha da sonda de rede: ela vale entre endereços que o .env conhece, e
        a busca acabou de provar onde a câmera está. Sem isso a escolha antiga ganhava desta
        (rtsp_url olha `escolhidos` primeiro) e a câmera continuava sem abrir."""
        self.cfg.escolhidos.pop(channel, None)
        if host == (urlsplit(self.cfg.urls[channel][0]).hostname or ""):
            self.cfg.enderecos.pop(channel, None)
        else:
            self.cfg.enderecos[channel] = host
        if self._arquivo:
            try:
                self._arquivo.write_text(
                    json.dumps({str(c): h for c, h in sorted(self.cfg.enderecos.items())}), encoding="utf-8"
                )
            except OSError:
                pass  # sem disco o endereço vale até reiniciar; a busca acha de novo


# Um só por processo, ligado em __main__ (o stream só precisa de `pede`).
ativo: Buscador | None = None


def pede(channel: int, manual: bool = False) -> bool:
    return ativo.pede(channel, manual) if ativo else False


def pede_todas(manual: bool = False) -> int:
    return ativo.pede_todas(manual) if ativo else 0


def define_auto(ligado: bool) -> bool:
    return ativo.define_auto(ligado) if ativo else False
