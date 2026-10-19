"""YOLO26n em OpenVINO. Carrega o modelo exportado e roda inferência em um frame.

PyTorch/Ultralytics NÃO são importados aqui — só OpenVINO + numpy. O modelo
precisa ter sido exportado antes com `uv run zelo-export`.
"""

from __future__ import annotations

import os
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import openvino as ov
from openvino.preprocess import ColorFormat, PrePostProcessor

# COCO -> classe Zelo. Caminhonete costuma cair em "truck"; ônibus em "bus".
COCO_TO_ZELO: dict[int, str] = {
    0: "PESSOA",  # person
    2: "CARRO",  # car
    3: "MOTO",  # motorcycle
    5: "CARRO",  # bus
    7: "CARRO",  # truck
    16: "CACHORRO",  # dog (grupo "animais": desligado até a câmera pedir)
}
# Tipo de veículo só para MOSTRAR (rótulo na imagem, texto do aviso). Por dentro o caminhão
# continua sendo CARRO: rastreio, histerese, avisos e NMS não mudam — o mesmo veículo que o
# modelo chama de "car" num quadro e de "truck" no outro não vira dois.
# Carreta não existe no COCO: é o "truck" comprido e grande na imagem (visto de lado). De
# frente ou de trás ela aparece como caminhão; é uma aproximação, não uma classe do modelo.
SUB_CAMINHAO = 7
# Ônibus (19/10): o COCO tem classe própria para ele e o modelo acerta com folga — no ônibus
# escolar parado nos canais 1 e 2, 166 detecções de "bus" com 0,81 a 0,94 de confiança e
# altura sempre entre 0,70 e 0,72 do quadro. Sem rótulo ele saía "CARRO 93%", que foi o
# relato do dono. Custa uma comparação de inteiro por detecção.
SUB_ONIBUS = 5
# Medido em 12/10: com 2,4 e 40% o caminhão-baú estacionado do canal 1 saía "carreta" em 9 de
# 988 quadros à noite; com 3,2 e 50% nunca.
CARRETA_ASPECTO = 3.2  # largura/altura da caixa, em pixels
CARRETA_LARGURA = 0.50  # fração da largura do quadro

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
INPUT_SIZE = 640
NMS_IOU = 0.45

_COCO_IDS = np.array(list(COCO_TO_ZELO), dtype=np.int64)
_ZELO_LABELS = sorted(set(COCO_TO_ZELO.values()))
# NMS separado por classe Zelo: car/truck/bus disputam entre si (mesmo veículo),
# mas pessoa em cima de moto não suprime a moto.
_NMS_GROUP = np.array([_ZELO_LABELS.index(COCO_TO_ZELO[c]) for c in _COCO_IDS])


def _decode_raw_head(arr: np.ndarray, conf_th: float) -> np.ndarray:
    """Saída [84, N] (cx,cy,w,h + 80 scores, sem NMS) -> [M, 6] x1,y1,x2,y2,conf,cls.

    É o que o export atual gera (cabeça one-to-many). Só olha as 5 classes COCO
    usadas: corta o argmax de 80 para 5 colunas antes de filtrar e do NMS.
    """
    scores = arr[4 + _COCO_IDS]  # [5, N]
    best = scores.argmax(axis=0)
    conf = scores[best, np.arange(scores.shape[1])]
    keep = conf >= conf_th
    if not keep.any():
        return np.empty((0, 6), np.float32)
    cx, cy, bw, bh = arr[:4, keep]
    conf, best = conf[keep], best[keep]
    xywh = np.stack([cx - bw / 2, cy - bh / 2, bw, bh], axis=1)
    idx = cv2.dnn.NMSBoxesBatched(
        xywh.tolist(), conf.tolist(), _NMS_GROUP[best].tolist(), conf_th, NMS_IOU
    )
    idx = np.asarray(idx, dtype=np.int64).reshape(-1)
    x1, y1, w, h = xywh[idx].T
    return np.stack([x1, y1, x1 + w, y1 + h, conf[idx], _COCO_IDS[best[idx]]], axis=1)


