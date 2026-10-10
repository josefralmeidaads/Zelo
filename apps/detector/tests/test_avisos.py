"""Máquina de estados dos avisos (sem modelo, tempo simulado).

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_avisos.py
"""

import numpy as np

from zelo_detector.avisos import Presenca

IMG = np.full((720, 1280, 3), 128, np.uint8)
IMG[200:600, 500:700] = 30
P = {"cls": "PESSOA", "x": 0.4, "y": 0.3, "w": 0.15, "h": 0.5, "conf": 0.8}


def roda(seq, t0=1000.0):
    p, t, evs = Presenca(1), t0, []
    for tem, dur in seq:
        for _ in range(round(dur / 0.2)):
            t += 0.2
            e = p.atualiza([P] if tem else [], t, IMG)
            if e:
                evs.append(e)
    return evs


def test_visita_simples():
    evs = roda([(True, 20), (False, 60)])
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[0]["jpeg"] and evs[0]["pessoas"] == 1
    assert evs[1]["duracaoS"] == 20 and evs[1]["visita"] == evs[0]["visita"]


def test_sai_e_volta_e_mesma_visita():
    evs = roda([(True, 10), (False, 20), (True, 10), (False, 60)])
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[1]["duracaoS"] == 40


def test_quadro_falso_nao_avisa():
    assert roda([(True, 0.2), (False, 30)]) == []


def test_teto_de_avisos():
    seq = []
    for _ in range(8):
        seq += [(True, 5), (False, 50)]
    assert [e["fase"] for e in roda(seq)].count("entrou") == 6


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
