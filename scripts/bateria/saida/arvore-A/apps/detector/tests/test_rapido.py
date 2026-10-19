"""Ritmo da detecção perto de uma zona (camera.Canal.on_frame), sem modelo nem DVR: relógio e
quadros de mentira, um "modelo" que devolve a pessoa onde o roteiro manda.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_rapido.py
"""

import dataclasses
import os

os.environ["ZELO_ANDANDO"] = ""
# O roteiro confere a inferência logo depois de cada quadro: inferência dentro da leitura (a
# thread de detecção própria tem o teste dela: test_deteccao_a_parte.py).
os.environ["ZELO_DETECCAO_A_PARTE"] = "0"

import av  # noqa: E402
import numpy as np  # noqa: E402

from zelo_detector import camera  # noqa: E402
from zelo_detector.camera import RAJADA_MAX, Canal, ChannelState  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.model import Detection  # noqa: E402

ZONA = [(0.0, 0.6), (0.35, 0.6), (0.35, 1.0), (0.0, 1.0)]  # pés = (x + 0,05; 0,70)
T0 = 1_000_000.0


class _Relogio:
    agora = T0

    def time(self) -> float:
        return self.agora


class _Modelo:
    """Faz as vezes do Seletor: a pessoa está onde `onde(t)` disser (None = ninguém)."""

    em_ir = False
    name = "falso"
    device = "CPU"

    def __init__(self, relogio: _Relogio, onde) -> None:
        self._relogio = relogio
        self._onde = onde
        self.vezes: list[float] = []

    def infer(self, _img, _conf_th: float = 0.35):
        t = round(self._relogio.agora - T0, 3)
        self.vezes.append(t)
        x = self._onde(t)
        return [] if x is None else [Detection("PESSOA", 0.8, x, 0.3, 0.1, 0.4)]


def _roda(onde, tempos, parado_depois: float | None = None, toque: bool = False):
    """Passa quadros nos instantes `tempos`. Quadros de ruído (sempre há movimento), salvo
    depois de `parado_depois`, quando o quadro se repete (o portão de movimento vetaria)."""
    relogio = _Relogio()
    camera.time = relogio
    eventos: list[tuple[float, dict]] = []
    camera.emit = lambda e: eventos.append((round(relogio.agora - T0, 3), e))
    cfg = dataclasses.replace(
        load_config(), rapido=True, movimento=True, histerese=True, farol=False, detect_fps=5,
        zoom={}, ignorar={}, zona_cedo=True, foto_perto=0,
        zona_toque=toque,  # padrão destes testes: a regra dos pés (os tempos são os dela)
    )  # fmt: skip
    modelo = _Modelo(relogio, onde)
    canal = Canal(cfg, 1, modelo, ChannelState(detectar=True))
    canal.define_zonas({"invasao": ZONA})
    rng = np.random.default_rng(7)
    fixo = None
    for t in tempos:
        relogio.agora = T0 + t
        if parado_depois is not None and t > parado_depois:
            fixo = fixo if fixo is not None else rng.integers(0, 255, (180, 320, 3), np.uint8)
            img = fixo
        else:
            img = rng.integers(0, 255, (180, 320, 3), np.uint8)
        canal.on_frame(cfg.detect_sub, av.VideoFrame.from_ndarray(img, format="bgr24"), "h264")
    zonas = [t for t, e in eventos if e["type"] == "zona"]
    return modelo.vezes, zonas


def _quadros(ate: float, fps: int = 30) -> list[float]:
    return [round(k / fps, 3) for k in range(int(ate * fps) + 1)]


def _na_grade(t: float) -> bool:
    """O instante cai no ritmo regular de 5 detecções por segundo?"""
    return abs(t / 0.2 - round(t / 0.2)) < 0.1


