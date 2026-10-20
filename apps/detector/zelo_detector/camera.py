"""Leitura RTSP sob demanda com PyAV (TCP), detecção limitada e saída NDJSON.

Por canal, só fica aberta a conexão que alguém está usando:
- detecção ligada (máx. 4 câmeras, escolhido no painel) -> stream de detecção
  (o principal em `hibrido`), mesmo com o painel fechado;
- câmera aberta ao vivo no painel -> stream de exibição (o substream em `hibrido`);
- nenhum dos dois -> nenhuma conexão com o DVR: o painel mostra a última foto.
Em `principal`/`substream` os dois papéis usam o mesmo stream (uma conexão só).

A foto é o último quadro exibido, em PNG, capturada quando a câmera deixa de ser
assistida (a conexão ao vivo fecha). Não há foto periódica: câmera fechada não
custa nada. As caixas são normalizadas [0..1] e valem para qualquer tamanho.

"Último frame vence": se a detecção atrasar, pula frames em vez de enfileirar.
"""

from __future__ import annotations

import base64
import dataclasses
import json
import select
import socket
import struct
import sys
import threading
import time
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import av
import cv2
import numpy as np
from av.bitstream import BitStreamFilterContext
from av.codec.hwaccel import HWAccel

from . import busca, rede
from .fps import LARGURA_MENOR, QUALIDADE_ECON
from .avisos import _LETRA, AvisosCamera, foto_teste
from .config import Caixa, Config
from .dianoite import Seletor
from .estabiliza import ENTRA, FICA, PISO, Andando, Histerese
from .farol import Farol
from .model import Detection
from .movimento import Portao, mini_luma
from .recodifica import Recodificador
from .porte import Porte, regua_guardada
from .zoom import Zoom

# group por classe, espelha @zelo/protocol CLASS_GROUP
CLASS_GROUP = {"PESSOA": "pessoas", "CARRO": "veiculos", "MOTO": "veiculos", "CACHORRO": "animais"}

_RTSP_OPTS = {"rtsp_transport": "tcp", "stimeout": "5000000", "max_delay": "500000"}
# Prazos do PyAV (abrir, ler), medidos nas trocas de caminho do Tailscale (direto -> relay),
# em que o stream trava e não volta sozinho. Vídeo parado por troca:
#   11/10, 8 s nos dois, religar lento ................ 22–28 s
#   11/10, 5 s no ao vivo, religar em 0,3 s ........... ~15 s
#   12/10, mais a sondagem curta (abre em ~1 s) ....... ~13 s
#   12/10, 3 s no ao vivo e 4 s na detecção ........... ~9 s (13 trocas seguidas, todas iguais)
# Com reabrir custando ~1 s, esperar pouco e reabrir ganha de esperar o stream voltar: a
# detecção, que com 8 s ora atravessava a troca (5–8 s parada), ora caía (16–18 s), agora
# volta sempre em ~9 s.
_PRAZOS_VIVO = (8.0, 3.0)
_PRAZOS_DETECCAO = (8.0, 4.0)
# Câmera lenta para abrir (13/10: a da chácara, nos minutos ruins dela, levou 13,6 s para
# abrir e ficou parada porque toda tentativa estourava os 8 s): quem estoura o prazo de
# abrir sem chegar a transmitir ganha o dobro na próxima, até _ABRIR_MAX_S; transmitiu,
# volta aos 8 s. Menor que os 45 s da vigia (__main__._vigia), que acharia o stream travado.
_ABRIR_MAX_S = 30.0
# Pacote corrompido não derruba mais a conexão (13/10: a Recanto e canais do DVR caíam inteiros
# por um pacote ruim — "Invalid data found" — e levavam 1–2 s reconectando): o pacote é
# pulado e o decodificador se acerta no próximo quadro-chave. Muitos seguidos = stream
# estragado de verdade: reabre como antes.
_RUINS_MAX = 30
# Religar depois de uma queda: quase na hora se o stream vinha estável; ver _Stream.run.
_GOP_MAX = 64  # pacotes guardados do grupo de quadros atual (o DVR manda 30 por grupo)
_ESPERA_MIN_S = 0.3
_ESTAVEL_S = 20.0
# Sonda de caminho (13/10): depois de uma queda, em vez de reabrir o RTSP às cegas, o stream
# manda um pedido de conexão TCP novo a cada _SONDA_CADA_S e só reabre quando um deles é
# aceito. Por quê: numa troca de caminho do Tailscale o caminho fica morto ~6,5 s (relógio
# fixo do cliente: tailscale/wgengine/magicsock) e o Windows repete o pedido de conexão de uma
# abertura só depois de 1, 3 e 7 s — o ao vivo (prazo de 3 s) pedia aos 3,3, 4,3 e 6,3 s e só
# voltava a pedir aos 10,3 s. Com a sonda o primeiro pedido depois da volta sai em ≤ 0,3 s.
# Custa um punhado de pacotes de 60 bytes e nenhuma sessão RTSP a mais na câmera/DVR.
_SONDA_CADA_S = 0.3
_SONDA_VIVE_S = 2.5  # pedido sem resposta há mais que isso é abandonado
_SONDA_MAX = 6  # pedidos pendentes ao mesmo tempo
_SONDA_FALHA_S = 12.0  # tanto tempo sem caminho conta como uma tentativa falha (ver busca)


def sonda_caminho(alvo: tuple[str, int], parar: threading.Event, prazo_s: float, vivo=None) -> bool:
    """Espera a câmera aceitar uma conexão TCP: True assim que aceitar, False se o prazo
    acabar ou mandarem parar. Ritmo: _SONDA_CADA_S nos primeiros 15 s; depois 1 s (até 1 min
    do começo, quem conta é quem chama) — câmera desligada por horas não vira enxurrada."""
    try:
        fam, tipo, proto, _, ender = socket.getaddrinfo(alvo[0], alvo[1], type=socket.SOCK_STREAM)[0]
    except OSError:
        parar.wait(min(prazo_s, 1.0))
        return False
    inicio = time.time()
    pend: list[tuple[socket.socket, float]] = []
    proximo = 0.0
    try:
        while not parar.is_set():
            agora = time.time()
            if agora - inicio >= prazo_s:
                return False
            if vivo:
                vivo()
            if agora >= proximo and len(pend) < _SONDA_MAX:
                s = socket.socket(fam, tipo, proto)
                s.setblocking(False)
                s.connect_ex(ender)
                pend.append((s, agora))
                proximo = agora + _SONDA_CADA_S
            socks = [s for s, _ in pend]
            _, prontos, erros = select.select([], socks, socks, 0.1) if socks else ([], [], [])
            for s in prontos:
                if s.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR) == 0:
                    return True
            mortos = set(erros) | set(prontos) | {s for s, t in pend if agora - t > _SONDA_VIVE_S}
            for s in mortos:
                s.close()
            pend = [(s, t) for s, t in pend if s not in mortos]
            if not socks:
                parar.wait(0.05)
        return False
    finally:
        for s, _ in pend:
            s.close()

_stdout_lock = threading.Lock()

# Canais/subtypes em que a GPU não abriu o stream: passam a decodificar em software
# sem tentar a GPU a cada reconexão.
_sem_hw: set[tuple[int, int]] = set()


# Saída para o gateway: registros binários no stdout, [tipo 1 byte][u32 LE tamanho][dados].
#   J = mensagem JSON (fases, fotos);  F = quadro ao vivo já no formato que vai ao painel
#   ([u32 LE tamanho do cabeçalho][cabeçalho JSON][bytes do JPEG], o encodeFrameBin do
#   @zelo/protocol). O gateway só repassa os bytes do F: sem base64 nem JSON por quadro.
_SAIDA = sys.stdout.buffer


def _escreve(tipo: bytes, dados: bytes) -> None:
    with _stdout_lock:
        _SAIDA.write(tipo + struct.pack("<I", len(dados)) + dados)
        _SAIDA.flush()


def emit(obj: dict) -> None:
    """Mensagem JSON para o gateway (fases, fotos)."""
    _escreve(b"J", json.dumps(obj, separators=(",", ":")).encode("utf-8"))


def emit_quadro(cabecalho: dict, jpeg: bytes) -> None:
    """Quadro ao vivo: cabeçalho (FrameMsg sem o jpeg) + bytes do JPEG, sem base64.
    Serve também ao pacote H.264 (cabeçalho "video" + bytes do pacote)."""
    cab = json.dumps(cabecalho, separators=(",", ":")).encode("utf-8")
    _escreve(b"F", struct.pack("<I", len(cab)) + cab + jpeg)


# Ao vivo econômico (rede móvel). Medido em 11/10: o substream do DVR chega em H.264 a
# ~194 kbps por câmera e, redecodificado e mandado em JPEG, vira ~1.980 kbps — 10 vezes mais.
# Para o painel que pede (celular), o pacote H.264 é repassado como veio do DVR: sem conversão
# de cor nem JPEG aqui, 15 quadros/s, e quem decodifica é o navegador (WebCodecs).
_INICIO = b"\x00\x00\x00\x01"
_SEM_CAIXAS: list[dict] = []


def _anexo_b(extradata: bytes | None) -> bool:
    """O stream já vem com códigos de início (RTSP)? Arquivo mkv/mp4 vem em AVCC."""
    return not extradata or extradata[:4] == _INICIO or extradata[:3] == b"\x00\x00\x01"


