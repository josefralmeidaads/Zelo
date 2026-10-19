"""Pessoa fraca que anda (estabiliza.Andando), sem modelo.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_estabiliza.py
"""

from zelo_detector.estabiliza import SEGUIDAS, Andando, Histerese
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




# ── Histerese com previsão (ZELO_HISTERESE_ANDA, 18/10) ────────────────────────────────────
# Relato do dono: nos canais 1 e 2, à noite, a caixa do veículo "fica pulando ou se perdendo".
# A histerese casava a detecção fraca com o lugar ANTIGO da caixa (IoU >= 0,5); quem anda meia
# caixa entre duas inferências já não casava e sumia.


def v(x: float, conf: float, y: float = 0.5, w: float = 0.2, h: float = 0.2) -> Detection:
    return Detection("CARRO", conf, x, y, w, h)


def _corre(preve: bool, passo: float, confs, dt: float = 0.2):
    h = Histerese(preve)
    saidas = []
    t = 100.0
    for k, c in enumerate(confs):
        t += dt
        saidas.append(len(h.filtra([v(0.1 + passo * k, c)], True, t)))
    return saidas


def test_parado_continua_dos_dois_jeitos():
    # objeto que não anda: o lugar antigo serve, com ou sem previsão
    assert _corre(False, 0.0, [0.9, 0.25, 0.25, 0.25]) == [1, 1, 1, 1]
    assert _corre(True, 0.0, [0.9, 0.25, 0.25, 0.25]) == [1, 1, 1, 1]


def test_veiculo_rapido_perdia_a_caixa_e_agora_continua():
    # anda 0,15 do quadro por inferência (caixa de 0,2): IoU com o lugar antigo fica < 0,5
    confs = [0.9, 0.9, 0.25, 0.25, 0.25]
    assert _corre(False, 0.15, confs) == [1, 1, 0, 0, 0]  # como era: some e não volta
    assert _corre(True, 0.15, confs) == [1, 1, 1, 1, 1]  # com previsão: acompanha


def test_previsao_nao_inventa_caixa_nova():
    # nada antes: uma fraca sozinha não entra, com previsão ou sem
    assert _corre(True, 0.0, [0.25, 0.25, 0.25]) == [0, 0, 0]


def test_salto_do_relogio_nao_empurra_a_caixa():
    # câmera reaberta/pausa do teto: dt > PREVE_MAX_S não vale como "andou"
    h = Histerese(True)
    assert len(h.filtra([v(0.1, 0.9)], True, 100.0)) == 1
    assert len(h.filtra([v(0.25, 0.9)], True, 100.2)) == 1  # ganha velocidade 0,75/s
    assert len(h.filtra([v(0.40, 0.25)], True, 160.0)) == 0  # 60 s depois: não prevê, não segura


def test_velocidade_absurda_nao_e_usada():
    h = Histerese(True)
    h.filtra([v(0.05, 0.9)], True, 100.0)
    h.filtra([v(0.95, 0.9)], True, 100.1)  # 9,0/s: acima de PREVE_V_MAX, velocidade zerada
    assert len(h.filtra([v(0.95, 0.25)], True, 100.3)) == 1  # continua pelo lugar, não pelo salto


def test_reinicia_limpa_a_velocidade():
    h = Histerese(True)
    h.filtra([v(0.1, 0.9)], True, 100.0)
    h.filtra([v(0.25, 0.9)], True, 100.2)
    h.reinicia()
    assert len(h.filtra([v(0.40, 0.25)], True, 100.4)) == 0


# ── Piso para continuar e tolerância a falhas (18/10, canal 2) ──────────────────────────────
# O caminhão encostado na câmera é visto como CARRO com confiança mediana 0,495, mas cai a
# 0,08–0,12 em 170 de 448 quadros e some de todo em 71. Medido com avalia_perdidos.py.


def test_piso_menor_segura_o_confirmado_na_queda_de_confianca():
    confs = [0.9, 0.12, 0.12, 0.9]
    assert _corre_fica(0.20, confs) == [1, 0, 0, 1]  # como é hoje: pisca
    assert _corre_fica(0.10, confs) == [1, 1, 1, 1]  # com piso menor: continua


def _corre_fica(fica: float, confs, falhas: int = 0):
    h = Histerese(False, fica, falhas)
    return [len(h.filtra([v(0.3, c)], True, 100.0 + 0.2 * k)) for k, c in enumerate(confs)]


def test_piso_menor_nao_deixa_entrar_quem_nunca_foi_forte():
    assert _corre_fica(0.10, [0.12, 0.12, 0.12]) == [0, 0, 0]


def test_falhas_seguram_o_veiculo_que_some_de_todo():
    h = Histerese(False, 0.20, 2)
    assert len(h.filtra([v(0.3, 0.9)], True, 100.0)) == 1
    assert len(h.filtra([], True, 100.2)) == 1  # 1ª falha: continua
    assert len(h.filtra([], True, 100.4)) == 1  # 2ª falha: continua
    assert len(h.filtra([], True, 100.6)) == 0  # 3ª: acabou


def test_falhas_nao_valem_para_pessoa_nem_cachorro():
    # pessoa e cachorro disparam zona: caixa fantasma ali viraria alerta falso
    for cls in ("PESSOA", "CACHORRO"):
        h = Histerese(False, 0.20, 3)
        d = Detection(cls, 0.9, 0.3, 0.5, 0.1, 0.2)
        assert len(h.filtra([d], True, 100.0)) == 1
        assert len(h.filtra([], True, 100.2)) == 0


def test_falhas_zeram_quando_o_veiculo_volta_a_ser_visto():
    h = Histerese(False, 0.20, 1)
    h.filtra([v(0.3, 0.9)], True, 100.0)
    assert len(h.filtra([], True, 100.2)) == 1  # usou a falha
    assert len(h.filtra([v(0.3, 0.9)], True, 100.4)) == 1  # voltou: zera
    assert len(h.filtra([], True, 100.6)) == 1  # a falha está disponível de novo


def test_padrao_continua_sendo_o_de_hoje():
    h = Histerese()
    assert len(h.filtra([v(0.3, 0.9)], True, 100.0)) == 1
    assert len(h.filtra([v(0.3, 0.12)], True, 100.2)) == 0  # abaixo de 0,20: sai
    assert len(h.filtra([], True, 100.4)) == 0  # sem tolerância a falha


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
