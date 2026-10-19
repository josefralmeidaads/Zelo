"""Caixa atrasada no ao vivo (16/10, relato do usuário com prints dos canais 1 e 2).

Mede, nas gravações do stream de detecção, quanto a caixa que o painel mostra fica longe do objeto
nos quadros exibidos, e testa a correção candidata (deslocar a caixa pela velocidade do objeto).

Modelo do runtime (camera.Canal): inferência a cada 1/DET_FPS s numa thread à parte; a caixa fica
pronta LAT ms depois do quadro inferido e vale para todos os quadros exibidos até a próxima.
- verdade: o mesmo modelo (Seletor, modo 26s) inferido em CADA quadro exibido (EXIBE q/s);
- "hoje": a última caixa pronta, como veio;
- "desloca": a mesma caixa deslocada por v·idade, v = deslocamento do mesmo objeto (mesma classe,
  IoU ≥ 0,3) entre as duas últimas inferências; idade = instante exibido − instante inferido,
  limitada a DESLOCA_MAX_S; parado (|v| pequeno) não mexe.
Casamento caixa mostrada × verdade: mesma classe, maior IoU. Métricas por objeto em movimento
(verdade andou ≥ ANDA do quadro por segundo): IoU (mediana, p10), fração com IoU < 0,5 ("perdeu o
enquadramento"), erro do centro em % da largura.
Uso (de apps/detector): .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_caixa_atrasada.py
        <gravação.mkv> [--lat 40,120] [--min 6] [--inicio 0]
"""

from __future__ import annotations

import argparse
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

DET_FPS = 5
EXIBE = 15
ANDA = 0.15  # fração do quadro por segundo (centro) para contar como "em movimento"
DESLOCA_MAX_S = 0.4
PARADO = 0.02  # |v| abaixo disso (fração/s): não desloca


def iou(a, b) -> float:
    ix = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-9)


def centro(b):
    return (b[0] + b[2] / 2, b[1] + b[3] / 2)


def caixas(dets):
    return [(d.cls, (d.x, d.y, d.w, d.h), d.conf) for d in dets if d.cls in ("CARRO", "MOTO", "PESSOA")]


