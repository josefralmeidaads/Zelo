"""Descompasso entre o stream principal (de onde sai a caixa) e o substream (o que vai para a tela),
pela hora de CHEGADA de cada quadro a esta máquina (gravação de grava_dois_streams.py; 16/10).

Detecta veículos nos dois; para cada quadro do substream com veículo andando, interpola a posição do
mesmo veículo no principal num instante deslocado de Δ e procura o Δ que dá o menor erro mediano.
Δ > 0: o substream mostra o que o principal mostrou Δ ms ANTES (a tela está atrasada em relação à
caixa); Δ < 0: a tela está adiantada (a caixa chega "velha" além da conta).
Uso (de apps/detector): .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_dois_streams.py gravacoes/dois-1-AAAAMMDD-HHMM
"""

from __future__ import annotations

import json
import statistics as st
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "apps" / "detector"))

import av  # noqa: E402
import psutil  # noqa: E402

from zelo_detector.camera import _bgr  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.dianoite import Dia, Seletor, SobDemanda  # noqa: E402

VEIC = ("CARRO", "MOTO")


def deteccoes(arquivo: str, chegadas: list, modelo, cada: float) -> list[tuple[float, list]]:
    """(chegada, [(cx, cy, w, h)]) dos veículos, um quadro a cada `cada` s de chegada."""
    out = []
    c = av.open(arquivo)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    prox = 0.0
    for i, f in enumerate(c.decode(s)):
        if i >= len(chegadas):
            break
        t = chegadas[i][0]
        if t < prox:
            continue
        prox = t + cada
        ds = [d for d in modelo.infer(_bgr(f)) if d.cls in VEIC and d.w * d.h >= 0.003]
        out.append((t, [(d.x + d.w / 2, d.y + d.h / 2, d.w, d.h) for d in ds]))
    c.close()
    return out


def main() -> int:
    base = sys.argv[1]
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    marcas = json.loads(Path(f"{base}.json").read_text(encoding="utf-8"))
    cfg = load_config()
    dia = Dia(cfg.model, cfg.device)
    noite = SobDemanda(cfg.model_noite, cfg.device)
    noite.dia = dia
    noite.define_modo("s")
    modelo = Seletor(1, dia, noite)
    pri = deteccoes(f"{base}-principal.mkv", marcas["principal"], modelo, 1 / 15)
    sub = deteccoes(f"{base}-sub.mkv", marcas["sub"], modelo, 1 / 15)
    fim = pri[-1][0]
    sub = [x for x in sub if x[0] <= fim - 1]

    def no_principal(t: float, perto: tuple) -> tuple | None:
        """Centro do veículo do principal no instante t (interpolado), o mais perto de `perto`."""
        i = next((k for k, (tp, _) in enumerate(pri) if tp >= t), None)
        if not i:
            return None
        (t0, d0), (t1, d1) = pri[i - 1], pri[i]
        if t1 - t0 > 0.2 or not d0 or not d1:
            return None
        a = min(d0, key=lambda d: (d[0] - perto[0]) ** 2 + (d[1] - perto[1]) ** 2)
        b = min(d1, key=lambda d: (d[0] - a[0]) ** 2 + (d[1] - a[1]) ** 2)
        if ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 > 0.1:
            return None
        u = (t - t0) / (t1 - t0)
        return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)

    # quadros do substream com veículo andando (pelo próprio principal: anda ≥ 0,15 do quadro/s)
    amostras = []
    for t, ds in sub:
        for d in ds:
            p0, p1 = no_principal(t - 0.2, d), no_principal(t + 0.2, d)
            if p0 and p1 and ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2) ** 0.5 / 0.4 >= 0.15:
                amostras.append((t, d))
    print(f"{Path(base).name}: principal {len(pri)} quadros, sub {len(sub)}, amostras com veículo andando {len(amostras)}")
    resultados = []
    for dms in range(-600, 601, 33):
        erros = []
        for t, d in amostras:
            p = no_principal(t - dms / 1000, d)
            if p:
                erros.append(((p[0] - d[0]) ** 2 + (p[1] - d[1]) ** 2) ** 0.5)
        if len(erros) >= max(20, len(amostras) // 3):
            resultados.append((st.median(erros), dms, len(erros)))
    for e, dms, n in sorted(resultados)[:5]:
        print(f"  atraso {dms:+4d} ms: erro mediano {100 * e:.2f}% do quadro ({n} amostras)")
    zero = next((r for r in resultados if r[1] == 0), None)
    if zero:
        print(f"  (atraso 0: erro mediano {100 * zero[0]:.2f}%)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
