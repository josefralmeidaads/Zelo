"""Máquina de estados dos avisos (sem modelo, tempo simulado).

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_avisos.py
"""

import numpy as np

from zelo_detector.avisos import Presenca

IMG = np.full((720, 1280, 3), 128, np.uint8)
IMG[200:600, 500:700] = 30
P = {"cls": "PESSOA", "x": 0.4, "y": 0.3, "w": 0.15, "h": 0.5, "conf": 0.8}
PARADO = {"cls": "CARRO", "x": 0.05, "y": 0.6, "w": 0.3, "h": 0.3, "conf": 0.8}
NOVO = {"cls": "CARRO", "x": 0.6, "y": 0.5, "w": 0.3, "h": 0.3, "conf": 0.8}


def roda(seq, grupo="pessoas", t0=1000.0):
    """seq: [(caixas, segundos)], 5 inferências por segundo. caixas pode ser função do
    índice do quadro dentro do trecho (para veículo andando)."""
    p, t, evs = Presenca(1, grupo, t0), t0, []
    for caixas, dur in seq:
        for k in range(round(dur / 0.2)):
            t += 0.2
            e = p.atualiza(caixas(k) if callable(caixas) else caixas, t, IMG)
            if e:
                evs.append(e)
    return evs


def andando(base, extra=(), passo=0.02):
    """Veículo que anda `passo` do quadro por inferência (e para depois de 15 passos)."""
    return lambda k: [base | {"x": base["x"] - passo * min(k, 15)}, *extra]


def test_visita_simples():
    evs = roda([([P], 20), ([], 60)])
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[0]["jpeg"] and evs[0]["contagem"] == {"PESSOA": 1} and evs[0]["grupo"] == "pessoas"
    assert evs[1]["duracaoS"] == 20 and evs[1]["visita"] == evs[0]["visita"]
    assert evs[0]["visita"].startswith("1-p-")


def test_sai_e_volta_e_mesma_visita():
    evs = roda([([P], 10), ([], 20), ([P], 10), ([], 60)])
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[1]["duracaoS"] == 40


def test_quadro_falso_nao_avisa():
    assert roda([([P], 0.2), ([], 30)]) == []


def test_teto_de_avisos():
    seq = []
    for _ in range(8):
        seq += [([P], 5), ([], 50)]
    assert [e["fase"] for e in roda(seq)].count("entrou") == 6


def test_pessoa_nao_dispara_aviso_de_veiculo():
    assert roda([([P], 20), ([], 60)], "veiculos") == []


def test_veiculo_estacionado_desde_o_inicio_nao_avisa():
    assert roda([([PARADO], 300)], "veiculos") == []


def test_carro_chegando_avisa_mesmo_com_outro_estacionado():
    evs = roda([([PARADO], 30), (andando(NOVO, [PARADO]), 20), ([PARADO], 60)], "veiculos")
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[0]["contagem"] == {"CARRO": 1} and evs[0]["visita"].startswith("1-v-")


def test_carro_parado_que_nao_andou_nao_avisa_mesmo_aparecendo_depois():
    # o parado só é visto depois (estava tapado): não andou, não é chegada
    assert roda([([], 30), ([PARADO], 120)], "veiculos") == []


def test_estacionado_tapado_e_reaparecendo_nao_avisa():
    tapado = [([PARADO], 30), ([], 12), ([PARADO], 60)]
    assert roda(tapado, "veiculos") == []


def test_estacionado_tapado_por_quem_passa_nao_avisa():
    # pessoa/carro passa na frente: a caixa do parado encolhe pela metade (centro muda) e volta
    tapado = PARADO | {"w": PARADO["w"] / 2}
    assert roda([([PARADO], 30), ([tapado], 3), ([PARADO], 60)], "veiculos") == []


def test_carro_que_estaciona_para_de_contar():
    # chega andando (avisa), fica 5 min parado (deixa de contar), uma moto chega (avisa)
    moto = NOVO | {"cls": "MOTO", "y": 0.1, "w": 0.1}
    seq = [
        ([], 15),
        (andando(NOVO), 300),
        (
            lambda k: [NOVO | {"x": NOVO["x"] - 0.3}, moto | {"x": moto["x"] - 0.02 * min(k, 15)}],
            10,
        ),
        ([NOVO | {"x": NOVO["x"] - 0.3}], 60),
    ]
    evs = roda(seq, "veiculos")
    assert [e["fase"] for e in evs] == ["entrou", "saiu", "entrou", "saiu"]
    assert evs[2]["contagem"] == {"MOTO": 1}


def test_carro_passando_na_frente_do_estacionado_avisa():
    na_frente = PARADO | {"x": 0.4}
    evs = roda([([PARADO], 30), (andando(na_frente, [PARADO]), 10), ([PARADO], 60)], "veiculos")
    assert [e["fase"] for e in evs] == ["entrou", "saiu"]
    assert evs[0]["contagem"] == {"CARRO": 1}


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
