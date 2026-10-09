"""Leitura RTSP sob demanda com PyAV (TCP), detecção limitada e saída NDJSON.

Por canal, só fica aberta a conexão que alguém está usando:
- detecção ligada (máx. 4 câmeras, escolhido no painel) -> stream de detecção
  (o principal em `hibrido`), mesmo com o painel fechado;
- câmera aberta ao vivo no painel -> stream de exibição (o substream em `hibrido`);
- nenhum dos dois -> nenhuma conexão com o DVR: o painel mostra a última foto.
Em `principal`/`substream` os dois papéis usam o mesmo stream (uma conexão só).

A foto (snapshot) sai de um quadro que já foi decodificado, reduzida, a cada
FOTO_S — ou FOTO_DETECCAO_S enquanto há detecção — então não custa conexão nem
decode extra. As caixas são normalizadas [0..1] e valem para qualquer tamanho.

"Último frame vence": se a detecção atrasar, pula frames em vez de enfileirar.
"""

from __future__ import annotations

import base64
import json
import sys
import threading
import time
from dataclasses import dataclass, field

import av
import cv2
import numpy as np

from .config import Caixa, Config
from .dianoite import Seletor

# group por classe, espelha @zelo/protocol CLASS_GROUP
CLASS_GROUP = {"PESSOA": "pessoas", "CARRO": "veiculos", "MOTO": "veiculos"}

_RTSP_OPTS = {"rtsp_transport": "tcp", "stimeout": "5000000", "max_delay": "500000"}

# Foto: barata (um JPEG 640 px de ~30 KB), mas não precisa ser frequente sem
# movimento; com detecção, mais frequente para a foto mostrar o que foi visto.
FOTO_S = 10.0
FOTO_DETECCAO_S = 2.0
FOTO_LARGURA = 640

_stdout_lock = threading.Lock()


def emit(obj: dict) -> None:
    """Escreve uma linha NDJSON no stdout (consumida pelo gateway)."""
    with _stdout_lock:
        sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
        sys.stdout.flush()


class _Cadencia:
    """Limita um evento a `hz` por segundo descartando frames, sem enfileirar.

    Avança o prazo em passos fixos em vez de medir desde o último disparo: com
    "agora - último >= intervalo", uma câmera a 15 fps com teto de 12 só passava
    1 frame em 2 (66 ms < 83 ms) e caía para 7,5 fps. Hz <= 0 = sem limite.
    """

    def __init__(self, hz: float) -> None:
        self.intervalo = 1.0 / hz if hz > 0 else 0.0
        self.proximo = 0.0

    def pronto(self, agora: float) -> bool:
        if agora < self.proximo:
            return False
        # max(): depois de um travamento, não dispara uma rajada para "recuperar"
        self.proximo = max(self.proximo + self.intervalo, agora)
        return True


@dataclass
class Toggles:
    pessoas: bool = True
    veiculos: bool = True

    def any_on(self) -> bool:
        return self.pessoas or self.veiculos


@dataclass
class Boxes:
    """Caixas mais recentes + custo da última inferência, compartilhado entre threads."""

    lista: list[dict] = field(default_factory=list)
    infer_ms: float = 0.0


@dataclass
class ChannelState:
    toggles: Toggles = field(default_factory=Toggles)
    boxes: Boxes = field(default_factory=Boxes)
    detectar: bool = False  # câmera escolhida para detecção (o gateway limita a 4)
    assistindo: bool = False  # algum painel com o ao vivo desta câmera aberto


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


def _filtra(dets, toggles: Toggles, ignorar: tuple[Caixa, ...] = ()) -> list[dict]:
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
        }
        for d in dets
        if getattr(toggles, CLASS_GROUP[d.cls])
        and not any(_iou(d, c) >= IGNORAR_IOU for c in ignorar)
    ]


