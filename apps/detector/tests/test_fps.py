"""Teto de quadros por segundo do ao vivo: fixo ou automático (fps.Regente). Sem câmera.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_fps.py
"""

from zelo_detector import camera, fps


class _Cpu:
    valor = 30.0

    def amostra(self) -> float:
        return self.valor


def _regente(teto: int = 15, ram: float = 2000.0) -> tuple[fps.Regente, _Cpu]:
    fps.ram_livre_mb = lambda: ram
    r = fps.Regente(teto)
    r._cpu = cpu = _Cpu()
    return r, cpu


def test_escolha_fixa_fica_entre_11_e_15_e_o_env_e_o_limite_de_cima():
    r, _ = _regente()
    assert r.define(13) == 13 and r.modo == 13
    assert r.define(9) == 11 and r.define(40) == 15
    assert r.define("auto") == 15 and r.modo == "auto"
    assert r.define(None) == 15 and r.define(True) == 15  # lixo = automático
    r, _ = _regente(teto=12)  # ZELO_DISPLAY_FPS=12: o automático e o fixo não passam de 12
    assert r.define("auto") == 12 and r.define(15) == 12 and r.define(11) == 11
    # fixo não muda com aperto nenhum
    r, cpu = _regente()
    r.define(14)
    cpu.valor = 99.0
    r.rede(0.9)
    assert all(r.passo(t, True, 300.0) is None for t in range(0, 120, 5)) and r.atual == 14


def test_automatico_desce_no_aperto_e_volta_devagar():
    r, cpu = _regente()
    r.define("auto")
    assert all(r.passo(t, True, 20.0) is None for t in (0, 5, 10))  # folga e já no máximo
    r.rede(0.5)  # metade dos quadros não chega aos painéis (rede lenta)
    assert r.passo(100, True, 20.0) is None and r.passo(105, True, 20.0) is None
    assert r.passo(110, True, 20.0) == 13  # 10 s de aperto: desce 2
    assert r.passo(115, True, 20.0) is None and r.passo(120, True, 20.0) == 12
    assert all(r.passo(t, True, 20.0) is None for t in range(125, 200, 5)) and r.atual == 12  # piso do automático
    r.rede(0.0)  # a rede melhorou
    assert r.passo(200, True, 20.0) is None and r.passo(205, True, 20.0) is None
    assert r.passo(210, True, 20.0) == 13 and r.passo(215, True, 20.0) is None  # 1 a cada 10 s
    assert r.passo(220, True, 20.0) == 14
    r.define("auto"); r.atual = 13
    # zona morta: nem aperto nem folga = fica onde está
    cpu.valor = 78.0
    assert all(r.passo(t, True, 20.0) is None for t in range(265, 400, 5)) and r.atual == 13
    # cada sinal sozinho é aperto: CPU, RAM livre, latência da inferência
    for mexe in ("cpu", "ram", "lat"):
        r, cpu = _regente(ram=200.0 if mexe == "ram" else 2000.0)
        r.define("auto")
        cpu.valor = 95.0 if mexe == "cpu" else 30.0
        lat = 200.0 if mexe == "lat" else 20.0
        assert [r.passo(t, True, lat) for t in (0, 5, 10)] == [None, None, 13], mexe


def test_jpeg_mais_comprimido_so_no_piso_com_a_rede_ainda_perdendo():
    r, _ = _regente()
    r.define("auto")
    r.rede(0.6)
    passos = {t: r.passo(t, True, 20.0) for t in range(0, 45, 5)}
    assert passos[10] == 13 and passos[20] == 12  # primeiro baixa os quadros
    assert not r.economia or passos[20] == 12
    r2 = [r.passo(t, True, 20.0) for t in range(45, 70, 5)]
    assert r.economia and all(x is None for x in r2)  # no piso e ainda perdendo: comprime mais
    r.rede(0.15)  # melhorou um pouco (zona morta): fica como está, sem ir e voltar
    assert all(r.passo(t, True, 20.0) is None for t in range(70, 200, 5)) and r.economia and r.atual == 12
    r.rede(0.0)  # rede boa: os quadros sobem primeiro; a qualidade só volta 60 s depois, no teto
    for t in range(200, 245, 5):
        r.passo(t, True, 20.0)
    assert r.atual == 15 and r.economia
    for t in range(245, 320, 5):
        r.passo(t, True, 20.0)
    assert not r.economia
    # escolha fixa nunca mexe na qualidade
    r.define(13)
    r.rede(0.9)
    assert all(r.passo(t, True, 20.0) is None for t in range(400, 500, 5)) and not r.economia


def test_sem_ninguem_assistindo_nao_decide_nada_e_volta_ao_maximo():
    r, cpu = _regente()
    r.define("auto")
    r.rede(0.8)
    assert [r.passo(t, True, 20.0) for t in (0, 5, 10)] == [None, None, 13]
    assert r.passo(15, False, 20.0) == 15  # fecharam o painel: o próximo começa do máximo
    assert all(r.passo(t, False, 500.0) is None for t in range(20, 80, 5))  # sem painel: nada


def test_trocar_o_teto_com_o_video_correndo_mantem_a_folga():
    c = camera._Cadencia(15, 2.0)
    c.define_hz(11)
    assert abs(c.intervalo - 1 / 11) < 1e-9 and abs(c.folga - 2 / 11) < 1e-9
    passou = sum(c.pronto(1000 + i / 15) for i in range(15 * 60))
    assert 11 * 60 - 3 <= passou <= 11 * 60 + 3
    sem = camera._Cadencia(5)  # a da detecção, sem folga, continua sem folga
    sem.define_hz(4)
    assert sem.folga == 0


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
