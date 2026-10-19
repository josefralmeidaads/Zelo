"""Compara configurações de detecção por EVENTOS numa gravação do DVR (a 5 det/s).

Uso:
  python -m zelo_detector.avaliar <video.dav> <modeloA> <modeloB> [...] [--canal N] [--amostras DIR]

O primeiro modelo é a referência. Para cada outro, por classe: eventos (trechos com a
classe, folga de 2 s), eventos perdidos e novos em relação à referência, e o tempo de
inferência. Com --amostras, salva uma imagem por evento novo/perdido para CONFERIR A OLHO
(contagem sozinha não diz se o evento novo é real ou falso positivo).
Aplica o mesmo filtro do runtime (ZELO_IGNORAR_<canal>).
"""

from __future__ import annotations

import argparse
import time
from collections import defaultdict
from pathlib import Path

import av
import cv2
import numpy as np

from .camera import Toggles, _filtra
from .config import load_config
from .model import Model

CLASSES = ("PESSOA", "CARRO", "MOTO")


def eventos(segs: set[int]) -> list[tuple[int, int]]:
    ev: list[tuple[int, int]] = []
    ini = ant = None
    for x in sorted(segs):
        if ini is None or ant is None:
            ini = ant = x
        elif x - ant <= 2:
            ant = x
        else:
            ev.append((ini, ant))
            ini = ant = x
    if ini is not None and ant is not None:
        ev.append((ini, ant))
    return ev


def _cobre(e: tuple[int, int], evs: list[tuple[int, int]]) -> bool:
    return any(a <= e[1] and e[0] <= b for a, b in evs)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("modelos", nargs="+")
    ap.add_argument(
        "--canal", type=int, default=0, help="para o filtro ZELO_IGNORAR (padrão: do nome)"
    )
    ap.add_argument("--amostras", help="pasta para imagens dos eventos que mudaram")
    a = ap.parse_args()
    cfg = load_config()
    canal = a.canal or int(Path(a.video).stem.split("canal")[-1][:1] or 0)
    ign = cfg.ignorar.get(canal, ())
    ms = {n: Model(n, cfg.device) for n in a.modelos}
    segs: dict[str, dict[str, set[int]]] = {n: defaultdict(set) for n in ms}
    tempo: dict[str, float] = defaultdict(float)
    quadros: dict[int, np.ndarray] = {}
    c = av.open(a.video)
    s = c.streams.video[0]
    prox, t0, n = 0.0, None, 0
    for f in c.decode(s):
        t = float(f.time or 0)
        t0 = t if t0 is None else t0
        t -= t0
        if t < prox:
            continue
        prox = t + 0.2
        n += 1
        img = f.to_ndarray(format="bgr24")
        if a.amostras and int(t) not in quadros:
            quadros[int(t)] = cv2.resize(img, (640, 360))
        for nome, m in ms.items():
            ini = time.perf_counter()
            dets = _filtra(m.infer(img), Toggles(), ign)
            tempo[nome] += time.perf_counter() - ini
            for d in dets:
                segs[nome][d["cls"]].add(int(t))
    c.close()
    ref = a.modelos[0]
    print(f"{Path(a.video).name}: {n} detecções; referência {ref}")
    for nome in ms:
        linha = []
        for cls in CLASSES:
            er, en = eventos(segs[ref][cls]), eventos(segs[nome][cls])
            perd = [e for e in er if not _cobre(e, en)]
            novos = [e for e in en if not _cobre(e, er)]
            linha.append(f"{cls[:3]} {len(en):2} (-{len(perd)} +{len(novos)})")
            if a.amostras and nome != ref:
                pasta = Path(a.amostras)
                pasta.mkdir(parents=True, exist_ok=True)
                for tipo, lista in (("novo", novos), ("perdido", perd)):
                    for ini, _ in lista[:20]:
                        if ini in quadros:
                            cv2.imwrite(
                                str(pasta / f"{nome}-{cls}-{tipo}-t{ini:04d}.jpg"), quadros[ini]
                            )
        print(f"  {nome:26} {tempo[nome] / n * 1000:5.1f} ms  " + "  ".join(linha))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