class Canal:
    """Controla as conexões de uma câmera: abre e fecha streams conforme o uso."""

    def __init__(self, cfg: Config, channel: int, model: Seletor, state: ChannelState) -> None:
        self.cfg = cfg
        self.channel = channel
        self.model = model
        self.state = state
        self._ignorar = cfg.ignorar.get(channel, ())
        self._lock = threading.Lock()
        self._streams: dict[int, _Stream] = {}
        self._det_cad = _Cadencia(max(cfg.detect_fps, 1))
        self._emit_cad = _Cadencia(cfg.display_fps)
        # Sem foto ainda: ao subir, até câmera sem detecção abre o stream leve uma
        # vez, tira a foto e fecha — o painel nunca fica com quadro vazio.
        self._precisa_foto = True
        self._foto_em = 0.0
        self._tinha_caixas = False
        self._seq = 0
        self._emitidos = 0
        self._fps_t0 = time.time()
        self._fps = 0.0

    def detectando(self) -> bool:
        return self.state.detectar and self.state.toggles.any_on()

    def aplicar(self) -> None:
        """Abre o que falta e fecha o que ninguém usa. Chamado a cada mudança de estado."""
        with self._lock:
            subs: set[int] = set()
            if self.detectando():
                subs.add(self.cfg.detect_sub)
            if self.state.assistindo:
                subs.add(self.cfg.display_sub)
            if not subs and self._precisa_foto:
                subs.add(self.cfg.display_sub)
            for sub in list(self._streams):
                if sub not in subs or not self._streams[sub].is_alive():
                    self._streams.pop(sub).stop()
            for sub in subs:
                if sub not in self._streams:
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

    def phase(self, sub: int, phase: str, detail: str = "") -> None:
        # Em `hibrido` cada subtype tem um papel fixo; com um stream só, o papel
        # depende de alguém estar assistindo.
        if sub != self.cfg.display_sub:
            kind = "deteccao"
        elif sub != self.cfg.detect_sub:
            kind = "video"
        else:
            kind = "video" if self.state.assistindo else "deteccao"
        emit(
            {
                "type": "phase",
                "channel": self.channel,
                "phase": phase,
                "detail": detail,
                "stream": kind,
            }
        )

    def on_frame(self, sub: int, frame: av.VideoFrame, codec: str) -> None:
        now = time.time()
        st = self.state
        img: np.ndarray | None = None
        decode_ms = 0.0
        detectando = self.detectando()

        # detecção: só no stream de detecção e no ritmo de detect_fps
        detectou = False
        if detectando and sub == self.cfg.detect_sub and self._det_cad.pronto(now):
            t = time.time()
            img = frame.to_ndarray(format="bgr24")
            decode_ms = (time.time() - t) * 1000
            t = time.time()
            dets = self.model.infer(img)
            st.boxes.infer_ms = (time.time() - t) * 1000
            st.boxes.lista = _filtra(dets, st.toggles, self._ignorar)
            detectou = True

        # foto: com detecção, só de quadro detectado (caixas batem com a imagem)
        fonte_foto = self.cfg.detect_sub if detectando else self.cfg.display_sub
        if sub == fonte_foto and (detectou or not detectando):
            tem_caixas = bool(st.boxes.lista) and detectando
            intervalo = FOTO_DETECCAO_S if tem_caixas else FOTO_S
            novidade = tem_caixas and not self._tinha_caixas  # algo apareceu: foto já
            if self._precisa_foto or novidade or time.monotonic() - self._foto_em >= intervalo:
                if img is None:
                    img = frame.to_ndarray(format="bgr24")
                self._foto(img, now, detectando)
            if detectou:
                self._tinha_caixas = tem_caixas

        # vídeo ao vivo: só se algum painel está assistindo esta câmera
        if sub == self.cfg.display_sub and st.assistindo and self._emit_cad.pronto(now):
            if img is None:
                t = time.time()
                img = frame.to_ndarray(format="bgr24")
                decode_ms = (time.time() - t) * 1000
            self._emite(img, now, codec, decode_ms, detectando)

    def _foto(self, img: np.ndarray, now: float, detectando: bool) -> None:
        h, w = img.shape[:2]
        if w > FOTO_LARGURA:
            nh = round(h * FOTO_LARGURA / w)
            img = cv2.resize(img, (FOTO_LARGURA, nh), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, self.cfg.jpeg_quality])
        if not ok:
            return
        emit(
            {
                "type": "snapshot",
                "channel": self.channel,
                "ts": int(now * 1000),
                "jpeg": base64.b64encode(buf.tobytes()).decode("ascii"),
                "boxes": self.state.boxes.lista if detectando else [],
                "width": img.shape[1],
                "height": img.shape[0],
                "detectando": detectando,
                "inferMs": round(self.state.boxes.infer_ms, 1),
                "model": self.model.name,
                "device": self.model.device,
            }
        )
        self._foto_em = time.monotonic()
        if self._precisa_foto:
            self._precisa_foto = False
            self.aplicar()  # a foto inicial era o único motivo do stream: fecha

    def _emite(
        self, img: np.ndarray, now: float, codec: str, decode_ms: float, detectando: bool
    ) -> None:
        self._emitidos += 1
        if now - self._fps_t0 >= 1.0:
            self._fps = self._emitidos / (now - self._fps_t0)
            self._emitidos = 0
            self._fps_t0 = now
        t = time.time()
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, self.cfg.jpeg_quality])
        encode_ms = (time.time() - t) * 1000
        if not ok:
            return
        self._seq += 1
        emit(
            {
                "type": "frame",
                "channel": self.channel,
                "seq": self._seq,
                "ts": int(now * 1000),
                "jpeg": base64.b64encode(buf.tobytes()).decode("ascii"),
                "boxes": self.state.boxes.lista if detectando else [],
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
            }
        )


class _Stream(threading.Thread):
    """Uma conexão RTSP (um subtype) de um canal, com reconexão; para quando pedem."""

    def __init__(self, canal: Canal, sub: int) -> None:
        super().__init__(daemon=True)
        self.canal = canal
        self.sub = sub
        self._parar = threading.Event()

    def stop(self) -> None:
        self._parar.set()

    def run(self) -> None:
        backoff = 2
        while not self._parar.is_set():
            try:
                self._ler()
                backoff = 2
            except Exception as err:  # noqa: BLE001
                if self._parar.is_set():
                    break
                self.canal.phase(self.sub, "erro", self.canal.cfg.mascara(str(err))[:120])
                if self._parar.wait(backoff):
                    break
                backoff = min(backoff * 2, 15)
        self.canal.phase(self.sub, "parado")

    def _ler(self) -> None:
        cfg = self.canal.cfg
        self.canal.phase(self.sub, "conectando")
        url = cfg.rtsp_url(self.canal.channel, self.sub)
        container = av.open(url, options=_RTSP_OPTS, timeout=8)
        try:
            self.canal.phase(self.sub, "autenticando")
            vstream = container.streams.video[0]
            vstream.thread_type = "AUTO"
            codec = vstream.codec_context.name
            self.canal.phase(self.sub, "streaming")
            for frame in container.decode(vstream):
                if self._parar.is_set():
                    break
                self.canal.on_frame(self.sub, frame, codec)
        finally:
            container.close()