def _codec_h264(extradata: bytes | None, pacote: bytes = b"") -> str:
    """"avc1.PPCCLL" (perfil, restrições, nível do SPS), como o navegador pede."""
    ed = extradata or b""
    if len(ed) >= 4 and ed[0] == 1:  # AVCC: [1][perfil][restrições][nível]
        return f"avc1.{ed[1]:02x}{ed[2]:02x}{ed[3]:02x}"
    for dados in (pacote[:256], ed):
        i = dados.find(b"\x00\x00\x01")
        while i >= 0 and i + 7 <= len(dados):
            if dados[i + 3] & 0x1F == 7:  # SPS
                return f"avc1.{dados[i + 4]:02x}{dados[i + 5]:02x}{dados[i + 6]:02x}"
            i = dados.find(b"\x00\x00\x01", i + 3)
    return "avc1.640015"  # High 2.1: o que o MHDX manda no substream


# Falhas seguidas da recodificação do econômico até a câmera voltar ao JPEG (até reiniciar).
_RECOD_FALHAS = 3


def _bgr(frame: av.VideoFrame) -> np.ndarray:
    """Quadro em BGR. threads=1: o padrão do swscale espalha a conversão em várias threads e
    gasta 4,2 ms de CPU para ganhar nada (0,9 ms de relógio nos dois casos); com uma thread
    são 0,8 ms de CPU e os mesmos pixels (medido em 11/10, 720p)."""
    return frame.to_ndarray(format="bgr24", threads=1)


def _pts_ms(obj) -> int | None:
    """Relógio da câmera (ms) de um quadro ou pacote, para o painel mostrar no compasso dela
    (FrameMsg.pts). None quando a câmera não marca o tempo."""
    pts, base = obj.pts, obj.time_base
    if pts is None or base is None:
        return None
    return int(round(pts * float(base) * 1000))


class _Cadencia:
    """Limita um evento a `hz` por segundo descartando frames, sem enfileirar.

    Avança o prazo em passos fixos em vez de medir desde o último disparo: com
    "agora - último >= intervalo", uma câmera a 15 fps com teto de 12 só passava
    1 frame em 2 (66 ms < 83 ms) e caía para 7,5 fps. Hz <= 0 = sem limite.

    `folga` (em quadros, só no ao vivo): quanto de atraso pode ser recuperado. Sem ela, todo
    quadro que chega um pouco atrasado empurra a vez seguinte e o próximo, que chega no
    horário, é descartado: a câmera da chácara (quadro-chave grande pelo Wi-Fi e pelo túnel,
    buracos de até 385 ms) dava 9 quadros/s em 8 de 31 segundos com 15,5 chegando (medido em
    12/10 com os instantes reais de chegada). Com folga a conta é a do "balde furado" (GCRA):
    na média nunca passa de `hz`, e depois de um atraso saem no máximo `folga` quadros
    juntos. Mesma medida com teto 15 e folga 2: média 14,7, pior segundo 12. A detecção não
    usa folga e continua exatamente como era.
    """

    def __init__(self, hz: float, folga: float = 0.0) -> None:
        self.intervalo = 1.0 / hz if hz > 0 else 0.0
        self.folga = folga * self.intervalo
        self.proximo = 0.0

    def define_hz(self, hz: float) -> None:
        """Troca o teto com o vídeo correndo (fps.Regente), mantendo a folga em quadros."""
        quadros = self.folga / self.intervalo if self.intervalo > 0 else 0.0
        self.intervalo = 1.0 / hz if hz > 0 else 0.0
        self.folga = quadros * self.intervalo

    def pronto(self, agora: float) -> bool:
        if self.folga > 0:
            if agora < self.proximo - self.folga:
                return False
            self.proximo = max(self.proximo, agora) + self.intervalo
            return True
        if agora < self.proximo:
            return False
        # max(): depois de um travamento, não dispara uma rajada para "recuperar"
        self.proximo = max(self.proximo + self.intervalo, agora)
        return True


@dataclass
class Toggles:
    pessoas: bool = True
    veiculos: bool = True
    animais: bool = False  # cachorro: só nas câmeras em que o painel ligar

    def any_on(self) -> bool:
        return self.pessoas or self.veiculos or self.animais


@dataclass
class Boxes:
    """Caixas mais recentes + custo da última inferência, compartilhado entre threads."""

    lista: list[dict] = field(default_factory=list)
    infer_ms: float = 0.0
    ts: float = 0.0  # instante do quadro de onde saiu a lista (vai ao painel como "bts")


@dataclass
class ChannelState:
    toggles: Toggles = field(default_factory=Toggles)
    boxes: Boxes = field(default_factory=Boxes)
    detectar: bool = False  # câmera escolhida para detecção (o gateway limita a 4)
    assistindo: bool = False  # algum painel com o ao vivo desta câmera aberto (em JPEG)
    h264: bool = False  # algum painel com o ao vivo econômico (pacotes H.264 do DVR)

    @property
    def vendo(self) -> bool:
        return self.assistindo or self.h264


# Latência (ZELO_RAPIDO). Medido em 11/10: o aviso esperava até 200 ms pela próxima detecção
# e mais 200 ms pela inferência de confirmação. Nas câmeras que avisam:
# - com a cena parada, o movimento é olhado a cada ACORDA_CADA quadros (miniatura de 0,03 ms)
#   e a inferência sai nesse quadro, sem esperar a vez no ritmo de 5/s;
# - quem acabou de pôr os pés numa ZONA é confirmado CONFIRMA_S depois (2 quadros), no máximo
#   uma vez a cada CONFIRMA_FOLGA_S por câmera para o ritmo não disparar com gente na borda;
# - (12/10) com alguém junto da borda de uma zona, até RAJADA_MAX inferências a mais, de 2 em
#   2 quadros, para ver o pé cruzar a linha sem esperar a vez (ZELO_ZONA_CEDO).
ACORDA_CADA = 3
# Só acorda quem está parado de verdade (PARADA_TICKS detecções seguidas sem movimento, ~1 s):
# em cena que mexe e para o tempo todo (planta ao vento) acordar a cada vez somava até 23%
# de inferências (medido no canal 4); assim fica o caso que importa — cena quieta, alguém entra.
PARADA_TICKS = 5
CONFIRMA_S = 0.066
CONFIRMA_FOLGA_S = 0.4
RAJADA_MAX = 8  # ~0,5 s no ritmo rápido; depois, ritmo normal até a situação mudar

# Sobreposição mínima com uma caixa ignorada para descartar a detecção. Alta o
# bastante para um veículo real passando na frente da placa (caixa bem menor)
# continuar sendo detectado.
IGNORAR_IOU = 0.5


def _iou(d, c: Caixa) -> float:
    x, y, w, h = c
    iw = max(0.0, min(d.x + d.w, x + w) - max(d.x, x))
    ih = max(0.0, min(d.y + d.h, y + h) - max(d.y, y))
    inter = iw * ih
    return inter / (d.w * d.h + w * h - inter + 1e-9)


# Caixa ignorada COM tipo ("não é veículo aqui", marcada a partir de um aviso): vale só para
# aquele grupo — a pessoa que passar ali continua sendo detectada — e por isso pode ser mais
# tolerante com o tamanho. Medido em 12/10 na câmera 3 à noite: a mesma pilha de mercadoria
# estourada de branco virou CARRO com caixas de 13x25% e de 24x63% do quadro (sobreposição de
# 0,2 entre elas); com a regra dos 50% uma das duas sempre escapava.
IGNORAR_TIPO_IOU = 0.3
TipoIgnorar = tuple[Caixa, str]  # (caixa, "pessoas" | "veiculos")


def _no_lugar(d, c: Caixa) -> bool:
    """A detecção é a mesma coisa que está na caixa ignorada? Sobreposição razoável, ou o
    centro dela dentro da caixa com uma cobrindo boa parte da outra."""
    if _iou(d, c) >= IGNORAR_TIPO_IOU:
        return True
    x, y, w, h = c
    cx, cy = d.x + d.w / 2, d.y + d.h / 2
    if not (x <= cx <= x + w and y <= cy <= y + h):
        return False
    inter = max(0.0, min(d.x + d.w, x + w) - max(d.x, x)) * max(0.0, min(d.y + d.h, y + h) - max(d.y, y))
    return inter >= 0.5 * d.w * d.h or inter >= 0.5 * w * h


def _forma(dets, largura: int, altura: int, alt_max: int) -> list:
    """Tira PESSOA minúscula e quadrada (13/10): pessoa dá caixa alta; abaixo de alt_max px de
    altura e com largura >= 0,9 da altura, quase sempre é objeto. Medido em 9 gravações (4.592
    caixas de pessoa): tirou só o capacete da Garagem (297 caixas, PESSOA 0,35–0,55 o dia todo)
    e nenhuma pessoa de verdade. ZELO_FORMA_PX=0 desliga."""
    return [
        d
        for d in dets
        if not (d.cls == "PESSOA" and d.h * altura < alt_max and d.w * largura >= 0.9 * d.h * altura)
    ]


