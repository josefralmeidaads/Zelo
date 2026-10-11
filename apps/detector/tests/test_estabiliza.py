"""Pessoa fraca que anda (estabiliza.Andando), sem modelo.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_estabiliza.py
"""

from zelo_detector.estabiliza import SEGUIDAS, Andando
from zelo_detector.model import Detection


def p(x: float, y: float = 0.1, conf: float = 0.2, cls: str = "PESSOA") -> Detection:
    return Detection(cls, conf, x, y, 0.04, 0.12)


def roda(seq, na_tela=(), falhas=0):
    a = Andando(falhas)
    return [a.filtra(fracas, list(na_tela)) for fracas in seq]


def test_fraca_que_anda_entra():
    saidas = roda([[p(0.40 + 0.01 * k)] for k in range(6)])
    assert [len(s) for s in saidas] == [0, 0, 1, 1, 1, 1]


def test_fraca_parada_nunca_entra():
    assert all(not s for s in roda([[p(0.40)] for _ in range(50)]))


def test_tremida_nao_conta_como_andar():
    saidas = roda([[p(0.40 + (0.004 if k % 2 else 0))] for k in range(50)])
    assert all(not s for s in saidas)


def test_some_e_volta_comeca_de_novo():
    seq = [[p(0.40)], [p(0.41)], [], [p(0.425)], [p(0.435)]]
    assert all(not s for s in roda(seq))


def test_com_tolerancia_some_uma_inferencia_e_continua():
    # falhas=1 (desligado por padrão: medido sem ganho nas gravações)
    seq = [[p(0.40)], [p(0.41)], [], [p(0.425)], [p(0.435)]]
    assert [len(s) for s in roda(seq, falhas=1)] == [0, 0, 0, 1, 1]
    duas = [[p(0.40)], [p(0.41)], [], [], [p(0.425)], [p(0.435)]]
    assert all(not s for s in roda(duas, falhas=1))


def test_parada_que_pisca_nunca_entra():
    # textura fraca que aparece inferência sim, inferência não, sempre no mesmo lugar
    for falhas in (0, 1):
        seq = [[p(0.40)] if k % 2 else [] for k in range(60)]
        assert all(not s for s in roda(seq, falhas=falhas))


def test_aceita_continua_mesmo_parando():
    seq = [[p(0.40 + 0.01 * k)] for k in range(SEGUIDAS)] + [[p(0.42)]] * 10
    assert all(len(s) == 1 for s in roda(seq)[SEGUIDAS - 1 :])


def test_so_pessoa():
    assert all(not s for s in roda([[p(0.40 + 0.01 * k, cls="CARRO")] for k in range(6)]))


def test_dentro_de_caixa_na_tela_nao_duplica():
    carro = Detection("CARRO", 0.8, 0.35, 0.0, 0.3, 0.3)
    assert all(not s for s in roda([[p(0.40 + 0.01 * k)] for k in range(6)], [carro]))


def test_duas_fracas_independentes():
    seq = [[p(0.20 + 0.01 * k), p(0.70)] for k in range(6)]
    assert [len(s) for s in roda(seq)][-1] == 1


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