def test_perto_da_borda_a_deteccao_acelera_e_o_alerta_sai_assim_que_os_pes_entram():
    # anda para a esquerda a 0,3 do quadro por segundo; os pés cruzam a linha (0,35) em t = 1,0
    onde = lambda t: 0.6 - 0.3 * t  # noqa: E731
    vezes, zonas = _roda(onde, _quadros(2.0))
    assert len(zonas) == 1
    # alerta com os pés dentro e além da folga da borda (0,015 = 50 ms neste passo) ...
    assert 1.05 <= zonas[0] <= 1.05 + 0.07, zonas
    # ... sem esperar a vez no ritmo de 5/s: sem o ritmo rápido sairia em 1,2 (a 1ª regular
    # depois da folga) e, com a regra antiga das 2 inferências dentro, em ~1,27
    # até o alerta, as adiantadas são A MAIS: a grade de 5/s continua inteira
    regulares = [round(0.2 * k, 1) for k in range(6)]
    assert all(any(abs(v - r) < 0.02 for v in vezes) for r in regulares), vezes
    a_mais = [v for v in vezes if 0.05 < v <= zonas[0] and not _na_grade(v)]
    assert 1 <= len(a_mais) <= RAJADA_MAX, (a_mais, vezes)
    # longe da zona (antes de os pés chegarem a 0,06 da borda, t < 0,8): só o ritmo regular
    assert all(v > 0.75 for v in a_mais), a_mais
    # depois do alerta vem a confirmação (2 quadros) e o ritmo segue dali, sem buraco
    depois = [v for v in vezes if v > zonas[0]]
    assert depois and depois[0] - zonas[0] <= 0.07, depois
    assert all(b - a <= 0.21 for a, b in zip(depois, depois[1:])), depois


def test_longe_de_zona_nenhuma_inferencia_a_mais():
    vezes, zonas = _roda(lambda t: 0.8, _quadros(2.0))  # parado longe da zona
    # (a 2ª inferência, em 0,033, é da partida: a cadência começa sem prazo marcado)
    assert not zonas and all(_na_grade(v) for v in vezes if v > 0.05), vezes


def test_quem_fica_parado_na_borda_nao_deixa_a_camera_no_ritmo_rapido():
    vezes, zonas = _roda(lambda t: 0.34, _quadros(4.0))  # pés em 0,39: a 0,04 da linha, fora
    assert not zonas
    a_mais = [v for v in vezes if v > 0.05 and not _na_grade(v)]
    assert 1 <= len(a_mais) <= RAJADA_MAX, a_mais  # as da rajada e mais nada
    assert max(a_mais) < 1.0, a_mais  # e só no começo: depois, ritmo normal


def test_confirmacao_nao_e_vetada_pelo_portao_quando_a_vez_regular_ja_vem_em_seguida():
    # Buraco no vídeo (1,0 → 5,0): a detecção fica "atrasada" e a vez regular seguinte cai no
    # quadro seguinte. A pessoa aparece já dentro da zona e a cena fica parada: a inferência
    # de confirmação tem de sair mesmo sem movimento.
    onde = lambda t: None if t < 5.0 else 0.1  # noqa: E731
    tempos = _quadros(1.0) + [round(5.0 + k / 30, 3) for k in range(30)]
    vezes, zonas = _roda(onde, tempos, parado_depois=5.0)
    assert zonas and zonas[0] <= 5.0 + 0.07, (zonas, [v for v in vezes if v >= 5.0])



def test_toque_alerta_antes_dos_pes():
    # mesma pessoa andando para a zona: com o toque (16/10) o alerta sai quando a borda do corpo
    # passa a folga da linha, antes de os pés entrarem (os pés ficam no meio da caixa: +0,05)
    onde = lambda t: 0.6 - 0.3 * t  # noqa: E731
    _, pes = _roda(onde, _quadros(2.0))
    _, toque = _roda(onde, _quadros(2.0), toque=True)
    assert len(pes) == len(toque) == 1
    assert toque[0] <= pes[0] - 0.1, (toque, pes)


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
