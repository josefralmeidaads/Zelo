"""Resume as medições da bateria9 lado a lado.
Uso: python scripts/bateria/tabela9.py <rótulo A> [<rótulo B>]   (lê scripts/bateria/saida/)"""
import json
import statistics
import sys
from pathlib import Path

O = Path(__file__).parent / "saida"


def le(rot):
    linhas = {}
    p = O / f"{rot}.jsonl"
    for l in p.read_text(encoding="utf-8").splitlines() if p.exists() else []:
        r = json.loads(l)
        if "erro" in r:
            continue
        linhas.setdefault((r["rotulo"].removeprefix(rot + "-"), r["rede"]), []).append(r)
    return linhas


def med(rs, k):
    v = [r[k] for r in rs if r.get(k) is not None]
    return round(statistics.median(v), 1) if v else None


def lat(rot):
    p = O / f"{rot}.lat.txt"
    v = {}
    for l in p.read_text().splitlines() if p.exists() else []:
        c = l.split()
        v.setdefault(c[4], []).append(int(c[2]))
    return {k: (len(x), round(statistics.median(x)), sorted(x)[int(len(x) * 0.95) - 1 if len(x) > 1 else 0], max(x)) for k, x in v.items()}


rots = sys.argv[1:]
dados = [le(r) for r in rots]
CAMPOS = [("quadros_s_por_camera", "q/s"), ("pior_segundo", "pior s"), ("segundos_abaixo_de_11", "s<11"), ("atraso_ms_mediana", "atraso"), ("atraso_ms_p95", "p95"), ("mbps", "Mbps"), ("detector_cpu", "det%"), ("gateway_cpu", "gw%"), ("inferencia_ms_mediana", "inf"), ("inferencia_ms_p95", "inf95"), ("alerta_ms_mediana", "alerta")]
print("medida | rede | " + " | ".join(f"{n} {' x '.join(rots)}" for _, n in CAMPOS))
for chave in dados[0]:
    print(f"{chave[0]} | {chave[1]} | " + " | ".join(" x ".join(str(med(d.get(chave, []), k)) for d in dados) for k, _ in CAMPOS))
for r in rots:
    p = O / f"{r}.recursos.jsonl"
    for l in p.read_text(encoding="utf-8-sig").splitlines() if p.exists() else []:
        print("recursos", l.strip().lstrip("﻿"))
    print("avisos (n, mediana, p95, pior ms)", r, lat(r))
