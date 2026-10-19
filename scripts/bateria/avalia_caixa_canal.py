"""Caixa atrasada e caixa fantasma no ao vivo, com o Canal do RUNTIME (16/10; relato do usuário com prints).

Roda o `camera.Canal` da produção (portão de movimento, zoom do canal 1, histerese, "ignorar", zonas e
ritmo rápido da produção) sobre a gravação do stream de detecção, com o relógio do vídeo, e guarda a
lista de caixas que ele publica a cada inferência. Nos quadros exibidos (15/s) compara com a VERDADE —
o mesmo modelo inferido naquele quadro (mais o zoom, onde houver) — supondo que a caixa chega ao
painel LAT ms depois do quadro inferido (inferência + entrega).
Métricas, por latência:
- objetos que andam (verdade ≥ ANDA do quadro/s): IoU da caixa mostrada (mediana, p10), % que "perdeu
  o enquadramento" (IoU < 0,5), erro do centro;
- fantasmas: caixa mostrada sem objeto da mesma classe por perto (IoU < 0,1), dentro e fora do zoom;
- variante "desloca": a caixa andada pela velocidade do objeto até o quadro exibido (limite 0,4 s).
Uso (de apps/detector): .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_caixa_canal.py
        <gravação.mkv> [--min 10] [--inicio 0] [--lat 40,120,300] [--verdade cache.pkl]
--verdade (17/10): guarda a verdade (que não depende do código nem do .env do Canal) na 1ª rodada e a
reaproveita nas seguintes — comparar variantes custa só o Canal. O cache vale para a mesma gravação,
--min e --inicio (conferido).
"""

from __future__ import annotations

import argparse
import json
import os
import pickle
import statistics as st
import sys
import time as tempo_real
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "apps" / "detector"))
os.environ["ZELO_DETECCAO_A_PARTE"] = "0"  # inferência no laço: a latência entra pelo --lat

import av  # noqa: E402
import psutil  # noqa: E402

from zelo_detector import camera  # noqa: E402
from zelo_detector.camera import Canal, ChannelState, _bgr, _filtra  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.dianoite import Dia, Seletor, SobDemanda  # noqa: E402

EXIBE = 15
ANDA = 0.15
JANELA = 6  # quadros exibidos (0,4 s) para medir a velocidade da verdade: o tremor de 1 px não conta
AREA_MIN = 0.003  # objetos menores que isso (gente minúscula ao fundo) ficam fora da conta de IoU
CASA = 0.25  # distância máxima do centro (fração do quadro) para ser o mesmo objeto
DESLOCA_MAX_S = 0.4
PARADO = 0.02
# Faixas de velocidade da verdade (fração do quadro/s; 17/10): o carro "um pouco mais rápido" do relato do
# usuário é o médio/rápido. Atravessar o quadro em ~1,7 s = 0,6/s.
FAIXAS = (("lento", 0.0, 0.3), ("medio", 0.3, 0.6), ("rapido", 0.6, 99.0))
T0 = 1_000_000.0
G_IGN = {1: "pessoas", 2: "veiculos", 3: "animais"}


class Relogio:
    agora = T0

    def time(self):
        return self.agora

    def __getattr__(self, nome):
        return getattr(tempo_real, nome)


def caixa(d) -> tuple[float, float, float, float]:
    return (d["x"], d["y"], d["w"], d["h"])


def iou(a, b) -> float:
    ix = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-9)


def centro(b):
    return (b[0] + b[2] / 2, b[1] + b[3] / 2)


