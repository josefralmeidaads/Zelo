"""Exporta YOLO26n para OpenVINO. Rode 1x antes do primeiro `start`.

Único lugar onde Ultralytics/PyTorch entram. Uso: `uv run --extra export zelo-export`.
"""

from __future__ import annotations

import sys
from pathlib import Path

from .config import load_config
from .model import MODELS_DIR


def main() -> int:
    try:
        from ultralytics import YOLO
    except ImportError:
        print("ultralytics não instalado. rode: uv sync --extra export", file=sys.stderr)
        return 1

    cfg = load_config()
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    name = cfg.model

    print(f"baixando/convertendo {name} -> OpenVINO em {MODELS_DIR}")
    model = YOLO(f"{name}.pt")
    out = model.export(format="openvino", imgsz=640, half=False)
    print(f"exportado: {out}")

    # move para models/ se o export caiu noutro lugar
    exported = Path(out)
    target = MODELS_DIR / exported.name
    if exported.resolve() != target.resolve():
        import shutil

        if target.exists():
            shutil.rmtree(target)
        shutil.move(str(exported), str(target))
        print(f"movido para {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
