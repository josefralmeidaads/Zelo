"""Atraso dos avisos (linhas LAT do push falso) por tipo: do instante do evento até o serviço de
push recebê-lo. A saída ("silencioso"/"saida-som") mede a duração da visita, não atraso: fica de fora.
Uso: python scripts/bateria/lat.py saida/<rótulo>.lat.txt [...]"""
import sys

for arq in sys.argv[1:]:
    por: dict[str, list[int]] = {}
    for linha in open(arq, encoding="utf-8", errors="replace"):
        p = linha.split()
        if "LAT" not in p:
            continue
        i = p.index("LAT")
        tipo = p[i + 3]
        if tipo in ("silencioso", "saida-som"):
            continue
        por.setdefault(tipo, []).append(int(p[i + 1]))
    for tipo, v in sorted(por.items()):
        v.sort()
        print(f"{arq}: {tipo:10s} n={len(v):4d} mediana={v[len(v)//2]:5d} ms  p95={v[min(len(v)-1, int(len(v)*0.95))]:5d}  pior={v[-1]:5d}")
