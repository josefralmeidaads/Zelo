"""O que o modelo VÊ e o Zelo não mostra (18/10; relato do dono: caminhão sem caixa no canal 2 e
perdas de pessoa/veículo no IR dos canais 1 e 2).

Roda o modelo da produção sobre a gravação com um limiar BEM baixo e separa, quadro a quadro:
  - o que passa de ENTRA (0,35) e vira caixa nova;
  - o que fica na faixa fraca (FICA 0,20 a ENTRA): só continua se a histerese segurar;
  - o que fica abaixo de FICA: o Zelo nunca mostra;
  - o que o modelo não vê de jeito nenhum (nenhuma detecção acima de --conf).
Assim se separa "o modelo não enxerga" de "o modelo enxerga fraco e a regra descarta" — são
correções diferentes.

Também guarda recortes das caixas da faixa fraca (e dos quadros sem nada) para conferir a olho:
caixa fraca que é objeto de verdade justifica mexer na regra; caixa fraca que é sombra, não.

Uso (de apps/detector):
  .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_perdidos.py <gravação.mkv>
      [--min 10] [--inicio 0] [--hz 5] [--conf 0.05] [--modelo <nome>] [--recortes <pasta>]
      [--saida arq.jsonl]
"""

from __future__ import annotations

import argparse
import json
import os
import statistics as st
import sys
from collections import Counter
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "apps" / "detector"))
os.environ["ZELO_DETECCAO_A_PARTE"] = "0"

import av  # noqa: E402
import cv2  # noqa: E402
import psutil  # noqa: E402

from zelo_detector.camera import _bgr  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.estabiliza import ENTRA, FICA  # noqa: E402
from zelo_detector.model import Model  # noqa: E402

FAIXAS = (("abaixo", 0.0, FICA), ("fraca", FICA, ENTRA), ("forte", ENTRA, 1.01))
MAX_RECORTES = 40


def faixa(conf: float) -> str:
    for nome, lo, hi in FAIXAS:
        if lo <= conf < hi:
            return nome
    return "forte"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--min", type=float, default=10.0)
    ap.add_argument("--inicio", type=float, default=0.0)
    ap.add_argument("--hz", type=float, default=5.0)
    ap.add_argument("--conf", type=float, default=0.05)
    # O detector troca de modelo de dia e de noite (dianoite.py). Aqui o padrão é o da NOITE,
    # que é quando o dono relatou as perdas; --modelo <nome> força outro.
    ap.add_argument("--modelo", default="")
    ap.add_argument("--recortes", default="")
    ap.add_argument("--saida", default="")
    a = ap.parse_args()
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)

    cfg = load_config()
    qual = a.modelo or cfg.model_noite or cfg.model
    modelo = Model(qual, cfg.device)
    nome = Path(a.video).stem
    pasta = Path(a.recortes) if a.recortes else None
    if pasta:
        pasta.mkdir(parents=True, exist_ok=True)

    c = av.open(a.video)
    s = c.streams.video[0]
    s.thread_type = "AUTO"

    por_classe: dict[str, Counter] = {}
    confs: dict[str, list[float]] = {}
    quadros = 0
    quadros_sem_nada = 0  # nenhuma detecção acima de --conf
    quadros_so_fraco = 0  # nada >= ENTRA, mas algo >= FICA
    maior_fraca = []  # (conf, cls, área) das fracas, para ordenar os recortes
    recortes = 0
    t0 = None
    prox = 0.0
    for f in c.decode(s):
        t = float(f.time or 0)
        t0 = t if t0 is None else t0
        r = t - t0
        if r < a.inicio:
            continue
        if r - a.inicio > a.min * 60:
            break
        if r < prox:
            continue
        prox = r + 1 / a.hz
        img = _bgr(f)
        dets = modelo.infer(img, a.conf)
        quadros += 1
        if not dets:
            quadros_sem_nada += 1
        elif not any(d.conf >= ENTRA for d in dets):
            quadros_so_fraco += 1
        for d in dets:
            por_classe.setdefault(d.cls, Counter())[faixa(d.conf)] += 1
            confs.setdefault(d.cls, []).append(d.conf)
            if faixa(d.conf) == "fraca":
                maior_fraca.append((d.conf, d.cls, d.w * d.h))
        # recortes das fracas, só quando não há nenhuma forte no quadro (é o caso do relato:
        # o objeto está lá e o Zelo não mostra nada)
        if pasta and recortes < MAX_RECORTES and dets and not any(d.conf >= ENTRA for d in dets):
            alt, larg = img.shape[:2]
            for d in sorted(dets, key=lambda x: -x.conf)[:1]:
                x1, y1 = max(0, int(d.x * larg)), max(0, int(d.y * alt))
                x2, y2 = min(larg, int((d.x + d.w) * larg)), min(alt, int((d.y + d.h) * alt))
                if x2 - x1 < 8 or y2 - y1 < 8:
                    continue
                corte = img[y1:y2, x1:x2]
                cv2.imwrite(str(pasta / f"{nome}-{r:07.1f}s-{d.cls}-{d.conf:.2f}.jpg"), corte)
                recortes += 1
    c.close()

    res = {
        "video": nome,
        "modelo": qual,
        "min": a.min,
        "hz": a.hz,
        "quadros": quadros,
        "quadros_sem_nada": quadros_sem_nada,
        "quadros_sem_nada_pct": round(100 * quadros_sem_nada / quadros, 1) if quadros else None,
        "quadros_so_fraco": quadros_so_fraco,
        "quadros_so_fraco_pct": round(100 * quadros_so_fraco / quadros, 1) if quadros else None,
        "por_classe": {k: dict(v) for k, v in sorted(por_classe.items())},
        "conf_mediana": {k: round(st.median(v), 3) for k, v in sorted(confs.items())},
        "fracas_grandes": sorted(((round(cf, 2), cl, round(ar, 4)) for cf, cl, ar in maior_fraca), reverse=True)[:10],
        "recortes": recortes,
    }
    print(json.dumps(res, ensure_ascii=False, indent=1), flush=True)
    if a.saida:
        with open(a.saida, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(res, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
