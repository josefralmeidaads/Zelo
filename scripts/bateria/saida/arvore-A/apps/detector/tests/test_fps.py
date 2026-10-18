"""Vídeo normal do ao vivo: quadros por segundo e resolução, fixos ou automáticos (fps.Regente).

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


def _anda(r: fps.Regente, de: int, ate: int, lat: float = 20.0) -> list[tuple[int, bool, bool]]:
    """Passa de 5 em 5 s e devolve cada estado novo (quadros, resolução menor, mais comprimido)."""
    vistos = []
    for t in range(de, ate, 5):
        if r.passo(t, True, lat):
            vistos.append(r.estado())
    return vistos


def test_escolhas_fixas_ficam_nos_limites_e_o_env_e_o_limite_de_cima():
    r, cpu = _regente()
    r.define(13)
    assert r.atual == 13 and r.modo == 13
    r.define(9)
    assert r.atual == 11
    r.define(40)
    assert r.atual == 15
    r.define("auto")
    assert r.atual == 15 and r.modo == "auto"
    r.define(True)  # lixo = automático
    assert r.modo == "auto"
    r, _ = _regente(teto=12)  # ZELO_DISPLAY_FPS=12: nada passa de 12
    assert r.atual == 12
    r.define(15)
    assert r.atual == 12
    # resolução: três escolhas; o que não for conhecido = automática; uma não mexe na outra
    r, _ = _regente()
    r.define(res="menor")
    assert r.menor and r.modo == "auto"
    r.define(res="inteira")
    assert not r.menor
    r.define(modo=14)
    assert r.res == "inteira" and r.atual == 14
    r.define(res="qualquer")
    assert r.res == "auto" and r.atual == 14


def test_automatico_desce_a_escada_na_ordem_e_sobe_de_volta():
    r, cpu = _regente()
    assert _anda(r, 0, 30) == []  # folga e no topo: nada muda
    r.rede(0.6)  # a maioria dos quadros não chega a nenhum painel
    # um degrau a cada 10 s: resolução, 13 quadros, 12 quadros, JPEG mais comprimido
    assert _anda(r, 100, 160) == [(15, True, False), (13, True, False), (12, True, False), (12, True, True)]
    assert _anda(r, 160, 260) == []  # no fim da escada não há mais para onde descer
    r.rede(0.15)  # zona morta (nem aperto nem folga): fica onde está, sem ir e voltar
    assert _anda(r, 260, 400) == []
    r.rede(0.0)  # a rede voltou: sobe pelos mesmos degraus, ao contrário
    assert _anda(r, 400, 460) == [(12, True, False), (13, True, False), (15, True, False), (15, False, False)]
    # CPU sozinha também é aperto; RAM pouca e inferência lenta não (15/10: menos quadros não
    # devolvem memória nem aliviam a GPU, e a escada descia à toa com o app do Claude aberto)
    for mexe in ("cpu", "ram", "lat"):
        r, cpu = _regente(ram=200.0 if mexe == "ram" else 2000.0)
        cpu.valor = 95.0 if mexe == "cpu" else 30.0
        espera = [(15, True, False)] if mexe == "cpu" else []
        assert _anda(r, 0, 15, 200.0 if mexe == "lat" else 20.0) == espera, mexe


def test_o_que_e_fixo_nao_entra_na_escada():
    r, _ = _regente()
    r.define(modo=14, res="inteira")  # tudo fixo: aperto nenhum mexe em nada
    r.rede(0.9)
    assert _anda(r, 0, 200) == [] and r.estado() == (14, False, False)
    r.define(modo=14, res="auto")  # só a resolução é automática: resolução, depois compressão
    assert _anda(r, 300, 400) == [(14, True, False), (14, True, True)]
    r.define(modo="auto", res="inteira")  # só os quadros: 13, 12, depois compressão
    assert _anda(r, 500, 600) == [(13, False, False), (12, False, False), (12, False, True)]
    r.define(modo="auto", res="menor")  # resolução menor escolhida à mão vale desde o começo
    assert r.estado() == (15, True, False)
    r, _ = _regente(teto=13)  # teto do .env em 13: um degrau de quadros só
    r.rede(0.9)
    assert _anda(r, 0, 100) == [(13, True, False), (12, True, False), (12, True, True)]


def test_sem_ninguem_assistindo_nao_decide_nada_e_volta_ao_topo():
    r, _ = _regente()
    r.rede(0.3)
    assert _anda(r, 0, 25) == [(15, True, False), (13, True, False)]
    assert r.passo(30, False, 20.0) and r.estado() == (15, False, False)  # fecharam: volta ao topo
    assert not any(r.passo(t, False, 500.0) for t in range(35, 100, 5))  # sem painel: nada


def test_trocar_o_teto_com_o_video_correndo_mantem_a_folga():
    c = camera._Cadencia(15, 2.0)
    c.define_hz(11)
    assert abs(c.intervalo - 1 / 11) < 1e-9 and abs(c.folga - 2 / 11) < 1e-9
    passou = sum(c.pronto(1000 + i / 15) for i in range(15 * 60))
    assert 11 * 60 - 3 <= passou <= 11 * 60 + 3
    sem = camera._Cadencia(5)  # a da detecção, sem folga, continua sem folga
    sem.define_hz(4)
    assert sem.folga == 0


def test_muitas_cameras_ao_vivo_ja_comecam_na_resolucao_menor():
    r, _ = _regente()
    r.passo(0, 5, 20.0)
    assert r.estado() == (15, False, False)  # 5 câmeras (hoje): resolução inteira, como era
    assert r.passo(5, 9, 20.0) and r.estado() == (15, True, False)  # 9 ao vivo: menor, sem esperar
    r.passo(10, 5, 20.0)
    assert r.menor  # entre 5 e 6 não fica trocando
    assert r.passo(15, 1, 20.0) and not r.menor  # uma em tela cheia: inteira de novo
    r.define(res="inteira")  # escolha fixa do painel manda
    r.passo(20, 9, 20.0)
    assert not r.menor
    r.define(res="auto")
    r.passo(25, 9, 20.0)
    assert r.menor
    assert r.passo(30, 0, 20.0) and not r.menor  # ninguém assistindo: volta ao topo


def test_aperto_forte_desce_um_degrau_por_conta():
    r, _ = _regente()
    r.rede(0.3)  # aperto comum: um degrau a cada 10 s
    assert _anda(r, 0, 45) == [(15, True, False), (13, True, False), (12, True, False), (12, True, True)]
    r, _ = _regente()
    r.rede(0.8)  # mais da metade perdida: um degrau a cada conta de 5 s
    assert _anda(r, 0, 25) == [(15, True, False), (13, True, False), (12, True, False), (12, True, True)]


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
