"""CPU do detector por fase num A/B de ab-cpu.sh: média do "processo" e das etapas do medidor
(ZELO_PERFIL) nas janelas de 20 s inteiras dentro de cada fase. Uso: python cpu_fases.py <rótulo>"""
import glob
import re
import statistics as st
import sys
from datetime import datetime

ROT = sys.argv[1]
O = "scripts/bateria/saida"
hora = lambda s: datetime.strptime(s, "%H:%M:%S")
fases = {}
ordem = [l.split() for l in open(f"{O}/{ROT}.fases.txt", encoding="utf-8")]
for (v, r, f, h), prox in zip(ordem, ordem[1:]):
    if f != "fim":
        fases.setdefault((v, r), []).append((f, hora(h), hora(prox[3])))
res = {}
for (v, r), lista in fases.items():
    texto = open(f"{O}/{ROT}-{v}-{r}.log", encoding="utf-8", errors="replace").read()
    for bloco in re.findall(r"\[perfil\] (\d\d:\d\d:\d\d) (\d+) s: processo ([\d.]+)%[^\n]*\n((?:\[perfil\]   [^\n]*\n)*)", texto):
        fim = hora(bloco[0]); dur = int(bloco[1])
        for f, a, b in lista:
            if (fim - a).total_seconds() >= dur and fim <= b:
                d = res.setdefault((f, v), {"processo": []})
                d["processo"].append(float(bloco[2]))
                for linha in bloco[3].splitlines():
                    m = re.match(r"\[perfil\]\s+([\d.]+)%\s+(.+?)\s{2}", linha)
                    if m:
                        d.setdefault(m.group(2), []).append(float(m.group(1)))
vals = sorted({v for _, v in res})
for f in ("fechado", "jpeg", "h264"):
    print(f"== {f}")
    chaves = sorted({k for (ff, v), d in res.items() if ff == f for k in d}, key=lambda k: (k != "processo", k))
    for k in chaves:
        cel = [f"{st.mean(res[(f, v)][k]):6.1f}% (n={len(res[(f, v)][k])})" if k in res.get((f, v), {}) else "      -" for v in vals]
        print(f"  {k[:40]:40s} " + "  ".join(f"{v}: {c}" for v, c in zip(vals, cel)))
