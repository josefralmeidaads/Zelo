"""Modo automático do modelo (auto.Auto): latência/CPU descem um degrau; RAM só a crítica, e
direto para o 26n (o híbrido não devolve memória em relação ao 26s).

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_auto.py
"""

from zelo_detector import auto


class _Relogio:
    t = 1000.0

    def __call__(self) -> float:
        return self.t


class _Cpu:
    valor = 30.0

    def amostra(self) -> float:
        return self.valor


def _auto(ram: float) -> tuple[auto.Auto, _Relogio, _Cpu]:
    rel = _Relogio()
    auto.time.monotonic = rel
    auto.ram_livre_mb = lambda: ram
    a = auto.Auto()
    a._cpu = cpu = _Cpu()
    a._desceu_em = -1e9
    return a, rel, cpu


def _anda(a: auto.Auto, rel: _Relogio, atual: str, segundos: float, lat: float = 20.0) -> list[str]:
    """Registra uma inferência e chama decide a cada tick; devolve as trocas na ordem."""
    trocas = []
    fim = rel.t + segundos
    while rel.t < fim:
        rel.t += auto._TICK_S
        a.registra("yolo26n", lat, False)
        novo = a.decide(atual, "yolo26n", "yolo26s")
        if novo:
            trocas.append(novo)
            atual = novo
    return trocas


def test_ram_apertada_mas_nao_critica_mantem_o_26s():
    a, rel, _ = _auto(ram=420.0)  # antes: abaixo de 450 descia ao híbrido
    assert _anda(a, rel, "s", 300) == []


def test_ram_critica_vai_direto_ao_26n():
    a, rel, _ = _auto(ram=250.0)
    assert _anda(a, rel, "s", 60) == ["n"]
    a, rel, _ = _auto(ram=250.0)
    assert _anda(a, rel, "hibrido", 60) == ["n"]


def test_cpu_alta_desce_um_degrau_como_antes():
    a, rel, cpu = _auto(ram=2000.0)
    cpu.valor = 90.0
    assert _anda(a, rel, "s", 60) == ["hibrido"]


def test_sobe_ao_26s_com_550_livres():
    a, rel, _ = _auto(ram=600.0)
    assert _anda(a, rel, "hibrido", 200) == ["s"]
    a, rel, _ = _auto(ram=500.0)
    assert _anda(a, rel, "hibrido", 400) == []


def test_partida_no_26s_so_com_ram_para_carregar():
    from zelo_detector import dianoite

    for ram, esperado in ((800.0, "s"), (460.0, "s"), (400.0, "hibrido")):
        auto.ram_livre_mb = lambda r=ram: r
        sd = dianoite.SobDemanda("yolo26s", "CPU")
        sd.define_modo("auto")
        assert sd.efetivo == esperado, (ram, sd.efetivo)
        sd.define_modo("auto")  # o painel repete o modo: não muda o que o Auto decidiu
        assert sd.efetivo == esperado
    sd.efetivo = "hibrido"
    sd.define_modo("auto")  # Auto já existe (desceu antes): não volta ao 26s sozinho
    assert sd.efetivo == "hibrido"


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
