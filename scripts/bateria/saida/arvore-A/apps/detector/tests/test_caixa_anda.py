"""Velocidade das caixas (ZELO_CAIXA_ANDA, 16/10): o painel anda a caixa da última inferência até o
quadro exibido. Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_caixa_anda.py
"""

from zelo_detector.camera import _com_velocidade


def caixa(cls, x, y, w=0.1, h=0.1):
    return {"cls": cls, "conf": 0.9, "x": x, "y": y, "w": w, "h": h}


def test_carro_rapido_ganha_velocidade():
    antes = [caixa("CARRO", 0.50, 0.40)]
    agora = [caixa("CARRO", 0.40, 0.40)]  # andou 0,1 do quadro em 0,2 s, sem sobrepor muito
    (d,) = _com_velocidade(agora, antes, 0.2)
    assert abs(d["vx"] - (-0.5)) < 1e-6 and d["vy"] == 0


def test_parado_e_tremor_sem_velocidade():
    antes = [caixa("PESSOA", 0.30, 0.30)]
    (d,) = _com_velocidade([caixa("PESSOA", 0.302, 0.30)], antes, 0.2)  # 0,01/s: tremor
    assert "vx" not in d


def test_outra_classe_longe_ou_buraco_nao_casam():
    antes = [caixa("PESSOA", 0.40, 0.40), caixa("CARRO", 0.0, 0.0)]
    (d,) = _com_velocidade([caixa("CARRO", 0.60, 0.60)], antes, 0.2)  # o carro de antes está longe
    assert "vx" not in d
    (d,) = _com_velocidade([caixa("PESSOA", 0.45, 0.40)], antes, 2.0)  # buraco de 2 s: não estima
    assert "vx" not in d


def test_velocidade_impossivel_e_casamento_errado():
    antes = [caixa("CARRO", 0.10, 0.40)]
    (d,) = _com_velocidade([caixa("CARRO", 0.30, 0.40)], antes, 0.066)  # 3 quadros/s: outro carro
    assert "vx" not in d


def test_velocidade_suavizada():
    antes = [{**caixa("CARRO", 0.50, 0.40), "vx": -0.3, "vy": 0.0}]
    agora = [caixa("CARRO", 0.40, 0.40)]  # agora: -0,5/s; antes: -0,3/s
    (d,) = _com_velocidade(agora, antes, 0.2, suave=0.5)
    assert abs(d["vx"] - (-0.4)) < 1e-6
    (d,) = _com_velocidade(agora, antes, 0.2)  # sem suavizar: como em 16/10
    assert abs(d["vx"] - (-0.5)) < 1e-6
    (d,) = _com_velocidade(agora, [caixa("CARRO", 0.50, 0.40)], 0.2, suave=0.5)  # sem velocidade antes
    assert abs(d["vx"] - (-0.5)) < 1e-6


if __name__ == "__main__":
    test_carro_rapido_ganha_velocidade()
    test_parado_e_tremor_sem_velocidade()
    test_outra_classe_longe_ou_buraco_nao_casam()
    test_velocidade_impossivel_e_casamento_errado()
    test_velocidade_suavizada()
    print("ok")