class _Passagem:
    """Várias inferências ao mesmo tempo, OU uma criação/destruição de InferRequest sozinha.

    Causa do detector parado na partida (11–12/10), achada pelo despejo do cão de guarda e
    reproduzida em 4 de 25 partidas: `create_infer_request()` não solta a trava do
    interpretador (GIL) e, lá dentro, espera a memória da GPU; outra thread, no meio de
    copiar o quadro para o tensor de entrada dela (`tensor.data[:] = ...`, com a memória da
    GPU mapeada), espera o GIL para continuar. Um espera o outro para sempre e o Python
    inteiro congela. Acontecia quando várias câmeras faziam a 1ª inferência num modelo
    recém-carregado (partida no modo 26s, subida do Auto, 1ª câmera em IR).

    Custo: duas travas sem disputa por inferência (~0,3 µs em ~10 ms)."""

    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._inferindo = 0
        self._sozinho = False

    def entra(self) -> None:
        with self._cond:
            while self._sozinho:
                self._cond.wait()
            self._inferindo += 1

    def sai(self) -> None:
        with self._cond:
            self._inferindo -= 1
            if not self._inferindo:
                self._cond.notify_all()

    @contextmanager
    def sozinho(self) -> Iterator[None]:
        with self._cond:
            while self._sozinho:
                self._cond.wait()
            self._sozinho = True  # quem chegar para inferir espera; os de dentro terminam
            while self._inferindo:
                self._cond.wait()
        try:
            yield
        finally:
            with self._cond:
                self._sozinho = False
                self._cond.notify_all()


_PASSAGEM = _Passagem()


def sozinho():
    """Para criar ou soltar modelo/InferRequest sem ninguém inferindo (ver _Passagem)."""
    return _PASSAGEM.sozinho()


@dataclass
class Detection:
    cls: str
    conf: float
    x: float  # normalizado [0..1]
    y: float
    w: float
    h: float
    sub: str = ""  # "CAMINHAO" | "CARRETA" | "ONIBUS": só rótulo (ver SUB_CAMINHAO/SUB_ONIBUS)


def _ov_config(core: ov.Core, device: str) -> dict[str, str]:
    """ZELO_OV_CONFIG="CHAVE=valor;..." (ex.: GPU_QUEUE_THROTTLE=LOW) para A/B de
    propriedades do OpenVINO sem mexer no código. Chave que o device não suporta é
    ignorada (a mesma linha serve para GPU e CPU)."""
    # Padrão GPU_QUEUE_THROTTLE=LOW: com MEDIUM (o padrão do OpenVINO) a thread que chama
    # fica girando enquanto a GPU trabalha — a inferência gastava de CPU o mesmo que de
    # relógio. Com LOW ela dorme: 26s 15,6 -> 6,2 ms de CPU por inferência, 26n 11,1 -> 6,6,
    # +0,5 a +0,9 ms de latência e as mesmas caixas (medido em 11/10, 20 inferências/s).
    padrao = "GPU_QUEUE_THROTTLE=LOW"
    texto = f"{padrao};{os.environ.get('ZELO_OV_CONFIG', '').strip()}"
    suportadas = set(core.get_property(device, "SUPPORTED_PROPERTIES"))
    pares = (p.split("=", 1) for p in texto.split(";") if "=" in p)
    return {k.strip(): v.strip() for k, v in pares if k.strip() in suportadas}