# Velocidade das caixas (ZELO_CAIXA_ANDA): o mesmo objeto na inferência anterior é o da mesma classe com o
# centro mais perto, até VEL_CASA (carro rápido nem sobrepõe a caixa de 200 ms antes); abaixo de VEL_MIN
# é tremor da caixa, não movimento. Mesmas regras do medidor (scripts/bateria/avalia_caixa_canal.py).
VEL_CASA = 0.25
VEL_MIN = 0.05  # fração do quadro por segundo
VEL_DT_MAX = 1.0  # s: depois de um buraco maior que isso não estima
# Acima disso é casamento errado (outro objeto), não velocidade: o carro mais rápido atravessa o quadro
# em ~0,5 s. Visto na produção em 16/10: 4,5 quadros/s — a caixa pularia longe.
VEL_MAX = 2.0
# Detecção mais rápida com veículo andando (ZELO_DETECT_RAPIDO): quem conta como "andando", quanto tempo
# fica rápida depois do último e a trava pela inferência média da câmera (máquina apertada = volta).
RAPIDO_V = 0.1  # fração do quadro por segundo
RAPIDO_SEGURA_S = 1.0
RAPIDO_INF_MAX_MS = 60.0


def _veiculo_andando(lista: list[dict], v_min: float = RAPIDO_V) -> bool:
    return _vel_veiculo(lista) >= v_min


def _vel_veiculo(lista: list[dict]) -> float:
    """Velocidade (fração do quadro/s) do veículo mais rápido da lista; 0 sem veículo andando."""
    return max(
        ((d.get("vx", 0) ** 2 + d.get("vy", 0) ** 2) ** 0.5 for d in lista if d["cls"] in ("CARRO", "MOTO")),
        default=0.0,
    )


def _com_velocidade(agora: list[dict], antes: list[dict], dt: float, suave: float = 0.0) -> list[dict]:
    """vx/vy de cada caixa pela do mesmo objeto na inferência anterior. `suave` (ZELO_VEL_SUAVE, 17/10):
    peso da velocidade anterior do mesmo objeto — o tremor da caixa entre duas inferências não vira
    velocidade inteira."""
    if not antes or dt <= 0 or dt > VEL_DT_MAX:
        return agora
    out = []
    for d in agora:
        cx, cy = d["x"] + d["w"] / 2, d["y"] + d["h"] / 2
        melhor: tuple[float, dict] | None = None
        for a in antes:
            if a["cls"] != d["cls"]:
                continue
            dist = ((cx - a["x"] - a["w"] / 2) ** 2 + (cy - a["y"] - a["h"] / 2) ** 2) ** 0.5
            if dist <= VEL_CASA and (melhor is None or dist < melhor[0]):
                melhor = (dist, a)
        if melhor is not None:
            a = melhor[1]
            vx = (cx - a["x"] - a["w"] / 2) / dt
            vy = (cy - a["y"] - a["h"] / 2) / dt
            if suave > 0 and ("vx" in a or "vy" in a):
                vx = (1 - suave) * vx + suave * a.get("vx", 0.0)
                vy = (1 - suave) * vy + suave * a.get("vy", 0.0)
            if VEL_MIN <= (vx * vx + vy * vy) ** 0.5 <= VEL_MAX:
                d = {**d, "vx": round(vx, 3), "vy": round(vy, 3)}
        out.append(d)
    return out


def _filtra(
    dets, toggles: Toggles, ignorar: tuple[Caixa, ...] = (), tipadas: tuple[TipoIgnorar, ...] = ()
) -> list[dict]:
    # O modelo erra com convicção em objetos fixos (placa vira CARRO com 0,8), então
    # limiar de confiança não resolve; descarta só o que coincide com a caixa conhecida.
    return [
        {
            "cls": d.cls,
            "conf": round(d.conf, 3),
            "x": round(d.x, 4),
            "y": round(d.y, 4),
            "w": round(d.w, 4),
            "h": round(d.h, 4),
            **({"sub": d.sub} if getattr(d, "sub", "") else {}),
        }
        for d in dets
        if getattr(toggles, CLASS_GROUP[d.cls])
        and not any(_iou(d, c) >= IGNORAR_IOU for c in ignorar)
        and not any(g == CLASS_GROUP[d.cls] and _no_lugar(d, c) for c, g in tipadas)
    ]


