"""Caixa do zoom no lugar certo do quadro inteiro (camera.Canal._com_zoom), sem modelo.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_zoom.py
"""

import os

os.environ["ZELO_ZOOM_1"] = "0.25,0.0,0.5,0.5"
os.environ["ZELO_ANDANDO"] = ""

import numpy as np  # noqa: E402

from zelo_detector.camera import Canal, ChannelState  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.model import Detection  # noqa: E402


class _Modelo:
    """Faz as vezes do Seletor: o zoom vê uma pessoa no meio do recorte."""

    em_ir = False

    def __init__(self, conf: float = 0.6) -> None:
        self.conf = conf

    def infer_extra(self, _img, _conf_th: float = 0.35):
        return [Detection("PESSOA", self.conf, 0.4, 0.4, 0.2, 0.4)]


def _canal(andando: bool = False, conf: float = 0.6) -> Canal:
    os.environ["ZELO_ANDANDO"] = "1" if andando else ""
    return Canal(load_config(), 1, _Modelo(conf), ChannelState())  # type: ignore[arg-type]


def _roda(c: Canal, vezes: int = 1) -> list[Detection]:
    img = np.zeros((720, 1280, 3), np.uint8)
    rng = np.random.default_rng(0)
    dets: list[Detection] = []
    for k in range(vezes):
        mini = rng.integers(0, 255, (36, 64), dtype=np.uint8)  # sempre "mexeu": o zoom infere
        dets = c._com_zoom(img, mini, 100.0 + k, [])
    return dets


def _confere(d: Detection) -> None:
    # recorte (0,25; 0; 0,5; 0,5): (0,4; 0,4; 0,2; 0,4) do recorte = (0,45; 0,2; 0,1; 0,2) do quadro
    assert abs(d.x - 0.45) < 1e-6 and abs(d.y - 0.2) < 1e-6, (d.x, d.y)
    assert abs(d.w - 0.1) < 1e-6 and abs(d.h - 0.2) < 1e-6, (d.w, d.h)


def test_caixa_do_zoom_cai_no_lugar_certo():
    (d,) = _roda(_canal())
    _confere(d)


def test_caixa_do_zoom_no_lugar_certo_com_andando():
    (d,) = _roda(_canal(andando=True))
    _confere(d)


def test_zoom_parado_reusa_a_caixa_no_mesmo_lugar():
    c = _canal()
    _roda(c)
    img = np.zeros((720, 1280, 3), np.uint8)
    parado = np.full((36, 64), 80, np.uint8)
    c._com_zoom(img, parado, 200.0, [])
    (d,) = c._com_zoom(img, parado, 200.2, [])  # sem movimento: vale a do último zoom
    _confere(d)


def test_fraca_do_zoom_vai_para_o_andando_no_lugar_certo():
    c = _canal(andando=True, conf=0.2)
    assert _roda(c) == []  # abaixo de ENTRA: não vira caixa direto
    (d,) = c._zoom_fracas
    _confere(d)


def test_caixa_da_altura_toda_do_recorte_nao_entra():
    # beira do telhado do canal 4: "PESSOA" de cima a baixo do recorte (área dentro do limite)
    from zelo_detector.zoom import Zoom

    z = Zoom((0.3, 0.0, 0.5, 0.5))
    telhado = Detection("PESSOA", 0.8, 0.6, 0.0, 0.22, 0.98)
    longe = Detection("PESSOA", 0.5, 0.42, 0.32, 0.07, 0.28)
    assert [d.conf for d in z.junta([], [telhado, longe])] == [0.5]


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
