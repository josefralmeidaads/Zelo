"""Portão por lente na Garagem (13/10, noite): quantas inferências poupa e o que muda nas caixas.

Simula a detecção a 5 inferências/s sobre gravações de uma câmera de duas lentes, com o portão de
movimento da câmera inteira (como na produção). Quando o portão manda inferir:
- antes: infere as duas lentes;
- depois: cada lente tem o próprio portão; a parada repete as caixas da última inferência dela.
Compara as caixas (classe + IoU ≥ 0,5, confiança ≥ 0,35) e guarda recortes do que só um lado
tem, para conferir a olho.

Uso (dentro de apps/detector):
  .venv/Scripts/python ../../scripts/bateria/avalia_lentes.py <pasta de saída> <gravação> ...
"""

import json
import sys
from pathlib import Path

import av
import cv2
import numpy as np

from zelo_detector.model import Model
from zelo_detector.movimento import Portao, mini_luma

CONF = 0.35
saida = Path(sys.argv[1])
saida.mkdir(parents=True, exist_ok=True)
modelo = Model("yolo26s_int8_640x384", "GPU")


def iou(a, b) -> float:
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    i = ix * iy
    return i / (a.w * a.h + b.w * b.h - i + 1e-9)


def so_em(a: list, b: list) -> list:
    return [d for d in a if not any(d.cls == e.cls and iou(d, e) >= 0.5 for e in b)]


total = {"ticks": 0, "inferiu": 0, "lentes_antes": 0, "lentes_depois": 0, "so_antes": {}, "so_depois": {}, "caixas_antes": {}}
recortes: list[np.ndarray] = []
for arq in sys.argv[2:]:
    cont = av.open(arq)
    st = cont.streams.video[0]
    st.thread_type = "AUTO"
    inteiro, lentes = Portao(), (Portao(), Portao())
    guardadas: list[list | None] = [None, None]
    prox = None
    for frame in cont.decode(st):
        t = float(frame.pts * st.time_base)
        if prox is not None and t < prox:
            continue
        prox = (t if prox is None else prox) + 0.2
        total["ticks"] += 1
        mini = mini_luma(frame)
        if not inteiro.precisa_inferir(mini, t):
            continue
        total["inferiu"] += 1
        img = frame.to_ndarray(format="bgr24")
        h = img.shape[0] // 2
        mh = mini.shape[0] // 2
        for k in (0, 1):
            novas = modelo.infer(img[k * h : (k + 1) * h], CONF)  # o que "antes" teria
            total["lentes_antes"] += 1
            mexeu = lentes[k].precisa_inferir(mini[k * mh : (k + 1) * mh], t)
            if guardadas[k] is None or mexeu:
                guardadas[k] = novas
                total["lentes_depois"] += 1
            depois = guardadas[k]
            for d in novas:
                total["caixas_antes"][d.cls] = total["caixas_antes"].get(d.cls, 0) + 1
            for lado, lista in (("so_antes", so_em(novas, depois)), ("so_depois", so_em(depois, novas))):
                for d in lista:
                    total[lado][d.cls] = total[lado].get(d.cls, 0) + 1
                    if len(recortes) < 40:
                        parte = img[k * h : (k + 1) * h].copy()
                        x, y, w, hh = (int(v) for v in (d.x * 640, d.y * h, d.w * 640, d.h * h))
                        cv2.rectangle(parte, (x, y), (x + w, y + hh), (0, 255, 0) if lado == "so_antes" else (0, 0, 255), 2)
                        cv2.putText(parte, f"{lado} {d.cls} {d.conf:.2f} t={t:.1f}", (4, 20), 0, 0.55, (0, 255, 255), 2)
                        recortes.append(cv2.resize(parte, (320, 180)))
    cont.close()

print(json.dumps(total, ensure_ascii=False))
(saida / "lentes.json").write_text(json.dumps(total, ensure_ascii=False), encoding="utf-8")
if recortes:
    while len(recortes) % 4:
        recortes.append(np.zeros_like(recortes[0]))
    folha = np.vstack([np.hstack(recortes[i : i + 4]) for i in range(0, len(recortes), 4)])
    cv2.imwrite(str(saida / "lentes-diferencas.jpg"), folha)
print("FIM-LENTES")
