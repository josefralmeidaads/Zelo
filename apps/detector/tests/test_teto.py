"""Teto de câmeras detectando (teto.Teto): 4, 6 ou automático, que pausa as extras quando a
máquina fica sem folga e as devolve depois.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_teto.py
"""

from zelo_detector import teto


class _Cpu:
    valor = 30.0

    def amostra(self) -> float:
        return self.valor


def _teto(ram: float = 2000.0) -> tuple[teto.Teto, _Cpu]:
    teto.ram_livre_mb = lambda: ram
    t = teto.Teto()
    t._cpu = cpu = _Cpu()
    return t, cpu


def _anda(t: teto.Teto, de: int, ate: int, lat: float = 20.0, escolhidas: int = 6) -> list[tuple[int, int]]:
    """De 5 em 5 s; devolve (segundo, ativas) a cada mudança."""
    return [(s, t.ativas) for s in range(de, ate, 5) if t.passo(s, lat, escolhidas)]


def test_fixo_4_ou_6_e_lixo_vira_automatico():
    t, _ = _teto()
    t.define(4)
    assert t.modo == 4 and t.ativas == 4
    t.define(6)
    assert t.ativas == 6
    t.define(5)
    assert t.modo == 5 and t.ativas == 5
    t.define("qualquer")
    assert t.modo == "auto" and t.ativas == 6


def test_automatico_pausa_as_extras_sem_folga_e_devolve_com_folga():
    t, cpu = _teto()
    assert _anda(t, 0, 20) == []  # folga: as 6 detectam
    cpu.valor = 95.0
    assert _anda(t, 20, 65) == [(50, 4)]  # 30 s sem folga: pausa as 2 últimas
    cpu.valor = 40.0
    assert _anda(t, 65, 200) == [(125, 6)]  # volta depois de 1 min de folga contínua
    cpu.valor = 95.0
    assert _anda(t, 200, 245) == [(230, 4)]
    cpu.valor = 40.0
    assert _anda(t, 245, 400) == [(365, 6)]  # 2ª pausa: espera 2 min (não fica liga-desliga)


def test_inferencia_lenta_ou_ram_no_fim_tambem_pausam():
    t, _ = _teto()
    assert _anda(t, 0, 40, lat=150.0) == [(30, 4)]
    t, _ = _teto(ram=200.0)
    assert _anda(t, 0, 40) == [(30, 4)]
    t, _ = _teto(ram=300.0)
    assert _anda(t, 0, 60) == []  # 300 MB: o Auto do modelo cuida antes


def test_fixo_e_ate_4_escolhidas_nunca_pausam():
    t, cpu = _teto()
    cpu.valor = 99.0
    t.define(6)
    assert _anda(t, 0, 60) == [] and t.ativas == 6  # 6 fixo: o usuário manda
    t.define("auto")
    assert _anda(t, 0, 60, escolhidas=4) == [] and t.ativas == 6  # nada a pausar


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
