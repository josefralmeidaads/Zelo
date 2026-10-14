"""Resume rodadas da bateria rodada14.sh lado a lado (média das rodadas de cada lado).

Uso: python scripts/bateria/tabela14.py <prefixo A> <prefixo B>
     ex.: python scripts/bateria/tabela14.py sem-ponte com-ponte   (junta sem-ponte-1, -2, ...)
"""

import glob
import json
import statistics as st
import sys

SAIDA = "scripts/bateria/saida"


def _rodadas(prefixo: str) -> list[str]:
    return sorted({p.split("\\")[-1].split("/")[-1].split(".")[0] for p in glob.glob(f"{SAIDA}/{prefixo}*.jsonl")})


def _linhas(rot: str, ext: str) -> list[dict]:
    try:
        return [json.loads(x) for x in open(f"{SAIDA}/{rot}.{ext}", encoding="utf-8") if x.strip()]
    except FileNotFoundError:
        return []


def _med(v: list) -> float | None:
    v = [x for x in v if x is not None]
    return round(st.mean(v), 1) if v else None


def resumo(prefixo: str) -> dict[str, float | None]:
    r: dict[str, list] = {}

    def poe(k: str, v) -> None:
        r.setdefault(k, []).append(v)

    lats: dict[str, list[int]] = {}
    for rot in _rodadas(prefixo):
        for a in _linhas(rot, "abrir.jsonl"):
            m = "pc" if a["modo"] == "normal" else "4g"
            for grupo, cams in (("DVR detectando (1-3)", "123"), ("DVR sem detectar (4)", "4"),
                                ("um stream (5-7)", "567"), ("Casa da Roça (8)", "8")):
                if not any(c in a["uma_ms_mediana"] for c in cams):
                    continue
                poe(f"abrir {m} uma: {grupo}", _med([a["uma_ms_mediana"].get(c) for c in cams]))
                poe(f"abrir {m} todas: {grupo}", _med([a["todas_ms_mediana"].get(c) for c in cams]))
            poe(f"abrir {m} todas: última câmera", _med(a["todas_ultima_ms"]))
        for m in _linhas(rot, "jsonl"):
            chave = f"{m['rotulo'].split('-')[-1]} {m['rede']}"
            for k in ("quadros_s_por_camera", "pior_camera_q_s", "pior_segundo", "segundos_abaixo_de_11",
                      "atraso_ms_mediana", "atraso_ms_p95", "buracos_1s", "mbps", "detector_cpu", "gateway_cpu"):
                poe(f"{chave}: {k}", m.get(k))
            if m.get("passou_ao_economico_s") is not None:
                poe(f"{chave}: passou ao econômico (s)", m["passou_ao_economico_s"])
        for x in _linhas(rot, "recursos.jsonl"):
            fase = x["rotulo"].split("-")[-1]
            for k in ("gpu_detector", "ram_detector_mb", "ram_gateway_mb", "ram_livre_mb"):
                poe(f"recursos {fase}: {k}", x.get(k))
        try:
            for linha in open(f"{SAIDA}/{rot}.lat.txt", encoding="utf-8", errors="replace"):
                p = linha.split()
                if "LAT" in p:
                    i = p.index("LAT")
                    if p[i + 3] not in ("silencioso", "saida-som"):
                        lats.setdefault(p[i + 3], []).append(int(p[i + 1]))
        except FileNotFoundError:
            pass
    out = {k: _med(v) for k, v in r.items()}
    for tipo, v in lats.items():
        v.sort()
        out[f"aviso {tipo}: n"] = len(v)
        out[f"aviso {tipo}: mediana ms"] = v[len(v) // 2]
        out[f"aviso {tipo}: p95 ms"] = v[min(len(v) - 1, int(len(v) * 0.95))]
    return out


if __name__ == "__main__":
    a, b = sys.argv[1], sys.argv[2]
    ra, rb = resumo(a), resumo(b)
    print(f"rodadas {a}: {_rodadas(a)}  {b}: {_rodadas(b)}")
    print(f"{'medida':62s} {a:>12s} {b:>12s}")
    for k in sorted(set(ra) | set(rb)):
        print(f"{k:62s} {str(ra.get(k)):>12s} {str(rb.get(k)):>12s}")
