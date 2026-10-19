"""Avaliação de detecção em gravações de todas as câmeras (13/10).

Para cada gravação roda o 26s (em uso de dia) e o 26n a 5 inferências/s — como o detector — e
anota quadros com pessoa e com veículo, quantas caixas de cada classe, quadros em que só um dos
modelos vê pessoa, e recortes sorteados de cada detecção do 26s para conferir a olho (acerto ou
falso positivo). Câmera de duas lentes: uma inferência por lente, como na produção.

Uso (dentro de apps/detector):
  .venv/Scripts/python ../../scripts/bateria/avalia_deteccao.py <pasta de saída> <nome>=<gravação>[:lentes] ...
Saída: uma linha JSON por câmera em <pasta>/deteccao.jsonl e uma folha de recortes por câmera.
"""

import json
import random
import sys
from pathlib import Path

import av
import cv2
import numpy as np

from zelo_detector.model import Model

saida = Path(sys.argv[1])
saida.mkdir(parents=True, exist_ok=True)
mods = {"26s": Model("yolo26s_int8_640x384", "GPU"), "26n": Model("yolo26n_640x384", "GPU")}
GRUPO = {"PESSOA": "pessoa", "CARRO": "veiculo", "MOTO": "veiculo", "CACHORRO": "cachorro"}
random.seed(13)


def infere(m, img, lentes):
    if not lentes:
        return m.infer(img, 0.35)
    h, tot = img.shape[0] // 2, img.shape[0]
    out = []
    for k, parte in enumerate((img[:h], img[h:])):
        for d in m.infer(parte, 0.35):
            d.y, d.h = (d.y * h + k * h) / tot, d.h * h / tot
            out.append(d)
    return out


def recorte(img, d):
    H, W = img.shape[:2]
    x1, y1 = int(max(0, d.x - d.w * 0.3) * W), int(max(0, d.y - d.h * 0.2) * H)
    x2, y2 = int(min(1, d.x + d.w * 1.3) * W), int(min(1, d.y + d.h * 1.2) * H)
    c = img[y1:y2, x1:x2]
    if c.size == 0:
        return None
    f = min(150 / c.shape[1], 150 / c.shape[0])
    c = cv2.resize(c, (max(1, int(c.shape[1] * f)), max(1, int(c.shape[0] * f))))
    tela = np.zeros((170, 150, 3), np.uint8)
    tela[20 : 20 + c.shape[0], : c.shape[1]] = c
    rot = (d.sub or d.cls)[:7]
    cv2.putText(tela, f"{rot} {d.conf:.2f}", (2, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (0, 255, 255), 1)
    return tela


for arg in sys.argv[2:]:
    nome, resto = arg.split("=", 1)
    lentes = resto.endswith(":lentes")
    arq = resto.removesuffix(":lentes")
    c = av.open(arq)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    passo = max(1, round(float(s.average_rate or 15) / 5))
    n = inf = 0
    conta = {k: {"quadros_pessoa": 0, "quadros_veiculo": 0, "caixas": {}} for k in mods}
    so = {"26s": 0, "26n": 0}
    amostras: dict[str, list] = {"pessoa": [], "veiculo": [], "cachorro": []}
    vistos = {"pessoa": 0, "veiculo": 0, "cachorro": 0}
    for f in c.decode(s):
        n += 1
        if n % passo:
            continue
        inf += 1
        img = f.to_ndarray(format="bgr24")
        dets = {k: infere(m, img, lentes) for k, m in mods.items()}
        for k, ds in dets.items():
            grupos = {GRUPO.get(d.cls) for d in ds}
            conta[k]["quadros_pessoa"] += "pessoa" in grupos
            conta[k]["quadros_veiculo"] += "veiculo" in grupos
            for d in ds:
                rot = d.sub or d.cls
                conta[k]["caixas"][rot] = conta[k]["caixas"].get(rot, 0) + 1
        ps = any(d.cls == "PESSOA" for d in dets["26s"])
        pn = any(d.cls == "PESSOA" for d in dets["26n"])
        so["26s"] += ps and not pn
        so["26n"] += pn and not ps
        # amostragem de reservatório: recortes sorteados ao longo da gravação inteira
        for d in dets["26s"]:
            g = GRUPO.get(d.cls)
            if not g:
                continue
            vistos[g] += 1
            if len(amostras[g]) < 8:
                amostras[g].append((d, img))
            elif random.random() < 8 / vistos[g]:
                amostras[g][random.randrange(8)] = (d, img)
        # guarda só os recortes (não o quadro inteiro) para não encher a memória
        for g in amostras:
            amostras[g] = [(d, i if isinstance(i, np.ndarray) and i.ndim == 3 and i.shape[0] == 170 else recorte(i, d)) for d, i in amostras[g]]
    c.close()
    r = {"camera": nome, "gravacao": Path(arq).name, "inferencias": inf, "lentes": lentes, **{k: v for k, v in conta.items()}, "so_26s_ve_pessoa": so["26s"], "so_26n_ve_pessoa": so["26n"]}
    with open(saida / "deteccao.jsonl", "a", encoding="utf-8") as out:
        out.write(json.dumps(r, ensure_ascii=False) + "\n")
    linhas = []
    for g in ("pessoa", "veiculo", "cachorro"):
        cel = [i for _, i in amostras[g] if i is not None]
        if not cel:
            continue
        while len(cel) < 8:
            cel.append(np.zeros((170, 150, 3), np.uint8))
        linhas.append(np.hstack(cel))
    if linhas:
        cv2.imwrite(str(saida / f"amostras-{nome}.jpg"), np.vstack(linhas), [cv2.IMWRITE_JPEG_QUALITY, 82])
    print(json.dumps({"camera": nome, "inferencias": inf, "26s_quadros_pessoa": conta["26s"]["quadros_pessoa"], "26n_quadros_pessoa": conta["26n"]["quadros_pessoa"], "26s_quadros_veiculo": conta["26s"]["quadros_veiculo"], "so_26s": so["26s"], "so_26n": so["26n"]}, ensure_ascii=False), flush=True)
