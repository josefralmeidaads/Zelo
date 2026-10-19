"""Veículo miúdo demais para o lugar (15/10): no canal 2 um objetinho no chão, perto da câmera, saía
CARRO 30–53% (print do usuário). Perto da câmera (embaixo na imagem) um carro de verdade é grande;
o porte.py já aprende a altura de um carro por faixa da imagem em cada câmera. Mede, em gravações,
quantos CARRO a regra tiraria (altura < RAZAO × a de um carro naquela faixa e confiança < CONF) e
salva os recortes de todos que ela tiraria (até 48) para conferir a olho que nenhum é veículo.
Imprime também a distribuição da razão dos CARRO com confiança alta (para ver a margem).
Uso (em apps/detector): .venv/Scripts/python ../../scripts/bateria/avalia_miudo.py <folha.jpg> <razão> <conf> <gravação>[:lentes] ..."""
import sys
from pathlib import Path

import av
import cv2
import numpy as np

from zelo_detector.model import Model
from zelo_detector.porte import Porte

folha, RAZAO, CONF = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
m = Model("yolo26s_int8_640x384", "GPU")
cortes, tot_v, tot_tira = [], 0, 0
razoes_altas: list[float] = []
for arg in sys.argv[4:]:
    lentes = arg.endswith(":lentes")
    arq = arg.removesuffix(":lentes")
    c = av.open(arq)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    passo = max(1, round(float(s.average_rate or 15) / 5))
    portes = [Porte(), Porte()]
    n = v = tira = 0
    for f in c.decode(s):
        n += 1
        if n % passo:
            continue
        agora = n / float(s.average_rate or 15)
        img = f.to_ndarray(format="bgr24")
        H, W = img.shape[:2]
        partes = [(img[: H // 2], 0), (img[H // 2 :], H // 2)] if lentes else [(img, 0)]
        for k, (parte, dy) in enumerate(partes):
            ph = parte.shape[0]
            dets = m.infer(parte, 0.35)
            porte = portes[k]
            porte.aprende(dets, agora)
            for d in dets:
                if d.cls != "CARRO":
                    continue
                v += 1
                r = porte.razao(d)
                if r is None:
                    continue
                if d.conf >= 0.6:
                    razoes_altas.append(r)
                if r < RAZAO and d.conf < CONF:
                    tira += 1
                    if len(cortes) < 48 and (not cortes or cortes[-1][0] != (arq, n // 25)):
                        x1, y1 = int(max(0, d.x * W - 30)), int(max(0, d.y * ph - 30)) + dy
                        x2, y2 = int(min(W, (d.x + d.w) * W + 30)), int(min(ph, (d.y + d.h) * ph + 30)) + dy
                        cr = cv2.resize(img[y1:y2, x1:x2], (120, 120), interpolation=cv2.INTER_NEAREST)
                        cv2.putText(cr, f"{d.conf:.2f} r{r:.2f}", (2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 255, 255), 1)
                        cortes.append(((arq, n // 25), cr))
    c.close()
    tot_v += v
    tot_tira += tira
    print(f"{Path(arq).stem:26s} carros {v:6d} | a regra tiraria {tira:5d} ({100 * tira / max(1, v):.1f}%)", flush=True)
print(f"TOTAL carros {tot_v} | tiraria {tot_tira} ({100 * tot_tira / max(1, tot_v):.1f}%)")
if razoes_altas:
    s = sorted(razoes_altas)
    q = lambda p: s[min(len(s) - 1, int(len(s) * p))]  # noqa: E731
    print(f"razão dos CARRO com conf >= 0,6: p1 {q(0.01):.2f} p5 {q(0.05):.2f} p50 {q(0.5):.2f} (n={len(s)})")
cel = [c for _, c in cortes]
if cel:
    while len(cel) % 8:
        cel.append(np.zeros((120, 120, 3), np.uint8))
    cv2.imwrite(folha, np.vstack([np.hstack(cel[i : i + 8]) for i in range(0, len(cel), 8)]), [cv2.IMWRITE_JPEG_QUALITY, 85])
