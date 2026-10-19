"""Ritmo rápido da detecção com veículo andando (camera.Canal._ritmo_rapido), sem modelo nem vídeo.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_ritmo_rapido.py
"""

from types import SimpleNamespace

from zelo_detector.camera import Canal, _Cadencia, _vel_veiculo


def canal(hz_rapido=10, v=0.1, cheio=0.0, segura=1.0, inf_max=60.0):
    c = SimpleNamespace(
        cfg=SimpleNamespace(detect_fps=5),
        _inf_media=0.0,
        _rapido_hz=hz_rapido,
        _rapido_v=v,
        _rapido_v_cheio=cheio,
        _rapido_segura=segura,
        _rapido_inf_max=inf_max,
        _rapido_ate=0.0,
        _rapido_alvo=0.0,
        _rapido_alto_ate=0.0,
        _det_hz=5.0,
        _det_cad=_Cadencia(5),
    )
    return c


def carro(vx, vy=0.0, cls="CARRO"):
    return {"cls": cls, "x": 0.4, "y": 0.4, "w": 0.1, "h": 0.1, "vx": vx, "vy": vy}


def passo(c, lista, t, inf_ms=20.0):
    Canal._ritmo_rapido(c, lista, t, inf_ms)
    return c._det_hz


def test_velocidade_do_mais_rapido():
    assert _vel_veiculo([]) == 0.0
    assert _vel_veiculo([{"cls": "PESSOA", "vx": 3.0}]) == 0.0  # pessoa não acelera
    assert abs(_vel_veiculo([carro(0.3, 0.4), carro(0.1, cls="MOTO")]) - 0.5) < 1e-9


def test_cheio_como_antes():
    c = canal()
    assert passo(c, [carro(0.05)], 0.0) == 5  # abaixo de V: normal
    assert passo(c, [carro(0.12)], 0.1) == 10  # andando: cheio
    assert passo(c, [], 0.9) == 10  # segura 1 s
    assert passo(c, [], 1.2) == 5


def test_proporcional_pela_velocidade():
    c = canal(cheio=0.5)
    assert passo(c, [carro(0.1)], 0.0) == 5  # no limiar: ainda o normal
    c = canal(cheio=0.5)
    assert passo(c, [carro(0.3)], 0.0) == 8  # meio caminho: 5 + 5 × 0,5 = 7,5 → 8
    c = canal(cheio=0.5)
    assert passo(c, [carro(0.9)], 0.0) == 10  # acima do cheio: teto


def test_rapido_que_passou_nao_prende_o_ritmo_alto():
    c = canal(cheio=0.5, segura=0.5)
    assert passo(c, [carro(0.9)], 0.0) == 10
    assert passo(c, [carro(0.2)], 0.2) == 10  # o alto ainda vale
    assert passo(c, [carro(0.2)], 0.6) == 6  # passou o tempo: cede ao devagar (5 + 5 × 0,25)


def test_trava_pela_inferencia():
    c = canal(inf_max=60.0)
    for i in range(10):
        passo(c, [carro(0.9)], i * 0.1, inf_ms=120.0)
    assert c._det_hz == 5


if __name__ == "__main__":
    test_velocidade_do_mais_rapido()
    test_cheio_como_antes()
    test_proporcional_pela_velocidade()
    test_rapido_que_passou_nao_prende_o_ritmo_alto()
    test_trava_pela_inferencia()
    print("ok")
