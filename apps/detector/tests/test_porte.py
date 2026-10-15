"""Porte do veículo (porte.Porte): rótulo de caminhão só para quem é bem mais alto que os
carros que a câmera vê no mesmo ponto.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_porte.py
"""

from zelo_detector.model import Detection
from zelo_detector.porte import LIMIAR, Porte


def _carro(y_pes: float, h: float, conf: float = 0.8, x: float = 0.4) -> Detection:
    return Detection("CARRO", conf, x, y_pes - h, 0.15, h)


def _truck(y_pes: float, h: float, sub: str = "CAMINHAO") -> Detection:
    return Detection("CARRO", 0.7, 0.3, y_pes - h, 0.2, h, sub)


def _aprendida(alturas: dict[float, float]) -> Porte:
    p = Porte()
    for t in range(10):
        p.aprende([_carro(y, h) for y, h in alturas.items()], float(t))
    return p


def test_sem_carros_para_comparar_nao_rotula():
    p = Porte()
    d = p.ajusta([_truck(0.65, 0.3)], 0.0)
    assert d[0].sub == "" and d[0].cls == "CARRO"  # continua veículo, só perde o rótulo


def test_caminhonete_perde_o_rotulo_e_caminhao_mantem():
    p = _aprendida({0.65: 0.10, 0.85: 0.20})
    assert p.ajusta([_truck(0.65, 0.115)], 20.0)[0].sub == ""  # caminhonete: 1,15× um carro
    assert p.ajusta([_truck(0.65, 0.10 * LIMIAR + 0.01)], 20.0)[0].sub == "CAMINHAO"
    assert p.ajusta([_truck(0.85, 0.23, "CARRETA")], 20.0)[0].sub == ""  # embaixo o carro é maior
    assert p.ajusta([_truck(0.85, 0.40, "CARRETA")], 20.0)[0].sub == "CARRETA"


def test_longe_demais_ou_sem_confianca_nao_rotula():
    p = _aprendida({0.25: 0.02, 0.65: 0.10})
    onibus_ao_longe = Detection("CARRO", 0.8, 0.3, 0.20, 0.1, 0.05, "CAMINHAO")  # 2,5× um carro, mas minúsculo
    assert p.ajusta([onibus_ao_longe], 20.0)[0].sub == ""
    fraco = Detection("CARRO", 0.45, 0.3, 0.45, 0.2, 0.20, "CAMINHAO")
    assert p.ajusta([fraco], 20.0)[0].sub == ""


def test_faixa_sem_amostra_usa_as_duas_vizinhas():
    p = _aprendida({0.55: 0.08, 0.75: 0.16})
    assert abs(p.carro(6) - 0.12) < 1e-9 and p.carro(2) is None
    assert p.ajusta([_truck(0.65, 0.20)], 20.0)[0].sub == "CAMINHAO"


def test_so_aprende_com_carro_inteiro_e_seguro_e_um_por_segundo():
    p = Porte()
    for t in range(20):
        p.aprende([_carro(0.65, 0.1, conf=0.4), _carro(0.999, 0.3), _truck(0.65, 0.3)], float(t))
    assert p.carro(6) is None and p.carro(9) is None  # fraco, cortado pela borda e "truck": nada
    for k in range(50):
        p.aprende([_carro(0.65, 0.1)], 100.0 + k * 0.2)  # parado, visto 5 vezes por segundo
    assert len(p._alturas[6]) == 10  # uma amostra por segundo


def test_carro_miudo_demais_para_o_lugar_sai_so_com_confianca_baixa():
    p = _aprendida({0.65: 0.10, 0.85: 0.20})
    p.miudo = True
    obj = Detection("CARRO", 0.45, 0.2, 0.85 - 0.025, 0.04, 0.025)  # 0,025 onde carro tem 0,20
    firme = Detection("CARRO", 0.75, 0.2, 0.85 - 0.04, 0.04, 0.04)
    moto = Detection("MOTO", 0.45, 0.2, 0.85 - 0.04, 0.04, 0.04)
    longe = Detection("CARRO", 0.45, 0.2, 0.05, 0.04, 0.04)  # faixa sem régua: não sabe
    lanterna = Detection("CARRO", 0.36, 0.2, 0.85 - 0.05, 0.04, 0.05)  # 0,25 de um carro: fica
    assert p.ajusta([obj, firme, moto, longe, lanterna], 20.0) == [firme, moto, longe, lanterna]
    p.miudo = False
    assert len(p.ajusta([obj], 21.0)) == 1  # desligado: como antes


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
