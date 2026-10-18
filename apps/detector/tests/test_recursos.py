"""Modo de recursos (recursos.py): manual, híbrido e automático, sem máquina de verdade.

CPU, RAM e relógio são trocados por valores de mentira, para a decisão ser conferida sozinha.
Rodar (dentro de apps/detector): .venv/Scripts/python.exe -I tests/test_recursos.py
"""

from zelo_detector import recursos as R
from zelo_detector.recursos import ESCADA, Recursos


class _Relogio:
    def __init__(self) -> None:
        self.t = 1000.0

    def monotonic(self) -> float:
        return self.t


def monta(modo: str, preset: str = "veryfast", cpu: float = 50.0, ram: float = 900.0):
    """Recursos com CPU, RAM e relógio de mentira. Devolve (r, relógio, por_cpu)."""
    rel = _Relogio()
    R.time = rel  # type: ignore[assignment]
    R.ram_livre_mb = lambda: ram  # type: ignore[assignment]
    r = Recursos(modo, preset)
    estado = {"cpu": cpu}
    r._cpu = type("C", (), {"amostra": lambda self: estado["cpu"]})()  # type: ignore[assignment]
    return r, rel, estado


def corre(r, rel, segundos: float, passo: float = 5.0) -> list[str]:
    """Anda o relógio e devolve as trocas que aconteceram."""
    trocas = []
    for _ in range(int(segundos / passo)):
        rel.t += passo
        novo = r.decide(True)
        if novo:
            trocas.append(novo)
    return trocas


def test_manual_nunca_troca():
    r, rel, e = monta("manual", cpu=99.0)
    r.rede(0.9)
    assert corre(r, rel, 600) == []
    assert r.preset == "veryfast"


def test_sem_recodificar_nao_roda():
    r, rel, e = monta("automatico", cpu=99.0)
    rel.t += 60
    assert r.decide(False) is None


def test_cpu_apertada_vai_para_preset_mais_rapido():
    r, rel, e = monta("hibrido", cpu=95.0)
    r.rede(0.0)
    trocas = corre(r, rel, 300)
    assert trocas[:2] == ["superfast", "ultrafast"]
    assert r.preset == "ultrafast"


def test_nao_desce_com_a_rede_apertada_tambem():
    # as duas apertadas: trocar o preset não ajuda (mais bytes numa rede que já perde)
    r, rel, e = monta("hibrido", cpu=95.0)
    r.rede(0.6)
    assert corre(r, rel, 600) == []


def test_rede_apertada_com_cpu_folgada_economiza_bytes():
    r, rel, e = monta("automatico", preset="ultrafast", cpu=40.0)
    r.rede(0.5)
    trocas = corre(r, rel, 300)
    assert trocas[:2] == ["superfast", "veryfast"]


def test_hibrido_nunca_fica_mais_lento_que_a_escolha_do_dono():
    # o dono pôs superfast: a rede apertada não pode levar ao veryfast (mais CPU que ele quis)
    r, rel, e = monta("hibrido", preset="superfast", cpu=40.0)
    r.rede(0.5)
    assert corre(r, rel, 600) == []
    assert r.preset == "superfast"


def test_hibrido_volta_ao_preset_do_dono_quando_sobra_folga():
    r, rel, e = monta("hibrido", cpu=95.0)
    r.rede(0.0)
    corre(r, rel, 300)
    assert r.preset == "ultrafast"
    e["cpu"] = 30.0
    corre(r, rel, 600)
    assert r.preset == "veryfast"  # o que o dono escolheu


def test_automatico_volta_ao_topo_da_escada():
    r, rel, e = monta("automatico", preset="ultrafast", cpu=30.0)
    r.rede(0.0)
    corre(r, rel, 600)
    assert r.preset == "veryfast"


def test_nao_troca_duas_vezes_coladas():
    r, rel, e = monta("hibrido", cpu=95.0)
    r.rede(0.0)
    rel.t += 20
    r.decide(True)  # ainda não: aperto por 15 s
    trocas = corre(r, rel, 20)  # troca uma vez
    assert trocas == ["superfast"]
    assert corre(r, rel, 20) == []  # dentro dos 30 s entre trocas, não troca de novo
    assert corre(r, rel, 15) == ["ultrafast"]  # passados os 30 s, desce o degrau seguinte


def test_ram_critica_nao_reabre_codificador():
    r, rel, e = monta("hibrido", cpu=95.0, ram=100.0)
    r.rede(0.0)
    assert corre(r, rel, 600) == []


def test_escolha_do_dono_recomeca_do_ponto():
    r, rel, e = monta("hibrido", cpu=95.0)
    r.rede(0.0)
    corre(r, rel, 300)
    assert r.preset == "ultrafast"
    r.define(preset="superfast")
    assert r.preset == "superfast" and r.escolha == "superfast"


def test_valores_invalidos_caem_no_padrao():
    r, _, _ = monta("manual")
    r.define(modo="lixo", preset="turbo")
    assert r.modo == "hibrido" and r.preset == ESCADA[0]


def test_estado_para_o_painel():
    r, _, _ = monta("automatico", preset="superfast")
    assert r.estado()["modo"] == "automatico"
    assert r.estado()["escolha"] == "superfast"


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
