"""Leitura RTSP com PyAV (TCP), decode, detecção limitada e saída NDJSON.

Três fontes (config.fonte):
- principal / substream: um stream só; detecta e exibe nele.
- hibrido: dois streams por canal — exibe o substream (leve) e detecta no
  principal (boa qualidade). As caixas são normalizadas [0..1], então valem
  para qualquer resolução de exibição.

"Último frame vence": se a detecção atrasar, pula frames em vez de enfileirar.
A inferência só roda se pelo menos um grupo (pessoas/veículos) estiver ligado.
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

from .config import Caixa, Config
from .dianoite import Seletor

# group por classe, espelha @zelo/protocol CLASS_GROUP
CLASS_GROUP = {"PESSOA": "pessoas", "CARRO": "veiculos", "MOTO": "veiculos"}

_RTSP_OPTS = {"rtsp_transport": "tcp", "stimeout": "5000000", "max_delay": "500000"}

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


class CameraWorker(threading.Thread):
    """Thread de EXIBIÇÃO do canal. Em modo híbrido, dispara também a de detecção."""

    def __init__(self, cfg: Config, channel: int, model: Seletor, state: ChannelState) -> None:
        super().__init__(daemon=True)
        self.cfg = cfg
        self.channel = channel
        self._ignorar = cfg.ignorar.get(channel, ())
        self.model = model
        self.state = state
        self._stop = threading.Event()
        self._det_thread: DetectionWorker | None = None

    def stop(self) -> None:
        self._stop.set()
        if self._det_thread:
            self._det_thread.stop()

    def _phase(self, phase: str, detail: str = "") -> None:
        emit({"type": "phase", "channel": self.channel, "phase": phase, "detail": detail})

    def run(self) -> None:
        if self.cfg.dois_streams:
            self._det_thread = DetectionWorker(self.cfg, self.channel, self.model, self.state)
            self._det_thread.start()
        backoff = 2
        while not self._stop.is_set():
            try:
                self._stream_exibicao()
                backoff = 2
            except Exception as err:  # noqa: BLE001
                self._phase("erro", self.cfg.mascara(str(err))[:120])
                if self._stop.wait(backoff):
                    break
                backoff = min(backoff * 2, 15)

    def _stream_exibicao(self) -> None:
        detecta_aqui = not self.cfg.dois_streams  # em híbrido, quem detecta é a outra thread
        self._phase("conectando")
        url = self.cfg.rtsp_url(self.channel, self.cfg.display_sub)
        container = av.open(url, options=_RTSP_OPTS, timeout=8)
        self._phase("autenticando")
        vstream = container.streams.video[0]
        vstream.thread_type = "AUTO"
        codec = vstream.codec_context.name

        self._phase("streaming")
        det_cad = _Cadencia(max(self.cfg.detect_fps, 1))
        emit_cad = _Cadencia(self.cfg.display_fps)
        seq = 0
        emitted = 0
        fps_t0 = time.time()
        fps = 0.0

        for frame in container.decode(vstream):
            if self._stop.is_set():
                break
            now = time.time()
            t_dec = time.time()
            img = frame.to_ndarray(format="bgr24")
            decode_ms = (time.time() - t_dec) * 1000

            toggles = self.state.toggles

            # detecção (só no modo de um stream; híbrido detecta na outra thread)
            if detecta_aqui:
                if toggles.any_on() and det_cad.pronto(now):
                    t_inf = time.time()
                    dets = self.model.infer(img)
                    self.state.boxes.infer_ms = (time.time() - t_inf) * 1000
                    self.state.boxes.lista = _filtra(dets, toggles, self._ignorar)
                elif not toggles.any_on():
                    self.state.boxes.lista = []

            # teto de exibição: decodifica tudo, mas só emite até display_fps
            if not emit_cad.pronto(now):
                continue

            emitted += 1
            if now - fps_t0 >= 1.0:
                fps = emitted / (now - fps_t0)
                emitted = 0
                fps_t0 = now

            t_enc = time.time()
            ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, self.cfg.jpeg_quality])
            encode_ms = (time.time() - t_enc) * 1000
            if not ok:
                continue

            seq += 1
            emit(
                {
                    "type": "frame",
                    "channel": self.channel,
                    "seq": seq,
                    "ts": int(now * 1000),
                    "jpeg": base64.b64encode(buf.tobytes()).decode("ascii"),
                    "boxes": self.state.boxes.lista if toggles.any_on() else [],
                    "stats": {
                        "width": img.shape[1],
                        "height": img.shape[0],
                        "fps": round(fps, 1),
                        "codec": codec,
                        "decodeMs": round(decode_ms, 1),
                        "encodeMs": round(encode_ms, 1),
                        "inferMs": round(self.state.boxes.infer_ms, 1),
                        "detectFps": self.cfg.detect_fps if toggles.any_on() else 0,
                        "device": self.model.device,
                        "model": self.model.name,
                    },
                }
            )
        container.close()


class DetectionWorker(threading.Thread):
    """Modo híbrido: decodifica o principal só o necessário e atualiza as caixas."""

    def __init__(self, cfg: Config, channel: int, model: Seletor, state: ChannelState) -> None:
        super().__init__(daemon=True)
        self.cfg = cfg
        self.channel = channel
        self._ignorar = cfg.ignorar.get(channel, ())
        self.model = model
        self.state = state
        self._stop = threading.Event()

    def stop(self) -> None:
        self._stop.set()

    def run(self) -> None:
        backoff = 2
        while not self._stop.is_set():
            try:
                self._stream_deteccao()
                backoff = 2
            except Exception:  # noqa: BLE001
                if self._stop.wait(backoff):
                    break
                backoff = min(backoff * 2, 15)

    def _stream_deteccao(self) -> None:
        url = self.cfg.rtsp_url(self.channel, self.cfg.detect_sub)
        container = av.open(url, options=_RTSP_OPTS, timeout=8)
        vstream = container.streams.video[0]
        vstream.thread_type = "AUTO"
        det_cad = _Cadencia(max(self.cfg.detect_fps, 1))
        for frame in container.decode(vstream):
            if self._stop.is_set():
                break
            now = time.time()
            toggles = self.state.toggles
            if not toggles.any_on():
                self.state.boxes.lista = []
                continue
            if not det_cad.pronto(now):
                continue  # descarta: só converte/infere no ritmo da detecção
            img = frame.to_ndarray(format="bgr24")
            t_inf = time.time()
            dets = self.model.infer(img)
            self.state.boxes.infer_ms = (time.time() - t_inf) * 1000
            self.state.boxes.lista = _filtra(dets, toggles, self._ignorar)
        container.close()