def vel(antes: list[dict], agora: list[dict], dt: float) -> list[tuple[float, float]]:
    """Velocidade (fração do quadro/s) de cada caixa de `agora`: o mesmo objeto em `antes` é o da mesma
    classe com o centro mais perto (até CASA) — carro rápido nem sobrepõe a caixa de 0,4 s antes."""
    out = []
    for d in agora:
        cx, cy = centro(caixa(d))
        cand = []
        for a in antes:
            if a["cls"] != d["cls"]:
                continue
            ax, ay = centro(caixa(a))
            cand.append((((cx - ax) ** 2 + (cy - ay) ** 2) ** 0.5, ax, ay))
        m = min(cand, default=None)
        out.append(((cx - m[1]) / dt, (cy - m[2]) / dt) if m and m[0] <= CASA and dt > 0 else (0.0, 0.0))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--min", type=float, default=10.0)
    ap.add_argument("--inicio", type=float, default=0.0)
    ap.add_argument("--lat", default="40,120,300")
    ap.add_argument("--saida", default="")
    # Limiar da VERDADE (18/10). O padrão 0,35 é o limiar de entrada do detector, mas ele
    # penaliza por construção qualquer mecanismo que SEGURE caixa abaixo disso (a histerese):
    # a caixa segurada vira "fantasma" mesmo com o objeto na tela. Para julgar a histerese, a
    # verdade tem de enxergar tão fundo quanto ela (0,20 ou 0,10).
    ap.add_argument("--verdade-conf", type=float, default=0.35, dest="verdade_conf")
    ap.add_argument("--verdade", default="")
    a = ap.parse_args()
    psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    lats = [int(x) / 1000 for x in a.lat.split(",")]
    estado = json.loads((RAIZ / ".zelo-estado.json").read_text(encoding="utf-8"))
    nome = Path(a.video).stem
    ch = int(nome.split("canal")[1][0])

    cfg = load_config()
    dia = Dia(cfg.model, cfg.device)
    noite = SobDemanda(cfg.model_noite, cfg.device)
    noite.dia = dia
    noite.define_modo("s")
    relogio = Relogio()
    camera.time = relogio
    camera.emit = lambda _e: None
    canal = Canal(cfg, ch, Seletor(ch, dia, noite), ChannelState(detectar=True))
    canal.define_avisar({g for g in ("pessoas", "veiculos") if estado["avisos"].get(str(ch), {}).get(g)})
    lista_ign = estado["ignorar"].get(str(ch), [])
    canal.define_ignorar(
        [tuple(c[:4]) for c in lista_ign if len(c) == 4],
        [(tuple(c[:4]), G_IGN[c[4]]) for c in lista_ign if len(c) == 5 and c[4] in G_IGN],
    )
    canal.define_zonas({k: [tuple(p) for p in v] for k, v in estado["zonas"].get(str(ch), {}).items()})
    zoom = canal._zoom  # região do zoom (só canal com ZELO_ZOOM_<n>)
    # Conta as inferências do CANAL (custo), não as da verdade: o contador só vale dentro do on_frame.
    inferencias = [0, False]
    _infer, _extra = canal.model.infer, canal.model.infer_extra

    def conta(f):
        def g(*x, **k):
            inferencias[0] += inferencias[1]
            return f(*x, **k)
        return g

    canal.model.infer, canal.model.infer_extra = conta(_infer), conta(_extra)
    sub = cfg.subs(ch)[0]

    c = av.open(a.video)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    if a.inicio:
        c.seek(int(a.inicio * 60 / s.time_base), stream=s)
    t0 = None
    prox = 0.0
    publicadas: list[tuple[float, list[dict]]] = []  # (instante, lista) a cada troca da lista
    ultima = None
    exibidos: list[tuple[float, list[dict]]] = []  # (instante, verdade)
    chave_v = (Path(a.video).name, a.min, a.inicio, round(a.verdade_conf, 3))
    cache = None
    if a.verdade and Path(a.verdade).exists():
        cache = pickle.loads(Path(a.verdade).read_bytes())
        if cache.get("chave") != chave_v:
            raise SystemExit(f"cache da verdade é de outra gravação/trecho: {cache.get('chave')}")
        exibidos = cache["exibidos"]
    w0 = tempo_real.time()
    for f in c.decode(s):
        t = float(f.time or 0)
        t0 = t if t0 is None else t0
        r = t - t0
        if r > a.min * 60:
            break
        relogio.agora = T0 + r
        inferencias[1] = True
        canal.on_frame(sub, f, s.codec_context.name)
        inferencias[1] = False
        # Só conta como inferência nova quando as caixas MUDAM (com a cena parada o Canal troca a lista
        # a cada quadro com as mesmas caixas: contar isso deixaria a caixa "mais nova" do que é).
        lista = [dict(d) for d in canal.state.boxes.lista]
        if lista != ultima:
            publicadas.append((r, lista))
            ultima = lista
        if r >= prox and cache is None:
            prox += 1 / EXIBE
            img = _bgr(f)
            dets = canal.model.infer(img, a.verdade_conf)
            if zoom is not None and not canal.model.em_ir:
                dets = zoom.junta(dets, canal.model.infer_extra(zoom.recorte(img)))
            exibidos.append((r, _filtra(dets, canal.state.toggles, canal._ignorar, canal._ignorar_tip)))
    c.close()
    if a.verdade and cache is None:
        Path(a.verdade).write_bytes(pickle.dumps({"chave": chave_v, "exibidos": exibidos}))
    print(f"{nome}: canal {ch}, {len(exibidos)} quadros exibidos, {len(publicadas)} listas publicadas, "
          f"{inferencias[0]} inferências do canal, "
          f"{(tempo_real.time() - w0) / 60:.1f} min de máquina; zoom {'sim' if zoom else 'não'}", flush=True)

    res = {}
    for lat in lats:
        # hoje: a caixa como sai; desloca: andada pela velocidade estimada AQUI (entre listas publicadas);
        # campo: andada pelos vx/vy que o próprio detector publicou (ZELO_CAIXA_ANDA; código novo).
        for nomev in ("hoje", "desloca", "campo"):
            ious, erros, fant, fant_zoom, mostradas_n = [], [], 0, 0, 0
            por_faixa: dict[str, list[float]] = {f[0]: [] for f in FAIXAS}
            # Continuidade (18/10, relato do dono nos canais 1 e 2: "a caixa fica pulando ou se
            # perdendo"). Acompanha cada objeto da VERDADE que anda, pelo centro mais perto da mesma
            # classe, e conta quantas vezes ele PERDE a caixa de um quadro exibido para o outro
            # (piscada) e em quantos quadros ele fica sem caixa nenhuma.
            trilhas: list[dict] = []
            piscadas = 0
            sem_caixa = 0
            acompanhados = 0
            j = -1
            for k, (t, verdade) in enumerate(exibidos):
                while j + 1 < len(publicadas) and publicadas[j + 1][0] + lat <= t:
                    j += 1
                if j < 0:
                    continue
                ti, mostr = publicadas[j]
                idade = min(t - ti, DESLOCA_MAX_S)
                v_m = vel(publicadas[j - 1][1], mostr, ti - publicadas[j - 1][0]) if j else [(0.0, 0.0)] * len(mostr)
                caixas_m = []
                for d, (vx, vy) in zip(mostr, v_m):
                    b = caixa(d)
                    if nomev == "desloca" and (vx * vx + vy * vy) ** 0.5 >= PARADO:
                        b = (b[0] + vx * idade, b[1] + vy * idade, b[2], b[3])
                    elif nomev == "campo" and (d.get("vx") or d.get("vy")):
                        b = (b[0] + d.get("vx", 0) * idade, b[1] + d.get("vy", 0) * idade, b[2], b[3])
                    caixas_m.append((d["cls"], b))
                mostradas_n += len(caixas_m)
                for cls, b in caixas_m:
                    if not any(dv["cls"] == cls and iou(caixa(dv), b) >= 0.1 for dv in verdade):
                        fant += 1
                        if zoom is not None:
                            zx, zy, zw, zh = zoom.regiao
                            cx, cy = centro(b)
                            fant_zoom += zx <= cx <= zx + zw and zy <= cy <= zy + zh
                ant = exibidos[k - JANELA][1] if k >= JANELA else []
                neste_quadro: list[tuple[str, float, float, bool]] = []
                for dv, (vx, vy) in zip(verdade, vel(ant, verdade, JANELA / EXIBE)):
                    if (vx * vx + vy * vy) ** 0.5 < ANDA or dv["w"] * dv["h"] < AREA_MIN:
                        continue
                    cands = [(iou(caixa(dv), b), b) for cls, b in caixas_m if cls == dv["cls"]]
                    m = max(cands, default=(0.0, None), key=lambda x: x[0])
                    ious.append(m[0])
                    vel_v = (vx * vx + vy * vy) ** 0.5
                    for nome_f, lo, hi in FAIXAS:
                        if lo <= vel_v < hi:
                            por_faixa[nome_f].append(m[0])
                    if m[1] is not None:
                        (cx, cy), (mx, my) = centro(caixa(dv)), centro(m[1])
                        erros.append(100 * ((cx - mx) ** 2 + (cy - my) ** 2) ** 0.5)
                    vcx, vcy = centro(caixa(dv))
                    neste_quadro.append((dv["cls"], vcx, vcy, m[0] > 0))
                # Casa cada objeto deste quadro com a trilha da mesma classe de centro mais perto
                # (até CASA, o mesmo critério do `vel`); o resto das trilhas é esquecido.
                sobram = list(trilhas)
                novas: list[dict] = []
                for cls, vcx, vcy, tem in neste_quadro:
                    perto = [
                        (((vcx - t["cx"]) ** 2 + (vcy - t["cy"]) ** 2) ** 0.5, t) for t in sobram if t["cls"] == cls
                    ]
                    d_t = min(perto, default=None, key=lambda x: x[0])
                    if d_t and d_t[0] <= CASA:
                        t = d_t[1]
                        sobram.remove(t)
                        if t["tinha"] and not tem:
                            piscadas += 1
                        t.update(cx=vcx, cy=vcy, tinha=tem)
                        novas.append(t)
                    else:
                        acompanhados += 1
                        novas.append({"cls": cls, "cx": vcx, "cy": vcy, "tinha": tem})
                    if not tem:
                        sem_caixa += 1
                trilhas = novas
            v, e = sorted(ious), sorted(erros)
            r = {
                "casos": len(v),
                "iou_med": round(st.median(v), 3) if v else None,
                "iou_p10": round(v[len(v) // 10], 3) if v else None,
                "perdeu_pct": round(100 * sum(x < 0.5 for x in v) / len(v), 1) if v else None,
                "erro_centro_med": round(st.median(e), 1) if e else None,
                "erro_centro_p90": round(e[int(len(e) * 0.9)], 1) if e else None,
                "fantasmas": fant,
                "fantasmas_zoom": fant_zoom,
                "mostradas": mostradas_n,
                # continuidade: quantas vezes um objeto que anda PERDEU a caixa de um quadro para o
                # outro, e em que fração dos quadros ele ficou sem caixa nenhuma
                "piscadas": piscadas,
                "objetos": acompanhados,
                "sem_caixa_pct": round(100 * sem_caixa / len(v), 1) if v else None,
                "piscadas_por_objeto": round(piscadas / acompanhados, 2) if acompanhados else None,
            }
            for nome_f, vs in por_faixa.items():
                r[f"perdeu_{nome_f}"] = round(100 * sum(x < 0.5 for x in vs) / len(vs), 1) if vs else None
                r[f"casos_{nome_f}"] = len(vs)
            res[f"{int(lat * 1000)}-{nomev}"] = r
            print(f"  lat {lat * 1000:.0f} ms {nomev:8s}: {r}", flush=True)
    if a.saida:
        with open(a.saida, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"video": nome, "min": a.min, "inicio": a.inicio, "inferencias": inferencias[0],
                                 "rapido": os.environ.get("ZELO_DETECT_RAPIDO", ""),
                                 "verdade_conf": a.verdade_conf,
                                 "variante": os.environ.get("VARIANTE", ""), **res}, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
