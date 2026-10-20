"""Rede das câmeras: Local, Externa ou Automático (20/10).

O conflito que isto resolve
---------------------------
A mesma máquina ora está DENTRO da rede das câmeras, ora fora. Fora, o caminho é o subnet
router do Tailscale. Dentro, a câmera está ao lado — mas a rota do túnel continua valendo,
porque o Windows escolhe a rota mais específica e, no empate, a de menor métrica (a do
Tailscale é 5; a da placa de rede, 35/40). Medido em 20/10 nesta máquina:

    10.0.0.31:554 (DVR)      pela rota padrão: sai por 100.64.135.122 (Tailscale)  28,1 ms
                             preso na placa de rede: sai por 192.168.1.151          14,7 ms
    192.168.1.104 (câmera 6, na MESMA rede desta máquina)  também sai pelo Tailscale

Resultado: dentro da rede local as câmeras passam pelo túnel e dependem do outro PC estar
ligado; e o endereço fixo no .env para de valer quando o DVR troca de IP por DHCP
(10.0.0.30 <-> 10.0.0.31). Em 20/10 o .env apontava para .30, que estava morto, e os canais
1 a 4 ficaram 36 min em "erro" enquanto o DVR respondia em .31.

O que este módulo faz
---------------------
Cada câmera pode ter mais de um endereço (DVR_HOST / ZELO_HOSTS_<n>, separados por vírgula).
A sonda pergunta a cada um, com a credencial da própria câmera, se ele entrega vídeo (o mesmo
DESCRIBE do busca.py) e por onde ele é alcançado:

    direto      a rota padrão já sai por uma placa desta máquina (está dentro da rede dela)
    tailscale   a rota padrão sai pela interface do Tailscale
    desvio      sai pelo Tailscale, MAS o endereço também responde preso na placa de rede:
                a câmera está ao lado e o túnel está no caminho à toa (o conflito acima)

O modo diz o que preferir; nenhum modo derruba câmera: sem endereço do caminho preferido
vale qualquer um que responda.

Custo
-----
Parado não custa nada: nenhum laço, nenhuma thread em espera. A sonda só roda quando o stream
falha seguidas vezes (mesmo gatilho do busca.py), quando o modo muda, pelo botão do painel,
e uma vez na partida — e só para câmera que tenha mais de um endereço ou que possa ter desvio.
Descobrir a origem da rota padrão não manda pacote nenhum (UDP connect); o teste de caminho
direto é um TCP na porta, não um stream.
"""

from __future__ import annotations

import ipaddress
import json
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from .busca import responde
from .config import Config, troca_host

MODOS = ("automatico", "local", "externa")
PADRAO = "automatico"
AUTO_CADA_S = 120.0  # sonda automática: no máximo uma a cada 2 min por câmera
FALHAS_PARA_SONDAR = 2  # tentativas seguidas sem vídeo antes de sondar sozinho
_PRAZO_PORTA_S = 1.5
_PRAZO_RTSP_S = 4.0
# Faixa que o Tailscale dá aos aparelhos (CGNAT). Sair por um endereço desta faixa é sair
# pelo túnel — não depende do nome da interface, que muda de máquina para máquina.
_TAILSCALE = ipaddress.ip_network("100.64.0.0/10")


def e_tunel(ip: str) -> bool:
    try:
        return ipaddress.ip_address(ip) in _TAILSCALE
    except ValueError:
        return False


def fontes_locais() -> list[str]:
    """Endereços IPv4 desta máquina que valem como "rede local": fora o loopback, o
    169.254.x (placa sem rede) e os do próprio Tailscale."""
    achados: list[str] = []
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        return achados
    for info in infos:
        ip = info[4][0]
        if ip in achados or e_tunel(ip):
            continue
        try:
            end = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if end.is_loopback or end.is_link_local:
            continue
        achados.append(ip)
    return achados


def origem_padrao(host: str) -> str:
    """Por qual endereço desta máquina a rota padrão sairia para chegar em `host`. UDP
    connect não manda pacote: é só a decisão de rota do sistema, de graça."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect((host, 9))
            return str(s.getsockname()[0])
    except OSError:
        return ""


def porta_abre(host: str, porta: int, origem: str = "", prazo: float = _PRAZO_PORTA_S) -> bool:
    """A porta aceita conexão? Com `origem`, a conexão é presa naquele endereço desta
    máquina — é assim que se pergunta "dá para chegar nela SEM o Tailscale?"."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(prazo)
    try:
        if origem:
            s.bind((origem, 0))
        s.connect((host, porta))
        return True
    except OSError:
        return False
    finally:
        s.close()


