"""Garagem (duas lentes): 2 inferências de lote 1 × 1 de lote 2, modelo 26s INT8 640x384 na GPU.
CPU do processo (process_time) e relógio por par de lentes, intercalado; RAM a mais do modelo de lote 2.
Mesmo pré-processamento do runtime (PrePostProcessor u8 NHWC BGR).
Uso (de apps/detector): .venv/Scripts/python.exe -I ../../scripts/bateria/bench_lote.py"""

import sys
import time
from pathlib import Path

import cv2
import numpy as np
import openvino as ov
import psutil
from openvino.preprocess import ColorFormat, PrePostProcessor

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "apps" / "detector"))
from zelo_detector import model as M  # noqa: E402

psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
NOME = "yolo26s_int8_640x384"
xml = M.MODELS_DIR / f"{NOME}_openvino_model" / f"{NOME}.xml"
core = ov.Core()
core.set_property({"CACHE_DIR": str(M.MODELS_DIR / "cache")})


def compila(lote: int):
    m = core.read_model(str(xml))
    if lote != 1:
        m.reshape({m.input().get_any_name(): [lote, 3, 384, 640]})
    ppp = PrePostProcessor(m)
    ppp.input().tensor().set_element_type(ov.Type.u8).set_layout(ov.Layout("NHWC")).set_color_format(ColorFormat.BGR)
    ppp.input().model().set_layout(ov.Layout("NCHW"))
    ppp.input().preprocess().convert_element_type(ov.Type.f32).convert_color(ColorFormat.RGB).scale(255.0)
    return core.compile_model(ppp.build(), "GPU", M._ov_config(core, "GPU"))


rss = lambda: psutil.Process().memory_info().rss / 1e6  # noqa: E731
r0 = rss()
c1 = compila(1)
r1 = rss()
c2 = compila(2)
r2 = rss()
print(f"RAM: lote 1 +{r1 - r0:.0f} MB; lote 2 a mais +{r2 - r1:.0f} MB")
q1, q2 = c1.create_infer_request(), c2.create_infer_request()
# quadro real da Garagem (duas lentes 640x360 empilhadas)
cap = cv2.VideoCapture(str(M.MODELS_DIR.parent / "gravacoes" / "cam6-1310-manha.mkv"))
cap.set(cv2.CAP_PROP_POS_FRAMES, 300)
ok, img = cap.read()
img = cv2.resize(img, (640, 720))
lente = np.full((2, 384, 640, 3), 114, np.uint8)
lente[0, :360], lente[1, :360] = img[:360], img[360:]
# saídas iguais?
a = [q1.infer([lente[k : k + 1]])[c1.output(0)].copy() for k in (0, 1)]
b = q2.infer([lente])[c2.output(0)]
print("saídas iguais (máx. diferença):", float(max(np.abs(a[0][0] - b[0]).max(), np.abs(a[1][0] - b[1]).max())))
for _ in range(20):
    q1.infer([lente[:1]])
    q2.infer([lente])
res = {"2x lote1": [], "1x lote2": []}
for rodada in range(8):
    for nome in (("2x lote1", "1x lote2") if rodada % 2 else ("1x lote2", "2x lote1")):
        cpu0, t0 = time.process_time(), time.perf_counter()
        for _ in range(50):
            if nome == "2x lote1":
                q1.infer([lente[:1]])
                q1.infer([lente[1:]])
            else:
                q2.infer([lente])
            time.sleep(0.2)  # ritmo do runtime (5 detecções/s), GPU livre entre elas
        res[nome].append(((time.process_time() - cpu0) / 50 * 1000, ((time.perf_counter() - t0) / 50 - 0.2) * 1000))
for n, v in res.items():
    cpu = sorted(x[0] for x in v)
    rel = sorted(x[1] for x in v)
    print(f"{n}: CPU por par de lentes {cpu[len(cpu) // 2]:.1f} ms [{cpu[0]:.1f}–{cpu[-1]:.1f}], relógio {rel[len(rel) // 2]:.1f} ms [{rel[0]:.1f}–{rel[-1]:.1f}]")
