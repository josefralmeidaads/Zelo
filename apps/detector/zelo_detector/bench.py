"""Mede latência de inferência do YOLO26n em cada device OpenVINO desta máquina.

Uso: `uv run python -m zelo_detector.bench [modelo ...]`. Ajuda a escolher
ZELO_DEVICE e confirmar o orçamento de 50 ms/inferência (4 câmeras x 5 det/s).
"""

from __future__ import annotations

import sys
import time

import numpy as np
import openvino as ov

from .config import load_config
from .model import INPUT_SIZE, MODELS_DIR, Model


def main() -> int:
    cfg = load_config()
    core = ov.Core()
    devices = [d for d in core.available_devices if d.split(".")[0] in ("CPU", "GPU")]
    # sem argumentos mede o ZELO_MODEL; com argumentos compara (ex.: yolo26n yolo26n_int8)
    modelos = sys.argv[1:] or [cfg.model]
    print(f"devices OpenVINO: {core.available_devices}")
    print(f"modelos em {MODELS_DIR}\n")

    dummy = (np.random.rand(INPUT_SIZE, INPUT_SIZE, 3) * 255).astype(np.uint8)

    for nome in modelos:
        for dev in devices:
            try:
                m = Model(nome, dev)
            except FileNotFoundError as err:
                print(err)
                return 1
            for _ in range(5):  # warmup
                m.infer(dummy)
            n = 50
            t0 = time.time()
            for _ in range(n):
                m.infer(dummy)
            ms = (time.time() - t0) / n * 1000
            budget = "OK" if ms <= 50 else "ACIMA do orçamento (50ms)"
            print(
                f"{nome:14} {dev:6}  {ms:6.1f} ms/inferência   ~{1000 / ms:5.1f} inf/s   [{budget}]"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