def velocidades(antes, agora, dt):
    """Para cada caixa de `agora`: (vx, vy) em fração/s pelo mesmo objeto em `antes`."""
    out = []
    for cls, b, _ in agora:
        cand = [(iou(b, a), a) for c, a, _ in antes if c == cls]
        melhor = max(cand, default=(0, None), key=lambda x: x[0])
        if melhor[0] >= 0.3 and dt > 0:
            (cx, cy), (ax, ay) = centro(b), centro(melhor[1])
            out.append(((cx - ax) / dt, (cy - ay) / dt))
        else:
            out.append((0.0, 0.0))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--lat", default="40,120", help="latências de inferência a simular (ms)")
    ap.add_argument("--min", type=float, default=6.0, help="minutos de vídeo")
    ap.add_argument("--inicio", type=float, default=0.0, help="minuto de início")
    a = ap.parse_args()
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    lats = [int(x) / 1000 for x in a.lat.split(",")]
    cfg = load_config()
    dia = Dia(cfg.model, cfg.device)
    noite = SobDemanda(cfg.model_noite, cfg.device)
    noite.dia = dia
    noite.define_modo("s")
    canal = int(Path(a.video).stem.split("canal")[1][0]) if "canal" in Path(a.video).stem else 1
    modelo = Seletor(canal, dia, noite)

    # 1) uma passada: verdade em cada quadro exibido (15/s) + inferências do runtime (5/s)
    c = av.open(a.video)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    if a.inicio:
        c.seek(int(a.inicio * 60 / s.time_base), stream=s)
    t0 = None
    prox_exibe = prox_det = 0.0
    exibidos, inferidos = [], []  # (t, caixas)
    for f in c.decode(s):
        t = float(f.time or 0)
        t0 = t if t0 is None else t0
        r = t - t0
        if r > a.min * 60:
            break
        quer_exibe, quer_det = r >= prox_exibe, r >= prox_det
        if not (quer_exibe or quer_det):
            continue
        dets = caixas(modelo.infer(_bgr(f)))
        if quer_exibe:
            exibidos.append((r, dets))
            prox_exibe += 1 / EXIBE
        if quer_det:
            inferidos.append((r, dets))
            prox_det += 1 / DET_FPS
    c.close()

    # 2) para cada latência: o que o painel mostraria (hoje × deslocada) contra a verdade
    print(f"{Path(a.video).name}: {len(exibidos)} quadros exibidos, {len(inferidos)} inferências, canal {canal}")
    for lat in lats:
        res = {"hoje": [], "desloca": []}
        erro = {"hoje": [], "desloca": []}
        fantasma = {"hoje": 0, "desloca": 0}  # caixa mostrada sem objeto da mesma classe por perto
        mostradas_n = 0
        for k, (t, verdade) in enumerate(exibidos):
            prontos = [i for i, (ti, _) in enumerate(inferidos) if ti + lat <= t]
            if not prontos:
                continue
            i = prontos[-1]
            ti, mostradas = inferidos[i]
            idade = min(t - ti, DESLOCA_MAX_S)
            vel = velocidades(inferidos[i - 1][1], mostradas, ti - inferidos[i - 1][0]) if i else [(0, 0)] * len(mostradas)
            mostradas_n += len(mostradas)
            for (c2, m, _), (mvx, mvy) in zip(mostradas, vel):
                for nome in ("hoje", "desloca"):
                    mm = m
                    if nome == "desloca" and (mvx * mvx + mvy * mvy) ** 0.5 >= PARADO:
                        mm = (m[0] + mvx * idade, m[1] + mvy * idade, m[2], m[3])
                    if not any(cv == c2 and iou(bv, mm) >= 0.1 for cv, bv, _ in verdade):
                        fantasma[nome] += 1
            # velocidade da verdade (para saber quem está andando): quadro exibido anterior
            ant = exibidos[k - 1][1] if k else []
            vel_v = velocidades(ant, verdade, 1 / EXIBE)
            for (cls, b, _), (vx, vy) in zip(verdade, vel_v):
                if (vx * vx + vy * vy) ** 0.5 < ANDA:
                    continue
                for nome in ("hoje", "desloca"):
                    cands = []
                    for (c2, m, _), (mvx, mvy) in zip(mostradas, vel):
                        if c2 != cls:
                            continue
                        if nome == "desloca" and (mvx * mvx + mvy * mvy) ** 0.5 >= PARADO:
                            m = (m[0] + mvx * idade, m[1] + mvy * idade, m[2], m[3])
                        cands.append((iou(b, m), m))
                    melhor = max(cands, default=(0.0, None), key=lambda x: x[0])
                    res[nome].append(melhor[0])
                    if melhor[1] is not None:
                        (cx, cy), (mx, my) = centro(b), centro(melhor[1])
                        erro[nome].append(100 * ((cx - mx) ** 2 + (cy - my) ** 2) ** 0.5)
        for nome in ("hoje", "desloca"):
            v = sorted(res[nome])
            e = sorted(erro[nome])
            if not v:
                print(f"  lat {lat * 1000:.0f} ms {nome}: nenhum objeto em movimento")
                continue
            print(
                f"  lat {lat * 1000:.0f} ms {nome:8s}: {len(v)} casos em movimento · IoU mediana {st.median(v):.2f} "
                f"p10 {v[len(v) // 10]:.2f} · perdeu o enquadramento (IoU<0,5) {100 * sum(x < 0.5 for x in v) / len(v):.0f}% · "
                f"erro do centro mediana {st.median(e):.1f}% p90 {e[int(len(e) * 0.9)]:.1f}% · "
                f"fantasmas {fantasma[nome]} de {mostradas_n} caixas mostradas"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
