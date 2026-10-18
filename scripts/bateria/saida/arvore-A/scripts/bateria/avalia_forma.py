"""Regra de forma para PESSOA (13/10): caixa minúscula e quadrada quase nunca é pessoa (na Garagem,
um objeto de 14x13 px no balcão saía PESSOA 0,41 em 78% dos quadros). Mede, em gravações, quantas
caixas de pessoa a regra tiraria e salva os recortes de TODAS as que ela tiraria (até 32) para
conferir a olho que nenhuma é pessoa de verdade.
Uso (em apps/detector): .venv/Scripts/python ../../scripts/bateria/avalia_forma.py <folha.jpg> <alt_max_px> <gravação>[:lentes] ..."""
import sys
from pathlib import Path

import av
import cv2
import numpy as np

from zelo_detector.model import Model

folha, ALT = sys.argv[1], int(sys.argv[2])
m = Model("yolo26s_int8_640x384", "GPU")
cortes, tot_p, tot_tira = [], 0, 0
for arg in sys.argv[3:]:
    lentes = arg.endswith(":lentes")
    arq = arg.removesuffix(":lentes")
    c = av.open(arq)
    s = c.streams.video[0]
    s.thread_type = "AUTO"
    passo = max(1, round(float(s.average_rate or 15) / 5))
    n = p = tira = 0
    for f in c.decode(s):
        n += 1
        if n % passo:
            continue
        img = f.to_ndarray(format="bgr24")
        H, W = img.shape[:2]
        partes = [(img[: H // 2], 0), (img[H // 2 :], H // 2)] if lentes else [(img, 0)]
        for parte, dy in partes:
            ph = parte.shape[0]
            for d in m.infer(parte, 0.35):
                if d.cls != "PESSOA":
                    continue
                p += 1
                wpx, hpx = d.w * W, d.h * ph
                if hpx < ALT and wpx >= 0.9 * hpx:
                    tira += 1
                    if len(cortes) < 32 and (not cortes or cortes[-1][0] != (arq, n // 25)):
                        x1, y1 = int(max(0, d.x * W - 20)), int(max(0, d.y * ph - 20)) + dy
                        x2, y2 = int(min(W, (d.x + d.w) * W + 20)), int(min(ph, (d.y + d.h) * ph + 20)) + dy
                        cr = cv2.resize(img[y1:y2, x1:x2], (120, 120), interpolation=cv2.INTER_NEAREST)
                        cv2.putText(cr, f"{d.conf:.2f}", (2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1)
                        cortes.append(((arq, n // 25), cr))
    c.close()
    tot_p += p
    tot_tira += tira
    print(f"{Path(arq).stem:24s} pessoas {p:6d} | a regra tiraria {tira:5d} ({100 * tira / max(1, p):.1f}%)", flush=True)
print(f"TOTAL pessoas {tot_p} | tiraria {tot_tira} ({100 * tot_tira / max(1, tot_p):.1f}%)")
cel = [c for _, c in cortes]
if cel:
    while len(cel) % 8:
        cel.append(np.zeros((120, 120, 3), np.uint8))
    cv2.imwrite(folha, np.vstack([np.hstack(cel[i : i + 8]) for i in range(0, len(cel), 8)]), [cv2.IMWRITE_JPEG_QUALITY, 85])