def tem_caminho_direto(host: str, porta: int, prazo: float = _PRAZO_PORTA_S) -> bool:
    """Este endereço responde preso a alguma placa desta máquina (sem passar pelo túnel)?"""
    return any(porta_abre(host, porta, origem=fonte, prazo=prazo) for fonte in fontes_locais())


@dataclass(frozen=True)
class Resposta:
    """O que uma sonda achou sobre um endereço."""

    host: str
    vivo: bool  # entregou vídeo no RTSP (com a credencial da câmera)
    caminho: str  # "direto" | "tailscale" | "sem"
    ms: float
    desvio: bool = False  # vai pelo túnel, mas também responde direto


def sonda(url: str, host: str, prazo: float = _PRAZO_RTSP_S, so_caminho: bool = False) -> Resposta:
    """Pergunta a um endereço se ele é a câmera, e por onde se chega nele.

    `so_caminho`: não abre RTSP, só olha a porta. É o que basta para a câmera que tem UM
    endereço — não há o que escolher, só o que informar (vai direto ou dá a volta). Câmera
    pequena não gosta de sessão RTSP a mais: a CareCam da chácara abre em 10 s quando a rede
    dela está ruim, e o Zelo não vai piorar isso para contar uma coisa que já sabe.
    """
    alvo = troca_host(url, host)
    porta = urlsplit(alvo).port or 554
    origem = origem_padrao(host)
    pelo_tunel = e_tunel(origem)
    comeco = time.perf_counter()
    vivo = porta_abre(host, porta, prazo=prazo) if so_caminho else responde(alvo, prazo=prazo)
    ms = (time.perf_counter() - comeco) * 1000
    if not vivo:
        return Resposta(host, False, "sem", ms)
    if not pelo_tunel:
        return Resposta(host, True, "direto", ms)
    # Vai pelo túnel: a câmera ainda pode estar ao lado (o conflito de 20/10).
    return Resposta(host, True, "tailscale", ms, desvio=tem_caminho_direto(host, porta))


def escolhe(modo: str, respostas: list[Resposta]) -> Resposta | None:
    """Qual endereço usar. A regra é de preferência, nunca de corte: um modo sem endereço do
    caminho que ele prefere fica com qualquer um que responda — câmera no ar vale mais."""
    vivos = [r for r in respostas if r.vivo]
    if not vivos:
        return None
    if modo == "local":
        preferidos = [r for r in vivos if r.caminho == "direto"]
    elif modo == "externa":
        preferidos = [r for r in vivos if r.caminho == "tailscale"]
    else:  # automatico: caminho direto primeiro, depois o que responde mais rápido
        preferidos = sorted(vivos, key=lambda r: (r.caminho != "direto", r.ms))
    return (preferidos or vivos)[0]