class Model:
    def __init__(self, name: str, device: str) -> None:
        xml = MODELS_DIR / f"{name}_openvino_model" / f"{name}.xml"
        if not xml.exists():
            raise FileNotFoundError(
                f"modelo não encontrado: {xml}\nrode `uv run zelo-export` primeiro"
            )
        self.name = name
        core = ov.Core()
        # Cache de kernels compilados: GPU compila em ~1,4 s sem cache e ~0,14 s com
        # (26s). Acelera o reinício do detector e a carga sob demanda do modelo da noite.
        core.set_property({"CACHE_DIR": str(MODELS_DIR / "cache")})
        available = core.available_devices
        chosen = device
        if device == "AUTO":
            chosen = "GPU" if "GPU" in available else "CPU"
        elif device not in available:
            chosen = "CPU"
        self.device = chosen
        # Pré-processamento dentro do modelo (roda na GPU): a CPU só redimensiona e
        # entrega uint8 BGR NHWC; u8->f32, BGR->RGB, /255 e NHWC->NCHW ficam no
        # OpenVINO. Em numpy isso custava ~6,8 ms de CPU por inferência (1/3 do total).
        # Tamanho da entrada vem do próprio modelo (exportado 640x640 ou retangular,
        # ex. 640x384: o quadro 16:9 ocupa 640x360 e o quadrado inferia 44% de borda).
        # Não dá para só remodelar: a cabeça do YOLO26 tem as âncoras fixas no export.
        modelo = core.read_model(str(xml))
        forma = modelo.input().get_partial_shape()
        if forma.is_static:
            self.entrada = (forma[3].get_length(), forma[2].get_length())  # (L, A) de NCHW
        else:
            self.entrada = (INPUT_SIZE, INPUT_SIZE)
        ppp = PrePostProcessor(modelo)
        ppp.input().tensor().set_element_type(ov.Type.u8).set_layout(
            ov.Layout("NHWC")
        ).set_color_format(ColorFormat.BGR)
        ppp.input().model().set_layout(ov.Layout("NCHW"))
        ppp.input().preprocess().convert_element_type(ov.Type.f32).convert_color(
            ColorFormat.RGB
        ).scale(255.0)
        self.compiled = core.compile_model(ppp.build(), chosen, _ov_config(core, chosen))
        self.out = self.compiled.output(0)
        self._local = threading.local()

    def _preprocess(self, frame: np.ndarray) -> tuple[np.ndarray, int, int]:
        """Letterbox em uint8 num canvas reaproveitado por thread (sem alocar por quadro)."""
        h, w = frame.shape[:2]
        ew, eh = self.entrada
        scale = min(ew / w, eh / h)
        nw, nh = int(round(w * scale)), int(round(h * scale))
        canvas = getattr(self._local, "canvas", None)
        if canvas is None:
            canvas = self._local.canvas = np.full((eh, ew, 3), 114, np.uint8)
            self._local.dims = (nw, nh)
        elif self._local.dims != (nw, nh):
            canvas[:] = 114  # mudou o tamanho do quadro: limpa a borda do letterbox
            self._local.dims = (nw, nh)
        canvas[:nh, :nw] = cv2.resize(frame, (nw, nh))
        return canvas[None], nw, nh

    def infer(self, frame: np.ndarray, conf_th: float = 0.35) -> list[Detection]:
        blob, nw, nh = self._preprocess(frame)
        # Um InferRequest por thread de câmera: o request interno do CompiledModel é
        # único e dá "Infer Request is busy" quando dois canais inferem ao mesmo tempo.
        req = getattr(self._local, "req", None)
        if req is None:
            with _PASSAGEM.sozinho():
                req = self._local.req = self.compiled.create_infer_request()
        _PASSAGEM.entra()
        try:
            raw = req.infer([blob])[self.out]
        finally:
            _PASSAGEM.sai()
        return self._postprocess(raw, nw, nh, conf_th)

    def _postprocess(self, raw: np.ndarray, nw: int, nh: int, conf_th: float) -> list[Detection]:
        # YOLO26 é end-to-end (sem NMS). Saída típica: [1, N, 6] = x1,y1,x2,y2,conf,cls.
        arr = np.squeeze(raw)
        dets: list[Detection] = []
        if arr.ndim != 2:
            return dets
        if arr.shape[0] == 4 + 80:
            arr = _decode_raw_head(arr, conf_th)
        # normaliza para [N, >=6]
        elif arr.shape[0] in (6,) and arr.shape[1] != 6:
            arr = arr.T
        for row in arr:
            if row.shape[0] < 6:
                continue
            x1, y1, x2, y2, conf, cls_id = row[0], row[1], row[2], row[3], row[4], row[5]
            if conf < conf_th:
                continue
            zelo = COCO_TO_ZELO.get(int(cls_id))
            if zelo is None:
                continue
            # coords no espaço 640 (letterbox, imagem colada no canto sup. esq. com
            # tamanho nw×nh) -> normalizado [0..1] do frame original
            bx = x1 / nw
            by = y1 / nh
            bw = (x2 - x1) / nw
            bh = (y2 - y1) / nh
            sub = ""
            if int(cls_id) == SUB_CAMINHAO:
                comprida = (x2 - x1) >= CARRETA_ASPECTO * (y2 - y1) and bw >= CARRETA_LARGURA
                sub = "CARRETA" if comprida else "CAMINHAO"
            elif int(cls_id) == SUB_ONIBUS:
                sub = "ONIBUS"
            dets.append(
                Detection(
                    cls=zelo,
                    conf=float(conf),
                    sub=sub,
                    x=float(np.clip(bx, 0, 1)),
                    y=float(np.clip(by, 0, 1)),
                    w=float(np.clip(bw, 0, 1)),
                    h=float(np.clip(bh, 0, 1)),
                )
            )
        return dets
