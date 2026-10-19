"""O rótulo de ÔNIBUS/CAMINHÃO sobrevive à noite? (19/10)

Relato do dono: o ônibus escolar parado nos canais 1 e 2 aparece como "CARRO 93%". Medido, são
dois problemas diferentes:
  1. ônibus é `bus` no COCO e só `truck` ganhava rótulo — corrigido em model.py;
  2. a régua do porte.py não enche à noite nesses canais, porque ali só passa caminhão e
     `aprende()` ignora quem já tem rótulo: sem régua, o rótulo é apagado de TODOS.

Este medidor mostra a correção do 2: aprende a régua na gravação de DIA da câmera e roda a
gravação de NOITE dos dois jeitos — sem régua (como era) e com a régua de dia (como fica).

Uso (de apps/detector):
  .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_porte.py \\
      <canal>:<gravação de dia>=<modelo>:<gravação de noite>=<modelo> ...  [--min 2] [--hz 5]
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
import psutil  # noqa: E402

from zelo_detector.camera import _bgr  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.estabiliza import ENTRA  # noqa: E402
from zelo_detector.model import Model  # noqa: E402
from zelo_detector.porte import Porte  # noqa: E402

_MODELOS: dict[str, Model] = {}


def _modelo(nome: str, device: str) -> Model:
    if nome not in _MODELOS:
        _MODELOS[nome] = Model(nome, device)
    return _MODELOS[nome]


def _roda(video: str, modelo: Model, porte: Porte, minutos: float, hz: float) -> Counter:
    """Passa a gravação pelo porte como a câmera faz, e conta o que o painel mostraria."""
    conta: Counter = Counter()
    c = av.open(video)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    t0 = None
    prox = 0.0
    for f in c.decode(s):
        t = float(f.time or 0)
        t0 = t if t0 is None else t0
        r = t - t0
        if r > minutos * 60:
            break
        if r < prox:
            continue
        prox = r + 1 / hz
        dets = [d for d in modelo.infer(_bgr(f), ENTRA) if d.conf >= ENTRA]
        antes = Counter(d.sub for d in dets if d.sub)
        for d in porte.ajusta(dets, r):
            if d.cls != "CARRO":
                continue
            conta[d.sub or "(sem rótulo)"] += 1
        for sub, n in antes.items():
            conta[f"modelo disse {sub}"] += n
    c.close()
    return conta


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("camaras", nargs="+", help="<canal>:<dia>=<modelo>:<noite>=<modelo>")
    ap.add_argument("--min", type=float, default=2.0)
    ap.add_argument("--hz", type=float, default=5.0)
    a = ap.parse_args()
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    cfg = load_config()

    for spec in a.camaras:
        canal, dia, noite = spec.split(":", 2)
        vdia, mdia = dia.split("=")
        vnoite, mnoite = noite.split("=")

        # 1. aprende a régua no dia, como a câmera faria
        aprendiz = Porte(cfg.miudo)
        _roda(vdia, _modelo(mdia, cfg.device), aprendiz, a.min, a.hz)
        regua = aprendiz.estado()

        # 2. a noite, dos dois jeitos
        sem = _roda(vnoite, _modelo(mnoite, cfg.device), Porte(cfg.miudo), a.min, a.hz)
        comp = Porte(cfg.miudo)
        semeadas = comp.semeia(regua)
        com = _roda(vnoite, _modelo(mnoite, cfg.device), comp, a.min, a.hz)

        print(
            json.dumps(
                {
                    "canal": int(canal),
                    "regua_do_dia": regua,
                    "faixas_semeadas": semeadas,
                    "noite_sem_regua": dict(sem),
                    "noite_com_regua": dict(com),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
