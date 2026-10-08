"""YOLO26n em OpenVINO. Carrega o modelo exportado e roda inferência em um frame.

PyTorch/Ultralytics NÃO são importados aqui — só OpenVINO + numpy. O modelo
precisa ter sido exportado antes com `uv run zelo-export`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import openvino as ov

# COCO -> classe Zelo. Caminhonete costuma cair em "truck"; ônibus em "bus".
COCO_TO_ZELO: dict[int, str] = {
    0: "PESSOA",   # person
    2: "CARRO",    # car
    3: "MOTO",     # motorcycle
    5: "CARRO",    # bus
    7: "CARRO",    # truck
}

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
INPUT_SIZE = 640


@dataclass
class Detection:
    cls: str
    conf: float
    x: float  # normalizado [0..1]
    y: float
    w: float
    h: float


class Model:
    def __init__(self, name: str, device: str) -> None:
        xml = MODELS_DIR / f"{name}_openvino_model" / f"{name}.xml"
        if not xml.exists():
            raise FileNotFoundError(
                f"modelo não encontrado: {xml}\nrode `uv run zelo-export` primeiro"
            )
        core = ov.Core()
        available = core.available_devices
        chosen = device
        if device == "AUTO":
            chosen = "GPU" if "GPU" in available else "CPU"
        elif device not in available:
            chosen = "CPU"
        self.device = chosen
        self.compiled = core.compile_model(str(xml), chosen)
        self.out = self.compiled.output(0)

    def _preprocess(self, frame: np.ndarray) -> tuple[np.ndarray, float, float]:
        h, w = frame.shape[:2]
        scale = INPUT_SIZE / max(h, w)
        nw, nh = int(round(w * scale)), int(round(h * scale))
        resized = cv2.resize(frame, (nw, nh))
        canvas = np.full((INPUT_SIZE, INPUT_SIZE, 3), 114, dtype=np.uint8)
        canvas[:nh, :nw] = resized
        blob = canvas[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
        return np.ascontiguousarray(blob), nw / w, nh / h

    def infer(self, frame: np.ndarray, conf_th: float = 0.35) -> list[Detection]:
        h, w = frame.shape[:2]
        blob, rx, ry = self._preprocess(frame)
        raw = self.compiled([blob])[self.out]
        return self._postprocess(raw, w, h, rx, ry, conf_th)

    def _postprocess(
        self, raw: np.ndarray, w: int, h: int, rx: float, ry: float, conf_th: float
    ) -> list[Detection]:
        # YOLO26 é end-to-end (sem NMS). Saída típica: [1, N, 6] = x1,y1,x2,y2,conf,cls.
        arr = np.squeeze(raw)
        dets: list[Detection] = []
        if arr.ndim != 2:
            return dets
        # normaliza para [N, >=6]
        if arr.shape[0] in (6,) and arr.shape[1] != 6:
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
            # coords no espaço 640 (letterbox) -> frame original -> normalizado
            bx = (x1 / INPUT_SIZE) / rx
            by = (y1 / INPUT_SIZE) / ry
            bw = ((x2 - x1) / INPUT_SIZE) / rx
            bh = ((y2 - y1) / INPUT_SIZE) / ry
            dets.append(
                Detection(
                    cls=zelo,
                    conf=float(conf),
                    x=float(np.clip(bx, 0, 1)),
                    y=float(np.clip(by, 0, 1)),
                    w=float(np.clip(bw, 0, 1)),
                    h=float(np.clip(bh, 0, 1)),
                )
            )
        return dets
