"""Exporta YOLO26n para OpenVINO. Rode 1x antes do primeiro `start`.

Único lugar onde Ultralytics/PyTorch entram. Uso:
  uv run --extra export python -m zelo_detector.export          # FP32
  uv run --extra export python -m zelo_detector.export --int8   # INT8 -> ZELO_MODEL=<nome>_int8

O INT8 é calibrado com frames das próprias câmeras (stream principal, o que o
detector usa), não com o COCO: a quantização se ajusta às cenas reais (noite/IR,
ângulo de CFTV), que é onde o INT8 mais perde precisão.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import time
from pathlib import Path

from .config import Config, load_config
from .model import MODELS_DIR

CALIB_DIR = MODELS_DIR.parent / "calib"


def _captura_calibracao(cfg: Config, destino: Path, por_canal: int, intervalo_s: float) -> int:
    """Grava `por_canal` frames JPEG de cada canal, espaçados no tempo para variar a cena."""
    import av
    import cv2

    destino.mkdir(parents=True, exist_ok=True)
    total = 0
    for ch in range(1, cfg.channels + 1):
        print(f"calibração: canal {ch} ({cfg.safe_rtsp_url(ch, 0)})")
        try:
            container = av.open(cfg.rtsp_url(ch, 0), options={"rtsp_transport": "tcp"}, timeout=8)
        except av.error.FFmpegError as err:
            print(f"  canal {ch} indisponível: {cfg.mascara(str(err))}", file=sys.stderr)
            continue
        n, proximo = 0, 0.0
        with container:
            for frame in container.decode(video=0):
                agora = time.monotonic()
                if agora < proximo:
                    continue
                proximo = agora + intervalo_s
                cv2.imwrite(str(destino / f"ch{ch}_{n:03d}.jpg"), frame.to_ndarray(format="bgr24"))
                n += 1
                if n >= por_canal:
                    break
        total += n
        print(f"  {n} frames")
    return total


def _dataset_yaml(imagens: Path, nomes: dict[int, str]) -> Path:
    """YAML mínimo para o Ultralytics: só imagens (sem rótulos), que é o que o NNCF usa."""
    import yaml

    yml = imagens.parent / "calib.yaml"
    yml.write_text(
        yaml.safe_dump({"path": str(imagens), "train": ".", "val": ".", "names": nomes}),
        encoding="utf-8",
    )
    return yml


def main() -> int:
    ap = argparse.ArgumentParser(description="Exporta o YOLO para OpenVINO")
    ap.add_argument("--int8", action="store_true", help="quantiza em INT8 (NNCF)")
    ap.add_argument("--por-canal", type=int, default=40, help="frames de calibração por canal")
    ap.add_argument("--intervalo", type=float, default=1.5, help="segundos entre frames")
    ap.add_argument("--recapturar", action="store_true", help="refaz os frames de calibração")
    ap.add_argument("--modelo", help="yolo26n | yolo26s (padrão: ZELO_MODEL sem _int8)")
    # Retangular (LxA, ex. 640x384): o quadro 16:9 ocupa 640x360; no quadrado 640x640,
    # 44% da inferência era borda. O nome ganha o sufixo _LxA (ZELO_MODEL=..._640x384).
    ap.add_argument("--imgsz", default="640", help="640 (quadrado) ou LxA, ex.: 640x384")
    args = ap.parse_args()

    try:
        from ultralytics import YOLO
    except ImportError:
        print("ultralytics não instalado. rode: uv sync --extra export", file=sys.stderr)
        return 1

    cfg = load_config()
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    name = args.modelo or cfg.model.split("_")[0]
    model = YOLO(f"{name}.pt")
    if "x" in args.imgsz:
        largura, altura = (int(v) for v in args.imgsz.lower().split("x"))
        imgsz: int | list[int] = [altura, largura]
        sufixo = f"_{largura}x{altura}"
    else:
        imgsz, sufixo = int(args.imgsz), ""

    extra: dict[str, object] = {}
    if args.int8:
        imagens = CALIB_DIR / "images"
        if args.recapturar and imagens.exists():
            shutil.rmtree(imagens)
        if not imagens.exists() or not any(imagens.glob("*.jpg")):
            if _captura_calibracao(cfg, imagens, args.por_canal, args.intervalo) == 0:
                print("nenhum frame de calibração capturado", file=sys.stderr)
                return 1
        extra = {"int8": True, "data": str(_dataset_yaml(imagens, model.names)), "fraction": 1.0}

    print(f"convertendo {name} -> OpenVINO {'INT8' if args.int8 else 'FP32'} em {MODELS_DIR}")
    out = Path(model.export(format="openvino", imgsz=imgsz, half=False, **extra))
    print(f"exportado: {out}")

    # O Model carrega models/<ZELO_MODEL>_openvino_model/<ZELO_MODEL>.xml; o INT8
    # ganha nome próprio para conviver com o FP32 e ser escolhido só pelo .env.
    final = (f"{name}_int8" if args.int8 else name) + sufixo
    target = MODELS_DIR / f"{final}_openvino_model"
    if out.resolve() != target.resolve():
        if target.exists():
            shutil.rmtree(target)
        shutil.move(str(out), str(target))
    for ext in (".xml", ".bin"):
        src = next(target.glob(f"*{ext}"))
        if src.name != f"{final}{ext}":
            src.rename(target / f"{final}{ext}")
    print(f"pronto: {target}  (ZELO_MODEL={final})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