class Canal:
    """Controla as conexões de uma câmera: abre e fecha streams conforme o uso."""

    def __init__(self, cfg: Config, channel: int, model: Seletor, state: ChannelState) -> None:
        self.cfg = cfg
        self.channel = channel
        self.model = model
        self.state = state
        self.detect_sub, self.display_sub = cfg.subs(channel)
        # Fechar o ao vivo espera cfg.vivo_espera_s (ver config): até quando o stream fica.
        self._fecha_vivo: float | None = None
        self._timer: threading.Timer | None = None
        # Resolução e compressão do vídeo normal: quem decide é o fps.Regente (painel ou
        # automático). "Menor" = ZELO_VIVO_LARGURA_<n>, ou 352 px se a câmera não tiver.
        self._larg_menor = cfg.vivo_largura.get(channel, LARGURA_MENOR)
        # O ao vivo desta câmera não pode ser repassado ao econômico (13/10: Garagem e Recanto
        # mandam HEVC, que o navegador não decodifica por esse caminho, e ficavam em "Abrindo…"
        # no celular): quem pediu o econômico recebe o vídeo normal (JPEG) desta câmera.
        self.sem_h264 = False
        # Câmera cujo ao vivo não é H.264 (HEVC): com painel econômico assistindo, recodifica
        # aqui em H.264 leve em vez de mandar JPEG (recodifica.py). Três falhas seguidas e
        # volta ao JPEG de antes (sem_h264).
        self._fonte_h264 = True
        self._recod: Recodificador | None = None
        self._recod_falhas = 0
        self._recod_cad = _Cadencia(cfg.display_fps, cfg.vivo_folga)
        # ...e esse JPEG, quando só painéis econômicos assistem, sai econômico também: imagem
        # menor, mais comprimida e a ZELO_ECON_HEVC_HZ quadros/s (padrão 10; medido em 13/10: 4G de
        # 8 Mbps 5,2 -> 15,9 quadros/s em todas, atraso 1.093 -> 74 ms; com 11 o atraso subiu).
        # (pilha real das 7 câmeras, 4G de 8 Mbps): com o JPEG cheio das duas HEVC o celular
        # recebia 4–5 quadros/s de TODAS as câmeras, com 1 s de atraso.
        self._econ_cad = _Cadencia(cfg.econ_hevc_hz or 15, cfg.vivo_folga)
        # Duas lentes empilhadas (Garagem): uma inferência por lente. Medido em 13/10 em 12 min
        # da Garagem com o 26s: quadros com pessoa 400 -> 465 (+16%), pessoas 453 -> 597; a
        # imagem inteira (640x720) entrava no modelo espremida em 341x384. Custa uma inferência a
        # mais por vez só nesta câmera.
        self._duas_lentes = channel in cfg.duas_lentes
        self._vivo_larg = 0
        self._jpeg_q = cfg.jpeg_quality
        # Falsos fixos a ignorar: os do .env (ZELO_IGNORAR_<canal>) mais os marcados pela tela.
        self._ignorar_env = cfg.ignorar.get(channel, ())
        self._ignorar = self._ignorar_env
        self._ignorar_tip: tuple[TipoIgnorar, ...] = ()  # marcadas a partir de um aviso
        self._lock = threading.Lock()
        self._streams: dict[int, _Stream] = {}
        self._det_cad = _Cadencia(max(cfg.detect_fps, 1))
        # ZELO_DETECT_RAPIDO: esta câmera detecta mais rápido enquanto há veículo andando
        self._rapido_hz = cfg.detect_rapido_fps if channel in cfg.detect_rapido else 0
        self._rapido_ate = 0.0
        self._rapido_alvo = 0.0  # ritmo rápido em vigor (o proporcional guarda o maior por um tempo)
        self._rapido_alto_ate = 0.0
        self._rapido_v = cfg.rapido_v
        self._rapido_segura = cfg.rapido_segura_s
        self._rapido_v_cheio = cfg.rapido_v_cheio
        self._rapido_inf_max = cfg.rapido_inf_max_ms
        self._det_hz = float(max(cfg.detect_fps, 1))
        self._inf_media = 0.0
        self._portao = Portao() if cfg.movimento else None
        self._farol = Farol() if cfg.farol else None
        # rótulo de caminhão só para quem tem porte de caminhão (ver porte.py)
        self._porte = Porte(cfg.miudo) if cfg.porte else None
        # A régua aprendida antes (de dia) vale agora: ela é geometria, não luz. Sem isto, numa
        # câmera por onde só passa caminhão a régua nunca enchia e o rótulo sumia de todos.
        if self._porte is not None:
            semeadas = self._porte.semeia(regua_guardada().get(str(channel), {}))
            if semeadas:
                print(f"[detector] canal {channel}: régua de porte em {semeadas} faixas", file=sys.stderr)
        self._preset_econ = cfg.econ_preset  # modo de recursos troca este (recursos.py)
        # Piso de confiança para CONTINUAR na tela (estabiliza.Histerese). Pode ser menor que o
        # FICA de sempre: aí o modelo precisa inferir até lá para a caixa fraca chegar aqui.
        self._fica = min(FICA, cfg.histerese_fica)
        self._histerese = (
            Histerese(cfg.histerese_anda, self._fica, cfg.histerese_falhas) if cfg.histerese else None
        )
        self._andando = Andando() if cfg.histerese and channel in cfg.andando else None
        self._fracas: list[Detection] = []  # abaixo de ENTRA nesta inferência (para Andando)
        self._rapido = cfg.rapido and self._portao is not None
        self._parada = 0  # detecções seguidas sem inferir (cena parada)
        self._salto = 0  # quadros desde a última olhada no movimento
        self._forca = False  # a próxima detecção infere mesmo sem movimento (confirmação)
        self._rajada = 0  # inferências seguidas no ritmo rápido (ver RAJADA_MAX)
        self._confirmou_em = -1e9
        self._grade: float | None = None  # vez regular guardada enquanto uma adiantada roda
        self._so_zona = False  # a adiantada pendente veio da borda da zona (não conta no aviso)
        # Avisos (grupos marcados) e zonas desenhadas desta câmera (comandos do gateway).
        self._avisos = AvisosCamera(channel, cfg.zona_cedo, cfg.foto_perto, cfg.zona_toque)
        self._grupos_aviso: set[str] = set()
        self._zonas: dict[str, list[tuple[float, float]]] = {}
        # Botão de teste do painel: (zona, pontos, prazo). O próximo quadro vira a foto.
        self._teste: tuple[str, list[tuple[float, float]], float] | None = None
        regiao = cfg.zoom.get(channel)
        self._zoom = Zoom(regiao) if regiao else None
        self._zoom_ultimas: list[Detection] = []
        # O zoom (gente miúda ao fundo) não acompanha o ritmo rápido dos veículos (17/10): no máximo
        # ZELO_ZOOM_HZ por segundo; 0 = a cada inferência, como antes.
        self._zoom_intervalo = 1.0 / cfg.zoom_hz if cfg.zoom_hz > 0 else 0.0
        self._zoom_t = -1e9
        self._vel_suave = cfg.vel_suave  # lida uma vez: a velocidade sai a cada inferência
        self._zoom_fracas: list[Detection] = []
        self._emit_cad = _Cadencia(cfg.display_fps, folga=cfg.vivo_folga)
        # Último quadro exibido ao vivo (imagem, caixas, instante): vira a foto
        # quando a câmera deixa de ser assistida.
        self._ultimo: tuple[np.ndarray, list[dict], float] | None = None
        # Só com painel econômico: o último quadro decodificado fica guardado sem converter
        # (vira BGR uma vez, na foto de quando fecham o ao vivo).
        self._ultimo_q: tuple[av.VideoFrame, float] | None = None
        # Ponte do ao vivo: até quando o stream de detecção cobre o ao vivo que está abrindo, e
        # o tamanho do quadro do ao vivo (para a ponte sair igual a ele; ver _emite_ponte).
        self._ponte_ate = 0.0
        self._vivo_dims: tuple[int, int] | None = None
        self._assistia = False
        self._vseq = 0
        self._pacotes = 0
        self._pac_t0 = time.time()
        self._pac_fps = 0.0
        self._codec_str = ""
        self._pac_boxes: list[dict] | None = None
        # Velocidade das caixas (ZELO_CAIXA_ANDA): lista e instante da inferência anterior.
        self._vel_ant: list[dict] = []
        self._vel_t = 0.0
        self._seq = 0
        self._emitidos = 0
        self._fps_t0 = time.time()
        self._fps = 0.0
        # Detecção numa thread própria (cfg.deteccao_a_parte): a leitura entrega o quadro e
        # segue; a thread de detecção pega sempre o mais novo ("último quadro vence"). Parada,
        # dorme na condição: custo zero.
        self._a_parte = cfg.deteccao_a_parte
        self._det_cv = threading.Condition()
        self._det_quadro: tuple[av.VideoFrame, float] | None = None
        self._det_thread: threading.Thread | None = None
        self._det_desde = 0.0  # inferindo desde (0 = parada): o cão de guarda olha
        self._det_erro_em = 0.0

    def detectando(self) -> bool:
        return self.state.detectar and self.state.toggles.any_on()

    def tem_zona(self) -> bool:
        """Alguma zona ligada nesta câmera (o gateway só manda as ligadas)."""
        return bool(self._zonas)

    def avisa(self) -> bool:
        """Esta câmera avisa pessoa/veículo/cachorro no celular."""
        return bool(self._grupos_aviso)

    def define_video(self, hz: int, menor: bool, economia: bool) -> None:
        """Vídeo normal: teto de quadros, resolução menor e JPEG mais comprimido (fps.Regente)."""
        self._emit_cad.define_hz(hz)
        self._vivo_larg = self._larg_menor if menor else 0
        self._jpeg_q = min(self.cfg.jpeg_quality, QUALIDADE_ECON) if economia else self.cfg.jpeg_quality

    def aplicar(self) -> None:
        """Abre o que falta e fecha o que ninguém usa. Chamado a cada mudança de estado."""
        with self._lock:
            agora = time.time()
            subs: set[int] = set()
            if self.detectando():
                subs.add(self.detect_sub)
            if self.state.vendo:
                subs.add(self.display_sub)
                self._fecha_vivo = None
            if self._assistia and not self.state.vendo:
                self._foto_final()  # fechou o ao vivo: o último quadro fica no painel
                if self.cfg.vivo_espera_s > 0:
                    self._fecha_vivo = agora + self.cfg.vivo_espera_s
            self._assistia = self.state.vendo
            if self._fecha_vivo is not None:
                if agora < self._fecha_vivo:
                    # ninguém vendo, mas o stream fica: sem painel não há conversão nem JPEG,
                    # só a leitura dos pacotes (~0,5 ms por quadro no substream)
                    subs.add(self.display_sub)
                    if self._timer is None or not self._timer.is_alive():
                        self._timer = threading.Timer(self._fecha_vivo - agora + 0.05, self.aplicar)
                        self._timer.daemon = True
                        self._timer.start()
                else:
                    self._fecha_vivo = None
            for sub in list(self._streams):
                if sub not in subs or not self._streams[sub].is_alive():
                    self._streams.pop(sub).stop()
            for sub in subs:
                if sub not in self._streams:
                    if (
                        sub == self.display_sub != self.detect_sub
                        and self.detect_sub in self._streams
                        and self.cfg.ponte_s > 0
                    ):
                        self._ponte_ate = agora + self.cfg.ponte_s
                    s = _Stream(self, sub)
                    self._streams[sub] = s
                    s.start()
            if not self.detectando():
                self.state.boxes.lista = []

    def stop(self) -> None:
        with self._lock:
            for s in self._streams.values():
                s.stop()
            self._streams.clear()

    def travado(self, agora: float, limite: float) -> bool:
        """Algum stream aberto desta câmera está sem sinal de vida há mais de `limite` s?
        Lido de outra thread sem trava: no pior caso vê um stream que acabou de fechar."""
        desde = self._det_desde
        return bool(desde and agora - desde > limite) or any(
            s.is_alive() and agora - s.sinal > limite for s in list(self._streams.values())
        )

    def phase(self, sub: int, phase: str, detail: str = "") -> None:
        # Em `hibrido` cada subtype tem um papel fixo; com um stream só, o papel
        # depende de alguém estar assistindo.
        if sub != self.display_sub:
            papeis = ("deteccao",)
        elif sub != self.detect_sub:
            papeis = ("video",)
        else:
            # Uma conexão só faz os dois papéis (câmeras de um stream): a fase vale para os dois.
            # Antes o rótulo dependia de alguém estar assistindo naquele instante, e um
            # "conectando" ficava preso no papel errado (13/10, visto na /saude).
            papeis = ("deteccao", "video")
        for kind in papeis:
            emit({"type": "phase", "channel": self.channel, "phase": phase, "detail": detail, "stream": kind})

    def on_frame(self, sub: int, frame: av.VideoFrame, codec: str) -> None:
        now = time.time()
        img: np.ndarray | None = None
        detectando = self.detectando()

        # Teste de alerta pedido no painel sem detecção nesta câmera: o quadro do ao vivo.
        # (Com detecção, quem tira é a detecção, do stream dela: 720p.) Parado custa uma
        # comparação por quadro.
        if self._teste is not None and not detectando:
            self._emite_teste(frame, now)

        if detectando and sub == self.detect_sub:
            if self._a_parte:
                self._entrega(frame, now)
            else:
                img = self._detecta(frame, now)

        self._exibe(sub, frame, codec, now, img, detectando)

    def _entrega(self, frame: av.VideoFrame, now: float) -> None:
        """Quadro do stream de detecção para a thread de detecção (a leitura não espera)."""
        with self._det_cv:
            self._det_quadro = (frame, now)
            self._det_cv.notify()
        if self._det_thread is None:
            self._det_thread = threading.Thread(
                target=self._laco_deteccao, name=f"deteccao-{self.channel}", daemon=True
            )
            self._det_thread.start()

    def _laco_deteccao(self) -> None:
        while True:
            with self._det_cv:
                while self._det_quadro is None:
                    self._det_cv.wait()
                frame, now = self._det_quadro
                self._det_quadro = None
            self._det_desde = time.time()
            try:
                if self.detectando():
                    self._detecta(frame, now)
            except Exception as err:  # noqa: BLE001 - a thread não pode morrer por um quadro
                if time.time() - self._det_erro_em > 30:
                    self._det_erro_em = time.time()
                    print(
                        f"[detector] canal {self.channel}: detecção falhou: "
                        f"{self.cfg.mascara(str(err))[:160]}",
                        file=sys.stderr,
                    )
            finally:
                self._det_desde = 0.0

    def _detecta(self, frame: av.VideoFrame, now: float) -> np.ndarray | None:
        """Detecção de um quadro do stream de detecção (no ritmo de detect_fps, com o portão de
        movimento e o ritmo rápido das zonas). Devolve o quadro em BGR se converteu."""
        st = self.state
        img: np.ndarray | None = None
        if self._teste is not None:
            self._emite_teste(frame, now)

        # detecção: no ritmo de detect_fps
        devido = self._det_cad.pronto(now)
        mini: np.ndarray | None = None
        if (
            not devido
            and self._rapido
            and self._parada >= PARADA_TICKS
            and self._avisos.ativo
        ):
            # Cena parada numa câmera que avisa: não espera a vez. Olha o movimento neste
            # quadro e, se houver, detecta já (a próxima volta ao ritmo normal).
            self._salto += 1
            if self._salto >= ACORDA_CADA:
                self._salto = 0
                mini = mini_luma(frame)
                assert self._portao is not None
                if self._portao.mexeu(mini):
                    devido = True
                    self._det_cad.proximo = now + self._det_cad.intervalo
        if devido:
            if mini is None:
                mini = mini_luma(frame) if self._portao or self._farol or self._zoom else None
            forca, self._forca = self._forca, False
            if forca and self._grade is not None:
                if self._grade > now:
                    self._det_cad.proximo = self._grade  # a vez regular continua na grade
                self._grade = None
            # Cena parada: mantém as caixas da última inferência e nem converte o quadro.
            if (
                forca
                or self._portao is None
                or mini is None
                or self._portao.precisa_inferir(mini, now)
            ):
                self._parada = 0
                img = _bgr(frame)
                t = time.time()
                if self._histerese is None:
                    dets = self._infere(img)
                else:
                    # Infere até FICA (PISO com Andando); fixos ignorados saem ANTES (nunca
                    # são "segurados").
                    todas = [
                        d
                        for d in self._infere(img, self._fica if self._andando is None else min(PISO, self._fica))
                        if not any(_iou(d, c) >= IGNORAR_IOU for c in self._ignorar)
                    ]
                    so_zona = forca and self._so_zona  # adiantada pela borda: não deixa rastro
                    dets = self._histerese.filtra([d for d in todas if d.conf >= self._fica], not so_zona, now)
                    if not so_zona:
                        self._fracas = [d for d in todas if d.conf < ENTRA]
                if self._zoom is not None and mini is not None:
                    # Adiantada só pela borda da zona: o zoom segue a regra de sempre (olha
                    # de novo se algo mexeu na região dele); só a confirmação o obriga.
                    dets = self._com_zoom(img, mini, now, dets, forca and not self._so_zona)
                if self._andando is not None:
                    dets = dets + self._andando.filtra(self._fracas + self._zoom_fracas, dets)
                st.boxes.infer_ms = (time.time() - t) * 1000
                if self._porte is not None:
                    dets = self._porte.ajusta(dets, now)
                if self.cfg.forma_px:
                    dets = _forma(dets, img.shape[1], img.shape[0], self.cfg.forma_px)
                lista = _filtra(dets, st.toggles, self._ignorar, self._ignorar_tip)
                if self._farol is not None and mini is not None:
                    lista += self._clarao(mini, lista)
                if self.cfg.caixa_anda:
                    lista = _com_velocidade(lista, self._vel_ant, now - self._vel_t, self._vel_suave)
                    self._vel_ant, self._vel_t = lista, now
                st.boxes.ts = now
                st.boxes.lista = lista
                if self._rapido_hz:
                    self._ritmo_rapido(lista, now, st.boxes.infer_ms)
            else:
                self._parada += 1
                self._salto = 0
                # Chave de Pessoas/Veículos desligada vale já, sem esperar a próxima inferência.
                # Cena parada: as caixas ficam, mas sem velocidade (senão o painel as andaria).
                st.boxes.lista = [
                    {k: v for k, v in d.items() if k not in ("vx", "vy")}
                    for d in st.boxes.lista
                    if getattr(st.toggles, CLASS_GROUP[d["cls"]])
                ]
            if self._avisos.ativo:
                # img só existe quando inferiu agora (cena parada não vira foto nova).
                so_zona = forca and self._so_zona
                for evento in self._avisos.atualiza(st.boxes.lista, now, img, so_zona):
                    emit(evento)
                if self._rapido and CONFIRMA_S > 0 and img is not None:
                    # A próxima inferência vem em 2 quadros, não em 200 ms, em dois casos:
                    # - confirmação: alguém foi visto agora pela 1ª vez com os pés dentro de
                    #   uma zona. É como sempre foi: puxa a vez seguinte (o ritmo segue dali),
                    #   conta como regular e sai no máximo uma a cada CONFIRMA_FOLGA_S;
                    # - borda: alguém ainda não alertado está com os pés junto de uma zona
                    #   que pode alertar. É inferência A MAIS e não deixa rastro: a vez
                    #   regular fica onde estava (_grade), o aviso comum e a histerese não a
                    #   contam (ver avisos.py). No máximo RAJADA_MAX seguidas (quem fica
                    #   parado na borda não deixa a câmera no ritmo rápido); a conta volta a
                    #   zero quando a situação passa.
                    # Orçamentos separados: quem esperava junto da linha gastava as da borda
                    # e, ao entrar, ficava sem a confirmação (medido em 12/10: um alerta
                    # perdido e dois 133 ms mais tarde).
                    if (
                        self._avisos.confirmar(now)
                        and now - self._confirmou_em >= CONFIRMA_FOLGA_S
                    ):
                        self._confirmou_em = now
                        self._forca = True
                        self._so_zona = False
                        self._grade = None
                        self._det_cad.proximo = min(self._det_cad.proximo, now + CONFIRMA_S)
                    elif not self._avisos.apressa(now):
                        self._rajada = 0
                    elif (
                        self._rajada < RAJADA_MAX
                        and now + CONFIRMA_S < self._det_cad.proximo - 0.02
                    ):
                        # (se a vez regular já vem em seguida, ela mesma serve)
                        self._rajada += 1
                        self._forca = True
                        self._so_zona = True
                        self._grade = self._det_cad.proximo
                        self._det_cad.proximo = now + CONFIRMA_S
        return img

    def _exibe(
        self,
        sub: int,
        frame: av.VideoFrame,
        codec: str,
        now: float,
        img: np.ndarray | None,
        detectando: bool,
    ) -> None:
        """Ao vivo: ponte, recodificação do econômico e JPEG do vídeo normal. `img` = o quadro
        já em BGR, se a detecção (na mesma thread) o converteu."""
        st = self.state
        decode_ms = 0.0
        # Ponte: o ao vivo desta câmera está abrindo (o DVR leva ~0,7 s para entregar o
        # substream pelo Tailscale) e o stream de detecção já está aqui, decodificado. O painel
        # recebe estes quadros até chegar o 1º do ao vivo de verdade (ver _emite_ponte).
        if sub == self.display_sub:
            self._ponte_ate = 0.0
            self._vivo_dims = (frame.width, frame.height)
        elif (
            self._ponte_ate > now
            and sub == self.detect_sub
            and (st.assistindo or st.h264)
            and self._emit_cad.pronto(now)
        ):
            self._emite_ponte(frame, img, now, codec, detectando)

        # vídeo ao vivo: só se algum painel está assistindo esta câmera
        if sub == self.display_sub and not self._fonte_h264:
            if st.h264 and not self.sem_h264:
                if self._recod_cad.pronto(now):
                    self._recodifica(frame, now)
            elif self._recod is not None:
                self._recod = None  # ninguém mais no econômico: a próxima vez começa do zero
        quer_jpeg = st.assistindo or (st.h264 and self.sem_h264)
        so_econ = quer_jpeg and not st.assistindo and self.cfg.econ_hevc_hz > 0
        cad = self._econ_cad if so_econ else self._emit_cad
        if sub == self.display_sub and quer_jpeg and cad.pronto(now):
            if img is None:
                t = time.time()
                img = _bgr(frame)
                decode_ms = (time.time() - t) * 1000
            self._emite(img, now, codec, decode_ms, detectando, so_econ, pts=_pts_ms(frame))
        elif sub == self.display_sub and st.h264 and not quer_jpeg:
            self._ultimo_q = (frame, now)  # só a referência: nada é convertido aqui

    def _infere(self, img: np.ndarray, conf: float | None = None) -> list[Detection]:
        args = () if conf is None else (conf,)
        if not self._duas_lentes:
            return self.model.infer(img, *args)
        h = img.shape[0] // 2
        total = img.shape[0]
        saida: list[Detection] = []
        for k, parte in enumerate((img[:h], img[h:])):
            for d in self.model.infer(parte, *args):
                saida.append(dataclasses.replace(d, y=(d.y * h + k * h) / total, h=d.h * h / total))
        return saida

    def marca_h264(self, ok: bool) -> None:
        """O stream do ao vivo abriu: diz ao gateway se esta câmera serve o econômico — porque
        manda H.264 ou porque é recodificada aqui."""
        self._fonte_h264 = ok
        self._recod = None  # stream novo: o codificador recomeça (quadro-chave no 1º quadro)
        self._anuncia_h264()

    def _anuncia_h264(self) -> None:
        recodifica = self.cfg.econ_recodifica and self._recod_falhas < _RECOD_FALHAS
        sem = not self._fonte_h264 and not recodifica
        if self.sem_h264 != sem:
            self.sem_h264 = sem
            emit({"type": "semH264", "channel": self.channel, "sem": sem})

    def regua_porte(self) -> dict[str, float]:
        """Régua de porte desta câmera, para guardar entre partidas (ver porte.py)."""
        return self._porte.estado() if self._porte is not None else {}

    def pede_chave(self) -> None:
        """Um painel econômico entrou nesta câmera: se ela é recodificada aqui, o próximo quadro
        sai como quadro-chave (o painel abre com imagem na hora, sem esperar até 2 s)."""
        recod = self._recod
        if recod is not None:
            recod.pede_chave()

    @property
    def recodificando(self) -> bool:
        """Esta câmera está recodificando H.264 agora (painel econômico vendo câmera HEVC)."""
        return self._recod is not None

    def define_preset_econ(self, preset: str) -> None:
        """Modo de recursos (recursos.py): preset do x264 desta câmera, agora e nas próximas."""
        self._preset_econ = preset
        if self._recod is not None:
            self._recod.define_preset(preset)

    def _recodifica(self, frame: av.VideoFrame, now: float) -> None:
        try:
            if self._recod is None:
                self._recod = Recodificador(
                    self._larg_menor, self.cfg.econ_crf, self.cfg.econ_chave_s, self._preset_econ
                )
                self._codec_str = ""
            recod = self._recod
            pts = _pts_ms(frame)
            for dados, chave in recod.codifica(frame, now):
                self.on_pacote(dados, chave, None, recod.largura, recod.altura, pts)
                self._recod_falhas = 0
        except Exception as err:  # noqa: BLE001 - qualquer falha do codificador: volta ao JPEG
            self._recod = None
            self._recod_falhas += 1
            print(
                f"[detector] canal {self.channel}: recodificação H.264 falhou "
                f"({self._recod_falhas}/{_RECOD_FALHAS}): {self.cfg.mascara(str(err))}",
                file=sys.stderr,
            )
            self._anuncia_h264()

    def on_pacote(
        self,
        dados: bytes,
        chave: bool,
        extradata: bytes | None,
        larg: int,
        alt: int,
        pts: int | None = None,
    ) -> None:
        """Pacote H.264 do stream ao vivo, como veio do DVR, para os painéis econômicos.
        As caixas vão no cabeçalho de cada pacote (as mais recentes); a legenda só nos
        quadros-chave (a cada ~2 s), para o cabeçalho não pesar mais que o vídeo."""
        now = time.time()
        self._pacotes += 1
        if now - self._pac_t0 >= 1.0:
            self._pac_fps = self._pacotes / (now - self._pac_t0)
            self._pacotes = 0
            self._pac_t0 = now
        self._vseq += 1
        detectando = self.detectando()
        cab: dict = {
            "type": "video",
            "channel": self.channel,
            "seq": self._vseq,
            "ts": int(now * 1000),
            "key": chave,
        }
        if pts is not None:
            cab["pts"] = pts
        # As caixas só vão quando mudam (a detecção roda a 5/s, o vídeo a 15) e em todo
        # quadro-chave, que é por onde um painel entra: 2 de cada 3 cabeçalhos ficam sem a
        # lista. Com vários objetos na cena ela pesava mais que os bytes do próprio pacote.
        boxes = self.state.boxes.lista if detectando else _SEM_CAIXAS
        if chave or boxes is not self._pac_boxes:
            cab["boxes"] = boxes
            cab["bts"] = int(self.state.boxes.ts * 1000)
            self._pac_boxes = boxes
        if chave:
            if not self._codec_str:
                self._codec_str = _codec_h264(extradata, dados)
            cab["codec"] = self._codec_str
        if chave and larg > 0:  # com a sondagem curta o tamanho só é conhecido após o 1º quadro
            cab["stats"] = {
                "width": larg,
                "height": alt,
                "fps": round(self._pac_fps, 1),
                "codec": "h264",
                "decodeMs": 0,
                "encodeMs": 0,
                "inferMs": round(self.state.boxes.infer_ms, 1),
                "detectFps": self.cfg.detect_fps if detectando else 0,
                "device": self.model.device,
                "model": self.model.name,
            }
        emit_quadro(cab, dados)

    def _ritmo_rapido(self, lista: list[dict], now: float, infer_ms: float) -> None:
        """ZELO_DETECT_RAPIDO: ritmo rápido enquanto há veículo andando (e ZELO_RAPIDO_SEGURA_S depois),
        se a inferência média desta câmera não passar de RAPIDO_INF_MAX_MS; senão o ritmo de sempre.
        Com ZELO_RAPIDO_V_CHEIO o ritmo cresce com a velocidade do veículo mais rápido (devagar = quase o
        normal; rápido = o cheio): a caixa que anda já cobre o veículo devagar."""
        self._inf_media = infer_ms if not self._inf_media else 0.8 * self._inf_media + 0.2 * infer_ms
        base = float(max(self.cfg.detect_fps, 1))
        v = _vel_veiculo(lista)
        if v >= self._rapido_v:
            if self._rapido_v_cheio > self._rapido_v:
                f = min(1.0, (v - self._rapido_v) / (self._rapido_v_cheio - self._rapido_v))
                alvo = round(base + (self._rapido_hz - base) * f)
            else:
                alvo = float(self._rapido_hz)
            # o ritmo mais alto vale por ZELO_RAPIDO_SEGURA_S; depois cede ao do veículo de agora
            if alvo >= self._rapido_alvo or now >= self._rapido_alto_ate:
                self._rapido_alvo = alvo
                self._rapido_alto_ate = now + self._rapido_segura
            self._rapido_ate = now + self._rapido_segura
        rapido = now < self._rapido_ate and self._inf_media <= self._rapido_inf_max
        hz = float(max(self._rapido_alvo, base) if rapido else base)
        if hz != self._det_hz:
            self._det_hz = hz
            self._det_cad.define_hz(hz)
            self._det_cad.proximo = min(self._det_cad.proximo, now + self._det_cad.intervalo)

    def define_avisar(self, grupos: set[str], intervalo: float | None = None) -> None:
        self._grupos_aviso = grupos
        self._avisos.define(grupos, self._zonas, time.time(), intervalo)

    def define_ignorar(self, caixas: list[Caixa], tipadas: list[TipoIgnorar] | None = None) -> None:
        """Caixas marcadas no painel ("isto não é pessoa/veículo"); a troca da tupla é atômica."""
        self._ignorar = self._ignorar_env + tuple(caixas)
        self._ignorar_tip = tuple(tipadas or ())

    def define_zonas(self, zonas: dict[str, list[tuple[float, float]]]) -> None:
        self._zonas = zonas
        self._avisos.define(self._grupos_aviso, zonas, time.time())

    def pede_teste(self, zona: str, pontos: list[tuple[float, float]]) -> None:
        # Prazo curto: sem stream aberto o gateway responde sozinho em 4 s com a última foto;
        # um pedido velho não pode disparar quando a câmera abrir minutos depois.
        self._teste = (zona, pontos, time.time() + 3.0)

    def _emite_teste(self, frame: av.VideoFrame, now: float) -> None:
        assert self._teste is not None
        zona, pontos, prazo = self._teste
        self._teste = None
        if now > prazo:
            return
        emit(
            {
                "type": "zona",
                "channel": self.channel,
                "zona": zona,
                "visita": f"{self.channel}-{_LETRA[zona]}-{int(now * 1000)}",
                "ts": int(now * 1000),
                "jpeg": foto_teste(_bgr(frame), zona, pontos),
                "teste": True,
            }
        )

    def _com_zoom(
        self,
        img: np.ndarray,
        mini: np.ndarray,
        now: float,
        dets: list[Detection],
        forca: bool = False,
    ) -> list[Detection]:
        """Acrescenta o que o zoom vê (pessoa pequena ao longe); só em câmera colorida."""
        assert self._zoom is not None
        if self.model.em_ir and self.channel not in self.cfg.zoom_ir:
            # em IR o zoom só onde foi medido bom (ZELO_ZOOM_IR)
            self._zoom_ultimas = self._zoom_fracas = []
            return dets
        # folga de 1/4 do intervalo: os quadros chegam de 33 em 33 ms e a 5/s o intervalo entre detecções
        # varia 167–233 ms (nenhuma deixa de levar o zoom); a 10/s fica uma sim, uma não
        no_ritmo = now - self._zoom_t >= 0.75 * self._zoom_intervalo
        if forca or (no_ritmo and self._zoom.precisa(mini, now)):
            self._zoom_t = now
            # Sem movimento na região, as caixas do último zoom continuam valendo (menos na
            # inferência de confirmação, que tem de olhar de novo).
            # _zoom_ultimas fica em coordenadas do RECORTE: quem leva ao quadro inteiro é o
            # junta() do fim, uma vez só. (Até 10/10 passava duas vezes pelo junta e a caixa
            # do zoom saía deslocada e com metade do tamanho no painel, nos avisos e nas zonas.)
            if self._andando is None:
                self._zoom_ultimas = self.model.infer_extra(self._zoom.recorte(img))
            else:
                todas = self.model.infer_extra(self._zoom.recorte(img), PISO)
                self._zoom_ultimas = [d for d in todas if d.conf >= ENTRA]
                self._zoom_fracas = self._zoom.junta([], [d for d in todas if d.conf < ENTRA])
        return self._zoom.junta(dets, self._zoom_ultimas)

    def _clarao(self, mini: np.ndarray, lista: list[dict]) -> list[dict]:
        """Carro que virou só farol no IR (farol.py); vazio fora do IR."""
        assert self._farol is not None
        if not self.model.em_ir:
            self._farol.reinicia()
            return []
        procura = self.state.toggles.veiculos and not any(
            d["cls"] in ("CARRO", "MOTO") for d in lista
        )
        d = self._farol.avalia(mini, procura)
        return _filtra([d], self.state.toggles, self._ignorar, self._ignorar_tip) if d else []

    def _foto_final(self) -> None:
        """Emite o último quadro exibido como PNG (uma vez, ao fechar o ao vivo)."""
        q = self._ultimo_q
        if q is not None and (self._ultimo is None or q[1] > self._ultimo[2]):
            # o ao vivo era só econômico: converte agora o último quadro guardado
            boxes = self.state.boxes.lista if self.detectando() else []
            self._ultimo = (_bgr(q[0]), boxes, q[1])
        self._ultimo_q = None
        if self._ultimo is None:
            return
        img, boxes, ts = self._ultimo
        # Uma vez, ao fechar a câmera: PNG sem perda fica em disco (gateway); o JPEG,
        # ~4× menor, é o que vai aos painéis — no celular cada foto é baixada pela rede.
        ok, png = cv2.imencode(".png", img, [cv2.IMWRITE_PNG_COMPRESSION, 3])
        ok2, jpg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
        if not (ok and ok2):
            return
        emit(
            {
                "type": "snapshot",
                "channel": self.channel,
                "ts": int(ts * 1000),
                "png": base64.b64encode(png.tobytes()).decode("ascii"),
                "jpeg": base64.b64encode(jpg.tobytes()).decode("ascii"),
                "boxes": boxes,
                "width": img.shape[1],
                "height": img.shape[0],
                "detectando": self.detectando(),
                "inferMs": round(self.state.boxes.infer_ms, 1),
                "model": self.model.name,
                "device": self.model.device,
            }
        )

    def _emite_ponte(
        self, frame: av.VideoFrame, img: np.ndarray | None, now: float, codec: str, detectando: bool
    ) -> None:
        """Quadro da ponte: o do stream de detecção (720p) reduzido ao tamanho do ao vivo desta
        câmera (o substream do DVR é 352x240: o painel não muda de proporção quando o ao vivo
        de verdade chega). Sem o tamanho ainda (1ª vez desde a partida), a largura do ao vivo
        menor na proporção do quadro. Medido em 14/10 (pilha com 60 ms de ida e volta até o DVR,
        A/B intercalado): 1º quadro de um canal do DVR que detecta 0,73 s -> 0,01–0,04 s no PC e
        0,84 s -> 0,12 s no econômico em 4G (docs/relatorio-2026-10-14-rodada.md). Custo: converter
        + reduzir + JPEG = 3 ms por quadro, ~10 quadros por abertura; zero em regime. Stream de
        detecção parado naquele instante = sem ponte, abre no tempo de antes."""
        t = time.time()
        if img is None:
            img = _bgr(frame)
        if self._vivo_dims is not None:
            w, h = self._vivo_dims
        else:
            w = min(self._larg_menor, img.shape[1])
            h = max(2, round(img.shape[0] * w / img.shape[1] / 2) * 2)
        # INTER_AREA: de 1280 para 352 o bilinear pula pixels e serrilha (é ~1 ms a mais, só
        # nesses poucos quadros).
        img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
        decode_ms = (time.time() - t) * 1000
        self._emite(img, now, codec, decode_ms, detectando, not self.state.assistindo, ponte=True)

    def _emite(
        self,
        img: np.ndarray,
        now: float,
        codec: str,
        decode_ms: float,
        detectando: bool,
        econ: bool = False,
        ponte: bool = False,
        pts: int | None = None,
    ) -> None:
        self._emitidos += 1
        if now - self._fps_t0 >= 1.0:
            self._fps = self._emitidos / (now - self._fps_t0)
            self._emitidos = 0
            self._fps_t0 = now
        t = time.time()
        inteiro = img
        larg = min(self._vivo_larg or self._larg_menor, self._larg_menor) if econ else self._vivo_larg
        if larg and img.shape[1] > larg:
            # ZELO_VIVO_LARGURA_<n>: o ao vivo normal desta câmera sai menor; a foto de quando
            # fecham o ao vivo continua no tamanho inteiro. Medido em 12/10 (640x360 -> 352x198,
            # 1 thread): reduzir (bilinear) + JPEG = 0,57 ms e 16 KB por quadro, contra 0,90 ms
            # e 50 KB do quadro inteiro. INTER_AREA daria 14 KB mas custa 1,6 ms só para reduzir.
            alt = max(2, round(img.shape[0] * larg / img.shape[1] / 2) * 2)
            img = cv2.resize(img, (larg, alt), interpolation=cv2.INTER_LINEAR)
        q = min(self._jpeg_q, QUALIDADE_ECON) if econ else self._jpeg_q
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, q])
        encode_ms = (time.time() - t) * 1000
        if not ok:
            return
        boxes = self.state.boxes.lista if detectando else []
        self._ultimo = (inteiro, boxes, now)
        self._seq += 1
        emit_quadro(
            {
                "type": "frame",
                "channel": self.channel,
                "seq": self._seq,
                "ts": int(now * 1000),
                "boxes": boxes,
                "bts": int(self.state.boxes.ts * 1000),
                "stats": {
                    "width": img.shape[1],
                    "height": img.shape[0],
                    "fps": round(self._fps, 1),
                    "codec": codec,
                    "decodeMs": round(decode_ms, 1),
                    "encodeMs": round(encode_ms, 1),
                    "inferMs": round(self.state.boxes.infer_ms, 1),
                    "detectFps": self.cfg.detect_fps if detectando else 0,
                    "device": self.model.device,
                    "model": self.model.name,
                },
                **({"ponte": True} if ponte else {}),
                **({"pts": pts} if pts is not None and not ponte else {}),
            },
            buf.tobytes(),
        )


