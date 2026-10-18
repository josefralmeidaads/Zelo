"""Detecção numa thread própria (camera.Canal._laco_deteccao, ZELO_DETECCAO_A_PARTE): a leitura do
vídeo não espera a GPU, a detecção pega sempre o quadro mais novo e o cão de guarda vê uma
inferência travada. Sem DVR nem GPU: modelo de mentira que demora o quanto o teste mandar.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_deteccao_a_parte.py
"""

import dataclasses
import os
import threading
import time

os.environ["ZELO_DETECCAO_A_PARTE"] = "1"
os.environ["ZELO_ANDANDO"] = ""

import av  # noqa: E402
import numpy as np  # noqa: E402

from zelo_detector import camera  # noqa: E402
from zelo_detector.camera import Canal, ChannelState  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.model import Detection  # noqa: E402


class _Modelo:
    em_ir = False
    name = "falso"
    device = "CPU"

    def __init__(self, demora: float) -> None:
        self.demora = demora
        self.vistos: list[int] = []  # marca de cada quadro inferido (pixel [0,0])
        self.solta = threading.Event()
        self.solta.set()

    def infer(self, img, _conf_th: float = 0.35):
        self.solta.wait()
        time.sleep(self.demora)
        self.vistos.append(int(img[0, 0, 0]))
        return [Detection("PESSOA", 0.9, 0.1, 0.1, 0.2, 0.5)]


def _canal(modelo: _Modelo) -> Canal:
    camera.emit = lambda _e: None
    camera.emit_quadro = lambda _c, _j: None
    cfg = dataclasses.replace(
        load_config(), movimento=False, histerese=False, farol=False, rapido=False, detect_fps=50,
        zoom={}, ignorar={},
    )  # fmt: skip
    c = Canal(cfg, 1, modelo, ChannelState(detectar=True))
    assert c._a_parte
    return c


def _quadro(marca: int) -> av.VideoFrame:
    img = np.zeros((180, 320, 3), np.uint8)
    img[0, 0, 0] = marca
    return av.VideoFrame.from_ndarray(img, format="bgr24")


def test_leitura_nao_espera_a_inferencia() -> None:
    modelo = _Modelo(demora=0.25)
    c = _canal(modelo)
    t = time.perf_counter()
    for k in range(10):
        c.on_frame(c.detect_sub, _quadro(k), "hevc")
    gasto = time.perf_counter() - t
    # 10 quadros com inferência de 250 ms: dentro da leitura seriam ≥ 250 ms
    assert gasto < 0.1, gasto
    deadline = time.time() + 3
    while not c.state.boxes.lista and time.time() < deadline:
        time.sleep(0.01)
    assert c.state.boxes.lista and c.state.boxes.lista[0]["cls"] == "PESSOA"


def test_detecao_pega_sempre_o_quadro_mais_novo() -> None:
    modelo = _Modelo(demora=0.0)
    modelo.solta.clear()  # a 1ª inferência fica presa enquanto chegam outros quadros
    c = _canal(modelo)
    c.on_frame(c.detect_sub, _quadro(1), "hevc")
    time.sleep(0.05)
    for k in range(2, 9):
        c.on_frame(c.detect_sub, _quadro(k), "hevc")
        time.sleep(0.03)  # passa da cadência (50/s): todo quadro estaria "na vez"
    modelo.solta.set()
    deadline = time.time() + 2
    while len(modelo.vistos) < 2 and time.time() < deadline:
        time.sleep(0.01)
    time.sleep(0.1)
    # o 1º (que estava preso) e o mais novo; os do meio foram trocados pelo seguinte
    assert modelo.vistos == [1, 8], modelo.vistos


def test_cao_de_guarda_ve_inferencia_travada() -> None:
    modelo = _Modelo(demora=0.0)
    modelo.solta.clear()
    c = _canal(modelo)
    c.on_frame(c.detect_sub, _quadro(1), "hevc")
    time.sleep(0.2)
    assert c.travado(time.time(), 0.1)
    assert not c.travado(time.time(), 5.0)
    modelo.solta.set()
    time.sleep(0.1)
    assert not c.travado(time.time(), 0.1)


def test_desligado_infere_dentro_da_leitura() -> None:
    os.environ["ZELO_DETECCAO_A_PARTE"] = "0"
    try:
        modelo = _Modelo(demora=0.0)
        camera.emit = lambda _e: None
        camera.emit_quadro = lambda _c, _j: None
        cfg = dataclasses.replace(
            load_config(), movimento=False, histerese=False, farol=False, rapido=False,
            detect_fps=50, zoom={}, ignorar={},
        )  # fmt: skip
        c = Canal(cfg, 1, modelo, ChannelState(detectar=True))
        c.on_frame(c.detect_sub, _quadro(3), "hevc")
        assert modelo.vistos == [3] and c._det_thread is None
    finally:
        os.environ["ZELO_DETECCAO_A_PARTE"] = "1"


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
