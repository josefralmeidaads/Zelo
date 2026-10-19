"""Dois modelos lado a lado no MESMO quadro: onde um vê e o outro não (18/10).

Feito para decidir a troca do modelo da noite. O `avalia_perdidos.py` diz o que CADA modelo vê;
este diz onde eles DISCORDAM, que é o que decide — em especial as PESSOAS que um perde e o outro
não, porque zona de invasão e campainha disparam por pessoa.

Para cada quadro amostrado roda os dois modelos e conta, por classe:
  so_A / so_B   caixa forte (>= 0,35) que só um dos dois tem naquele lugar (IoU < 0,3 no outro)
  ambos         os dois têm
E guarda recortes dos casos "só um" para conferir a olho: é acerto de quem viu ou falso positivo?

Uso (de apps/detector):
  .venv/Scripts/python.exe -I ../../scripts/bateria/compara_modelos.py <gravação.mkv> <modeloA> <modeloB>
      [--min 2] [--inicio 0] [--hz 5] [--recortes <pasta>] [--saida arq.jsonl]
"""

from __future__ import annotations

import argparse
import json
import os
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
from zelo_detector.estabiliza import ENTRA  # noqa: E402
from zelo_detector.model import Model  # noqa: E402

CASA = 0.3  # IoU para considerar que os dois viram o MESMO objeto
# Limite POR (lado, classe): um teto global de 30 era gasto todo nos CARRO do começo do vídeo
# e não sobrava nenhum recorte de PESSOA — justo a classe que decide (zona e campainha).
MAX_POR_CASO = 12


def iou(a, b) -> float:
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    i = ix * iy
    return i / (a.w * a.h + b.w * b.h - i + 1e-9)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("modelo_a")
    ap.add_argument("modelo_b")
    ap.add_argument("--min", type=float, default=2.0)
    ap.add_argument("--inicio", type=float, default=0.0)
    ap.add_argument("--hz", type=float, default=5.0)
    ap.add_argument("--recortes", default="")
    ap.add_argument("--saida", default="")
    ap.add_argument("--max-recortes", type=int, default=MAX_POR_CASO, help="por lado e classe")
    ap.add_argument("--lentes", action="store_true", help="Garagem: duas lentes numa imagem só")
    a = ap.parse_args()
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)

    cfg = load_config()
    A, B = Model(a.modelo_a, cfg.device), Model(a.modelo_b, cfg.device)
    nome = Path(a.video).stem
    pasta = Path(a.recortes) if a.recortes else None
    if pasta:
        pasta.mkdir(parents=True, exist_ok=True)

    c = av.open(a.video)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    # Relógio: normalmente o pts do quadro. A gravação da Chácara (CareCam) vem com pts
    # quebrado — 402 quadros espalhados por 169.440 s, quase dois dias — e com ele a amostra
    # saía com 19 quadros de uma gravação de 10 min. Quando o pts dá um salto absurdo, o
    # relógio passa a ser o índice do quadro sobre a taxa declarada.
    taxa = float(s.average_rate or 15) or 15.0
    so_a: Counter = Counter()
    so_b: Counter = Counter()
    ambos: Counter = Counter()
    # Cobertura: QUADROS com pelo menos uma caixa da classe. É o que decide de verdade —
    # a zona dispara por quadro com PESSOA, não por quantidade de caixas no quadro.
    cob_a: Counter = Counter()
    cob_b: Counter = Counter()
    cob_ambos: Counter = Counter()
    recortes: Counter = Counter()
    t0 = None
    prox = 0.0
    quadros = 0
    lidos = 0
    ant = None
    porIndice = False
    for f in c.decode(s):
        t = float(f.time or 0)
        if not porIndice and ant is not None and (t - ant > 5.0 or t < ant):
            porIndice = True
        ant = t
        if porIndice:
            t = lidos / taxa
            t0 = 0.0
        lidos += 1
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
        da = [d for d in _infere(A, img, a.lentes) if d.conf >= ENTRA]
        db = [d for d in _infere(B, img, a.lentes) if d.conf >= ENTRA]
        quadros += 1
        ca, cb = {d.cls for d in da}, {d.cls for d in db}
        for k in ca | cb:
            if k in ca and k in cb:
                cob_ambos[k] += 1
            elif k in ca:
                cob_a[k] += 1
            else:
                cob_b[k] += 1
        for d in da:
            if any(o.cls == d.cls and iou(o, d) >= CASA for o in db):
                ambos[d.cls] += 1
            else:
                so_a[d.cls] += 1
                _corte(pasta, img, d, nome, r, "soA", recortes, a.max_recortes)
        for d in db:
            if not any(o.cls == d.cls and iou(o, d) >= CASA for o in da):
                so_b[d.cls] += 1
                _corte(pasta, img, d, nome, r, "soB", recortes, a.max_recortes)
    c.close()

    res = {
        "video": nome,
        "modelo_a": a.modelo_a,
        "modelo_b": a.modelo_b,
        "quadros": quadros,
        "relogio": "indice" if porIndice else "pts",
        "lentes": a.lentes,
        "ambos": dict(ambos),
        "so_a": dict(so_a),
        "so_b": dict(so_b),
        "cob_ambos": dict(cob_ambos),
        "cob_so_a": dict(cob_a),
        "cob_so_b": dict(cob_b),
        "recortes": sum(recortes.values()),
    }
    print(json.dumps(res, ensure_ascii=False), flush=True)
    if a.saida:
        with open(a.saida, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(res, ensure_ascii=False) + "\n")
    return 0


def _infere(m, img, lentes: bool):
    """Como o detector: na câmera de duas lentes, uma inferência por metade. Inferir a imagem
    empilhada inteira achataria cada lente e mediria outra coisa."""
    if not lentes:
        return m.infer(img, ENTRA)
    h, tot = img.shape[0] // 2, img.shape[0]
    out = []
    for k, parte in enumerate((img[:h], img[h:])):
        for d in m.infer(parte, ENTRA):
            d.y, d.h = (d.y * h + k * h) / tot, d.h * h / tot
            out.append(d)
    return out


def _corte(pasta, img, d, nome, r, tag, n: Counter, teto: int) -> None:
    """Recorte com uma folga em volta, para dar contexto a quem confere."""
    if pasta is None or n[tag, d.cls] >= teto:
        return
    alt, larg = img.shape[:2]
    fx, fy = 0.25 * d.w * larg, 0.25 * d.h * alt
    x1, y1 = max(0, int(d.x * larg - fx)), max(0, int(d.y * alt - fy))
    x2, y2 = min(larg, int((d.x + d.w) * larg + fx)), min(alt, int((d.y + d.h) * alt + fy))
    if x2 - x1 < 12 or y2 - y1 < 12:
        return
    cv2.imwrite(str(pasta / f"{nome}-{tag}-{d.cls}-{r:07.1f}s-{d.conf:.2f}.jpg"), img[y1:y2, x1:x2])
    n[tag, d.cls] += 1


if __name__ == "__main__":
    raise SystemExit(main())