class _Stream(threading.Thread):
    """Uma conexão RTSP (um subtype) de um canal, com reconexão; para quando pedem."""

    def __init__(self, canal: Canal, sub: int) -> None:
        super().__init__(daemon=True)
        self.canal = canal
        self.sub = sub
        self._parar = threading.Event()
        self._transmitiu = False  # a tentativa atual chegou a receber quadros
        self._falhas = 0  # tentativas seguidas sem vídeo (ver busca.py)
        self._abrir_s = _PRAZOS_VIVO[0]  # prazo para abrir; cresce com câmera lenta
        self._ruins = 0  # pacotes corrompidos seguidos
        # Último sinal de vida desta thread (pacote lido, tentativa, erro, espera). Stream
        # aberto que fica muito tempo sem sinal está travado: ver __main__._vigia.
        self.sinal = time.time()
        # Grupo de quadros atual do ao vivo (do último quadro-chave para cá, ≤ 2 s, ~50 KB):
        # ver _repassar.
        self._gop: list[tuple[bytes, bool, int | None]] = []
        self._repassando = False

    def stop(self) -> None:
        self._parar.set()

    def run(self) -> None:
        # Espera antes de religar. Stream que vinha funcionando e parou (medido em 11/10: o
        # caminho do Tailscale troca de direto para relay a cada 1–3 min e o stream trava)
        # religa quase na hora; só quem falha SEGUIDO, sem chegar a transmitir, espera cada
        # vez mais. Antes a espera nunca voltava ao começo depois de uma queda: cada troca
        # de caminho somava (2, 4, 8, 15 s) e a câmera ficava até 15 s parada à toa.
        backoff = _ESPERA_MIN_S
        caiu = False
        while not self._parar.is_set():
            # depois de uma queda: só reabre quando a câmera volta a aceitar conexão
            if caiu and not self._espera_caminho():
                break
            inicio = self.sinal = time.time()
            try:
                self._ler()
                backoff = _ESPERA_MIN_S
            except Exception as err:  # noqa: BLE001
                if self._parar.is_set():
                    break
                # Câmera com busca (ZELO_BUSCA_<n>) que não abre várias vezes seguidas pode
                # ter mudado de endereço: procura em segundo plano. Quem não tem busca, ou
                # buscou há pouco, não faz nada aqui.
                self._falhas = 0 if self._transmitiu else self._falhas + 1
                if self._transmitiu:
                    self._abrir_s = _PRAZOS_VIVO[0]
                elif time.time() - inicio >= self._abrir_s - 0.5:
                    # estourou o prazo de abrir: a câmera está lenta, espera mais da próxima
                    self._abrir_s = min(self._abrir_s * 2, _ABRIR_MAX_S)
                # Antes de procurar a câmera pela rede inteira (busca.py), a pergunta barata:
                # ela não está em OUTRO endereço conhecido, ou do outro lado do túnel? (rede.py)
                if self._falhas >= rede.FALHAS_PARA_SONDAR:
                    rede.pede(self.canal.channel)
                if self._falhas >= busca.FALHAS_PARA_BUSCAR:
                    busca.pede(self.canal.channel)
                if self._transmitiu and time.time() - inicio >= _ESTAVEL_S:
                    backoff = _ESPERA_MIN_S
                self.sinal = time.time()
                caiu = True
                self.canal.phase(self.sub, "erro", self.canal.cfg.mascara(str(err))[:120])
                # Com a sonda de caminho, quem vinha transmitindo nem espera os 0,3 s: a sonda
                # já segura a reabertura até a câmera responder. Falha repetida espera como antes.
                na_hora = backoff == _ESPERA_MIN_S and self.canal.cfg.caminho_sonda
                if self._parar.wait(0.05 if na_hora else backoff):
                    break
                self.sinal = time.time()
                backoff = min(max(backoff * 2, 2), 15)
        # Só avisa "parado" se ninguém tomou o lugar desta conexão: a troca de stream (ex.: teto
        # de detecção mudou) sobe uma nova que avisa "streaming" antes desta terminar, e o
        # "parado" atrasado deixava a câmera "parada" no painel e na /saude (13/10).
        if self.canal._streams.get(self.sub) in (None, self):
            self.canal.phase(self.sub, "parado")

    def _espera_caminho(self) -> bool:
        """Fica na sonda de caminho até a câmera aceitar conexão (True) ou mandarem parar
        (False). Câmera que lê gravação, ou sonda desligada (ZELO_CAMINHO_SONDA=0): segue."""
        cfg = self.canal.cfg
        if not cfg.caminho_sonda or cfg.arquivos.get(self.canal.channel):
            return not self._parar.is_set()
        self.canal.phase(self.sub, "conectando")
        comeco = time.time()
        while not self._parar.is_set():
            u = urlsplit(cfg.rtsp_url(self.canal.channel, self.sub))
            if not u.hostname:
                return True
            # depois de 1 min sem caminho os pedidos rareiam (um a cada 3 s)
            if time.time() - comeco > 60 and self._parar.wait(3.0):
                break
            self.sinal = time.time()
            if sonda_caminho((u.hostname, u.port or 554), self._parar, _SONDA_FALHA_S, self._vive):
                return True
            if self._parar.is_set():
                break
            # uma janela inteira sem caminho = uma tentativa falha: a câmera pode ter mudado
            # de endereço (ZELO_BUSCA_<n>); quem não tem busca só continua na sonda
            self._falhas += 1
            if self._falhas >= rede.FALHAS_PARA_SONDAR:
                rede.pede(self.canal.channel)  # outro endereço conhecido? (rede.py)
            if self._falhas >= busca.FALHAS_PARA_BUSCAR:
                busca.pede(self.canal.channel)
            self.canal.phase(self.sub, "erro", "sem caminho até a câmera")
        return False

    def _vive(self) -> None:
        self.sinal = time.time()

    def _abrir(self, url: str) -> av.container.InputContainer:
        cfg = self.canal.cfg
        chave = (self.canal.channel, self.sub)
        if cfg.hwaccel and chave not in _sem_hw:
            # Decodifica na GPU (bloco de vídeo da Iris Xe, separado do da IA) e deixa o
            # quadro lá: só os que viram BGR (5/s da detecção, os do ao vivo) descem para
            # a memória. Opcional: no teste completo a CPU da máquina não caiu (o trabalho
            # vai para o driver) e a RAM subiu ~180 MB, por isso o padrão é software.
            hw = HWAccel(cfg.hwaccel, allow_software_fallback=True, is_hw_owned=True)
            try:
                return av.open(url, options=self._opcoes(), timeout=self._prazos(), hwaccel=hw)
            except Exception as err:  # noqa: BLE001
                _sem_hw.add(chave)
                msg = cfg.mascara(str(err))[:100]
                print(
                    f"[detector] canal {chave[0]}: {cfg.hwaccel} falhou ({msg}); usando CPU",
                    file=sys.stderr,
                )
        return av.open(url, options=self._opcoes(), timeout=self._prazos())

    def _opcoes(self) -> dict[str, str]:
        """Opções do RTSP. Sondagem curta: o DVR manda SPS/PPS em todo quadro-chave e o
        decodificador se acerta sozinho; esperar a sondagem padrão só atrasava a abertura
        (e cada reconexão depois de uma queda)."""
        ms = self.canal.cfg.rtsp_sonda_ms
        if ms <= 0:
            return _RTSP_OPTS
        return {**_RTSP_OPTS, "analyzeduration": str(ms * 1000), "probesize": "65536"}

    def _prazos(self) -> tuple[float, float]:
        cfg = self.canal.cfg
        so_vivo = self.sub == self.canal.display_sub and self.sub != self.canal.detect_sub
        ler = (_PRAZOS_VIVO if so_vivo else _PRAZOS_DETECCAO)[1]
        return (self._abrir_s, ler)

    def _repassar(
        self, dados: bytes, chave: bool, vstream: av.VideoStream, pts: int | None = None
    ) -> None:
        """Pacote H.264 do ao vivo: guarda o grupo de quadros atual e, havendo painel
        econômico, repassa. Quando o primeiro painel econômico chega com o stream já aberto
        (a câmera estava ao vivo em JPEG no PC, por exemplo), ele recebe o grupo atual desde
        o quadro-chave e já entra com imagem e movimento; medido em 12/10: sem isso a 1ª
        imagem levava 0,3–1,5 s (a espera pelo próximo quadro-chave)."""
        if chave:
            self._gop = [(dados, True, pts)]
        elif self._gop:
            if len(self._gop) < _GOP_MAX:
                self._gop.append((dados, False, pts))
            else:
                self._gop = []  # grupo comprido demais para reenviar: espera o próximo
        quer = self.canal.state.h264
        cc = vstream.codec_context
        ed = cc.extradata
        if quer and not self._repassando:
            # o grupo guardado vai sem o relógio: o painel o mostra de uma vez e segue o
            # compasso a partir do pacote de agora
            for d, k, _ in self._gop[:-1]:
                self.canal.on_pacote(d, k, ed, cc.width, cc.height)
        self._repassando = quer
        if quer:
            self.canal.on_pacote(dados, chave, ed, cc.width, cc.height, pts)

    def _repassa(self, vstream: av.VideoStream) -> bool:
        """Este stream alimenta painel econômico? Só o ao vivo em H.264."""
        return self.sub == self.canal.display_sub and vstream.codec_context.name == "h264"

    def _ler_arquivo(self, caminho: str) -> None:
        """Teste de carga: a gravação no lugar do DVR, em laço e no ritmo do vídeo."""
        self.canal.phase(self.sub, "streaming")
        self._transmitiu = True
        while not self._parar.is_set():
            container = av.open(caminho)
            try:
                vstream = container.streams.video[0]
                vstream.thread_type = "SLICE"
                vstream.codec_context.thread_count = 1
                codec = vstream.codec_context.name
                ed = vstream.codec_context.extradata
                repassa = self._repassa(vstream)
                if self.sub == self.canal.display_sub:
                    self.canal.marca_h264(vstream.codec_context.name == "h264")
                # Gravação em mkv/mp4 guarda o H.264 em AVCC; o painel recebe como no RTSP
                # (códigos de início, SPS/PPS junto do quadro-chave).
                filtro = (
                    BitStreamFilterContext("h264_mp4toannexb", vstream)
                    if repassa and not _anexo_b(ed)
                    else None
                )
                inicio, t0 = time.time(), None
                for pacote in container.demux(vstream):
                    if self._parar.is_set():
                        break
                    if pacote.size == 0:
                        continue
                    self.sinal = time.time()
                    chave = pacote.is_keyframe
                    quadros = pacote.decode()
                    if not quadros:
                        continue
                    t = float(quadros[0].time or 0.0)
                    t0 = t if t0 is None else t0
                    # buraco na gravação não vira espera longa: retoma o relógio
                    espera = (t - t0) - (time.time() - inicio)
                    if espera > 1.0:
                        inicio, t0, espera = time.time(), t, 0.0
                    if espera > 0:
                        time.sleep(espera)
                    if repassa:
                        # o filtro fica com o pacote: por isso a decodificação veio antes
                        partes = filtro.filter(pacote) if filtro else [pacote]
                        for p in partes:
                            self._repassar(bytes(p), chave, vstream, _pts_ms(pacote))
                    for frame in quadros:
                        self.canal.on_frame(self.sub, frame, codec)
            finally:
                container.close()

    def _ler(self) -> None:
        cfg = self.canal.cfg
        arquivo = cfg.arquivos.get(self.canal.channel)
        if arquivo:
            self._ler_arquivo(arquivo[0] if self.sub == self.canal.detect_sub else arquivo[1])
            return
        self._transmitiu = False
        self.canal.phase(self.sub, "conectando")
        container = self._abrir(cfg.rtsp_url(self.canal.channel, self.sub))
        try:
            self.canal.phase(self.sub, "autenticando")
            vstream = container.streams.video[0]
            if cfg.decode_threads > 0:
                # Poucas threads por stream: com 4+ streams simultâneos o paralelismo já
                # vem dos streams; o modo automático cria buffers por thread à toa.
                vstream.thread_type = "SLICE"
                vstream.codec_context.thread_count = cfg.decode_threads
            else:
                vstream.thread_type = "AUTO"
            codec = vstream.codec_context.name
            self.canal.phase(self.sub, "streaming")
            ed = vstream.codec_context.extradata
            # Do RTSP o H.264 já vem pronto para o navegador (códigos de início, SPS/PPS em
            # cada quadro-chave; conferido no MHDX em 11/10). Outro formato: só JPEG.
            repassa = self._repassa(vstream) and _anexo_b(ed)
            if self.sub == self.canal.display_sub:
                self.canal.marca_h264(repassa)
            for pacote in container.demux(vstream):
                if self._parar.is_set():
                    break
                if pacote.size == 0:
                    continue
                self.sinal = time.time()
                self._transmitiu = True
                if repassa:
                    # antes de decodificar: o pacote sai para o painel sem esperar nada daqui
                    self._repassar(bytes(pacote), pacote.is_keyframe, vstream, _pts_ms(pacote))
                for frame in self._decodifica(pacote):
                    self.canal.on_frame(self.sub, frame, codec)
        finally:
            container.close()

    def _decodifica(self, pacote) -> list:
        try:
            quadros = pacote.decode()
        except av.error.InvalidDataError:
            self._ruins += 1
            if self._ruins > _RUINS_MAX:
                raise
            return []
        self._ruins = 0
        return quadros