class Rede:
    """Modo de rede, endereço em vigor de cada câmera e as sondas (uma por câmera de cada vez).

    O endereço escolhido vai para `cfg.escolhidos`, que o `Config.rtsp_url` consulta antes de
    tudo, e é guardado em arquivo: depois de reiniciar, as câmeras sobem no endereço que
    funcionava, sem esperar sonda.
    """

    def __init__(
        self,
        cfg: Config,
        emite: Callable[[dict], None],
        arquivo: Path | None,
        modo: str = PADRAO,
    ) -> None:
        self.cfg = cfg
        self._emite = emite
        self._arquivo = arquivo
        self.modo = modo if modo in MODOS else PADRAO
        self._trava = threading.Lock()
        self._rodando: set[int] = set()
        self._ultima_auto: dict[int, float] = {}
        self._visto: dict[int, Resposta] = {}
        self._quando = 0.0
        self._sonda = sonda  # trocável nos testes
        self._carrega()

    # ── endereços ────────────────────────────────────────────────────────────────────────
    def candidatos(self, channel: int) -> list[str]:
        """Endereços configurados para esta câmera, na ordem do .env, sem repetir."""
        vistos: list[str] = []
        for host in self.cfg.hosts_camera(channel):
            if host and host not in vistos:
                vistos.append(host)
        return vistos

    def vale_sondar(self, channel: int) -> bool:
        """Sondar só faz sentido onde há escolha a fazer: mais de um endereço, ou um endereço
        que pode estar indo pelo túnel à toa."""
        return len(self.candidatos(channel)) > 1 or self.modo != "externa"

    # ── sonda ────────────────────────────────────────────────────────────────────────────
    def pede(self, channel: int, manual: bool = False, agora: float | None = None) -> bool:
        """Começa uma sonda em segundo plano. False = não há o que sondar, já tem uma
        rodando, ou (automática) a última foi há menos de AUTO_CADA_S."""
        if channel not in self.cfg.cameras or not self.vale_sondar(channel):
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
        threading.Thread(target=self._roda, args=(channel,), daemon=True).start()
        return True

    def pede_todas(self, manual: bool = False) -> int:
        return sum(1 for ch in self.cfg.cameras if self.pede(ch, manual=manual))

    def _roda(self, channel: int) -> None:
        try:
            url = self.cfg.urls.get(channel, ("", ""))[0] or self.cfg.rtsp_url(channel, 0)
            hosts = self.candidatos(channel)
            # Um endereço só: não há escolha a fazer, então nem abre RTSP (ver sonda()).
            so_caminho = len(hosts) == 1
            respostas = [self._sonda(url, host, so_caminho=so_caminho) for host in hosts]
            melhor = escolhe(self.modo, respostas)
            if melhor:
                self.define(channel, melhor)
        except Exception as erro:  # noqa: BLE001  (sonda nunca pode derrubar o detector)
            print(f"[rede] câmera {channel}: sonda falhou ({self.cfg.mascara(str(erro))[:100]})")
        finally:
            with self._trava:
                self._rodando.discard(channel)
            self.avisa()

    def define(self, channel: int, r: Resposta) -> None:
        """Passa a usar este endereço. Igual ao do .env: tira a escolha (volta ao padrão)."""
        self._visto[channel] = r
        self._quando = time.time()
        padrao = self.candidatos(channel)[:1]
        if padrao and r.host == padrao[0]:
            self.cfg.escolhidos.pop(channel, None)
        else:
            self.cfg.escolhidos[channel] = r.host
        self._grava()

    def define_modo(self, modo: str | None) -> bool:
        if modo not in MODOS or modo == self.modo:
            return False
        self.modo = modo
        self._grava()
        return True

    # ── estado para o painel ─────────────────────────────────────────────────────────────
    def estado(self) -> dict:
        cameras = []
        for ch in sorted(self.cfg.cameras):
            r = self._visto.get(ch)
            host = self.cfg.escolhidos.get(ch) or (self.candidatos(ch)[:1] or [""])[0]
            if not host:
                continue
            item: dict = {"channel": ch, "host": host, "candidatos": len(self.candidatos(ch))}
            if r and r.host == host:
                item["caminho"] = r.caminho
                item["ms"] = round(r.ms)
                if r.desvio:
                    item["desvio"] = True
            else:
                item["caminho"] = "sem" if r and not r.vivo else "direto" if not e_tunel(origem_padrao(host)) else "tailscale"
            cameras.append(item)
        with self._trava:
            sondando = sorted(self._rodando)
        return {
            "modo": self.modo,
            "cameras": cameras,
            **({"sondando": sondando} if sondando else {}),
            **({"quando": self._quando} if self._quando else {}),
        }

    def avisa(self) -> None:
        self._emite({"type": "rede", **self.estado()})

    # ── arquivo ──────────────────────────────────────────────────────────────────────────
    def _carrega(self) -> None:
        if not self._arquivo:
            return
        try:
            lido = json.loads(self._arquivo.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return
        except (OSError, ValueError) as erro:  # dizer por quê: catch mudo já apagou estado aqui
            print(f"[rede] escolha anterior ilegível ({erro}); começa pelo .env")
            return
        if not isinstance(lido, dict):
            print("[rede] escolha anterior fora do formato; começa pelo .env")
            return
        for texto, host in (lido.get("hosts") or {}).items():
            try:
                ch = int(texto)
            except (TypeError, ValueError):
                continue
            # só vale endereço que continua na lista do .env: o .env manda
            if isinstance(host, str) and host in self.candidatos(ch):
                self.cfg.escolhidos[ch] = host

    def _grava(self) -> None:
        if not self._arquivo:
            return
        try:
            self._arquivo.write_text(
                json.dumps(
                    {"modo": self.modo, "hosts": {str(c): h for c, h in sorted(self.cfg.escolhidos.items())}}
                ),
                encoding="utf-8",
            )
        except OSError as erro:
            print(f"[rede] não deu para guardar a escolha ({erro}); vale até reiniciar")


# Um só por processo, ligado em __main__ (o stream só precisa de `pede`).
ativo: Rede | None = None


def pede(channel: int, manual: bool = False) -> bool:
    return ativo.pede(channel, manual) if ativo else False
