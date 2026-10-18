"""Avisos por objeto e zonas (sem modelo, tempo simulado, 5 inferências por segundo).

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_avisos.py
"""

import numpy as np

from zelo_detector.avisos import MAX_AVISOS, AvisosCamera, dentro, toca

IMG = np.full((720, 1280, 3), 128, np.uint8)
IMG[200:600, 500:700] = 30
P = {"cls": "PESSOA", "x": 0.4, "y": 0.3, "w": 0.1, "h": 0.4, "conf": 0.8}
P2 = P | {"x": 0.7}
PARADO = {"cls": "CARRO", "x": 0.05, "y": 0.6, "w": 0.3, "h": 0.3, "conf": 0.8}
NOVO = {"cls": "CARRO", "x": 0.6, "y": 0.5, "w": 0.3, "h": 0.3, "conf": 0.8}
# Zona no chão à esquerda: pés de P (0,45; 0,70) ficam fora; de P_ZONA, dentro.
ZONA = [(0.0, 0.6), (0.35, 0.6), (0.35, 1.0), (0.0, 1.0)]
P_ZONA = P | {"x": 0.1}


def roda(seq, grupos=("pessoas",), zonas=None, t0=1000.0, ligado_ha=2.0, intervalo=None, dicas=False, toque=True):
    """seq: [(caixas ou função do quadro, segundos)]. Devolve os eventos.
    ligado_ha: há quanto tempo a câmera está ligada (0 = a cena começa na partida).
    dicas: inclui os eventos "aquece" (dica para o gateway abrir a conexão do push).
    toque: zona por qualquer parte da caixa (padrão desde 16/10) ou só pelos pés."""
    a, t, evs = AvisosCamera(1, toque=toque), t0, []
    a.define(set(grupos), zonas or {}, t0 - ligado_ha, intervalo)
    for caixas, dur in seq:
        for k in range(round(dur / 0.2)):
            t += 0.2
            novos = a.atualiza(caixas(k) if callable(caixas) else caixas, t, IMG)
            evs += [e for e in novos if dicas or e["type"] != "aquece"]
    return evs


def fases(evs, perto=False):
    """Fases dos eventos. As fotos "de perto" (não viram notificação) ficam de fora, salvo pedido."""
    return [e.get("fase") or e.get("zona") for e in evs if perto or e.get("fase") != "perto"]


def andando(base, extra=(), passo=0.02):
    return lambda k: [base | {"x": base["x"] - passo * min(k, 15)}, *extra]


def test_pessoa_avisa_na_hora_e_sai():
    evs = roda([([], 2), ([P], 20), ([], 30)])
    assert fases(evs) == ["entrou", "saiu"]
    assert evs[0]["contagem"] == {"PESSOA": 1} and evs[0]["jpeg"]
    assert evs[0]["ts"] - 1000 * 1000 <= 2500  # ~0,4 s depois de aparecer (aos 2 s)
    assert evs[1]["duracaoS"] == 20 and evs[0]["visita"] == evs[1]["visita"]


CAO = {"cls": "CACHORRO", "x": 0.5, "y": 0.6, "w": 0.1, "h": 0.12, "conf": 0.7}
CAO_FRACO = CAO | {"conf": 0.42}


def test_cachorro_andando_avisa_com_foto_e_o_grupo_dele():
    evs = roda([([], 2), (andando(CAO), 10), ([], 30)], grupos=("animais",))
    assert fases(evs) == ["entrou", "saiu"]
    assert evs[0]["grupo"] == "animais" and evs[0]["contagem"] == {"CACHORRO": 1} and evs[0]["jpeg"]
    assert evs[0]["visita"].split("-")[1] == "a" and evs[0]["caixas"]


def test_cachorro_parado_so_avisa_se_o_modelo_estiver_seguro():
    # pedra, toco, saco de lixo: "cachorro" fraco que não se mexe nunca avisa
    assert fases(roda([([CAO_FRACO], 120)], grupos=("animais",))) == []
    # cachorro deitado, bem visto: avisa depois de ~1,6 s, uma vez só, mesmo piscando
    evs = roda([([CAO], 10), ([], 3), ([CAO], 10), ([], 3), ([CAO], 10)], grupos=("animais",))
    assert fases(evs) == ["entrou"]
    assert evs[0]["ts"] - 1000 * 1000 >= 1500


def test_cachorro_nao_avisa_sem_o_grupo_e_nao_vira_pessoa_nem_veiculo():
    assert fases(roda([(andando(CAO), 10)], grupos=("pessoas", "veiculos"))) == []
    # cachorro na zona de invasão: desde 16/10 é invasão (pedido do dono), com o objeto no evento
    cao_zona = CAO | {"x": 0.1, "y": 0.7}
    evs = roda([([cao_zona], 10)], grupos=("animais",), zonas={"invasao": ZONA})
    assert sorted(fases(evs)) == ["entrou", "invasao"]
    assert [e.get("objeto") for e in evs if e["type"] == "zona"] == ["cachorro"]


def test_pessoa_parada_nao_repete():
    assert fases(roda([([P], 300), ([], 30)])) == ["entrou", "saiu"]


def test_duas_juntas_um_aviso_com_as_duas():
    evs = roda([([P, P2], 10)])
    assert evs[0]["contagem"] == {"PESSOA": 2}


def test_segunda_pessoa_depois_e_aviso_novo():
    evs = roda([([P], 10), ([P, P2], 10)])
    assert fases(evs).count("entrou") == 2


def test_quadro_falso_nao_avisa():
    assert roda([([P], 0.2), ([], 30)]) == []


def test_grupo_desligado_nao_avisa():
    assert roda([([P], 20)], grupos=("veiculos",)) == []


def test_veiculo_estacionado_nao_avisa():
    assert roda([([PARADO], 300)], grupos=("veiculos",)) == []


def test_estacionado_tapado_e_reaparecendo_nao_avisa():
    assert roda([([PARADO], 30), ([], 12), ([PARADO], 60)], grupos=("veiculos",)) == []


def test_estacionado_tapado_por_quem_passa_nao_avisa():
    tapado = PARADO | {"w": PARADO["w"] / 2}
    assert roda([([PARADO], 30), ([tapado], 3), ([PARADO], 60)], grupos=("veiculos",)) == []


def test_carro_chegando_avisa_com_outro_estacionado():
    seq = [([PARADO], 30), (andando(NOVO, [PARADO]), 20), ([PARADO], 60)]
    evs = roda(seq, grupos=("veiculos",))
    assert fases(evs) == ["entrou", "saiu"] and evs[0]["contagem"] == {"CARRO": 1}


def test_carro_passando_na_frente_do_estacionado_avisa():
    seq = [([PARADO], 30), (andando(PARADO | {"x": 0.4}, [PARADO]), 10), ([PARADO], 60)]
    assert fases(roda(seq, grupos=("veiculos",))) == ["entrou", "saiu"]


def test_carro_rapido_e_um_aviso_so():
    # anda 0,15 do quadro por inferência (quase sem sobreposição entre inferências)
    rapido = lambda k: [NOVO | {"x": 0.95 - 0.15 * k, "w": 0.2}] if k < 7 else []  # noqa: E731
    assert fases(roda([([], 15), (rapido, 2), ([], 30)], grupos=("veiculos",))).count("entrou") == 1


def test_carro_passando_atras_da_placa_e_um_aviso_so():
    # vem andando, some 1,2 s atrás da placa e reaparece adiante no mesmo ritmo
    def passa(k):
        x = 0.9 - 0.04 * k
        return [] if 8 <= k < 14 else [NOVO | {"x": x, "w": 0.2}]
    assert fases(roda([([], 15), (passa, 4), ([], 30)], grupos=("veiculos",))).count("entrou") == 1


def test_duas_pessoas_se_cruzando_dois_avisos():
    a = lambda k: [P | {"x": 0.1 + 0.03 * k}, P | {"x": 0.8 - 0.03 * k}]  # noqa: E731
    assert fases(roda([(a, 4)])).count("entrou") == 1  # entram juntas: um aviso com as duas
    evs = roda([(a, 4)])
    assert evs[0]["contagem"] == {"PESSOA": 2}


def test_rajada_de_carros_e_um_aviso():
    # dois carros, um logo atrás do outro (2 s): um aviso; outro 10 s depois: aviso novo
    c1 = andando(NOVO)
    c2 = andando(NOVO | {"y": 0.1})
    seq = [([], 15), (c1, 2), (lambda k: c1(10 + k) + c2(k), 3), ([], 10), (andando(NOVO | {"y": 0.3}), 3)]
    assert fases(roda(seq, grupos=("veiculos",))).count("entrou") == 2


def test_saida_traz_a_melhor_foto_da_visita():
    # chega pequeno (longe) e cresce: o aviso sai na hora; a saída traz a foto maior
    cresce = lambda k: [P | {"w": 0.03 + 0.01 * min(k, 10), "h": 0.1 + 0.03 * min(k, 10)}]  # noqa: E731
    evs = roda([(cresce, 5), ([], 30)])
    assert fases(evs) == ["entrou", "saiu"] and evs[-1]["jpeg"]


def test_foto_melhora_enquanto_a_pessoa_se_aproxima_sem_aviso_novo():
    # chega pequeno e cresce 10x em área: fotos "de perto" saem no caminho (o gateway só troca
    # o arquivo da foto), no máximo 3, cada uma com a pessoa bem maior que na anterior
    cresce = lambda k: [P | {"w": 0.03 + 0.01 * min(k, 10), "h": 0.1 + 0.03 * min(k, 10)}]  # noqa: E731
    evs = roda([(cresce, 5), ([], 30)])
    perto = [e for e in evs if e.get("fase") == "perto"]
    assert 1 <= len(perto) <= 3 and all(e["jpeg"] and e["visita"] == evs[0]["visita"] for e in perto)
    assert fases(evs, perto=True)[0] == "entrou" and fases(evs, perto=True)[-1] == "saiu"
    # parado do mesmo tamanho: nenhuma foto a mais
    assert not [e for e in roda([([P], 20), ([], 30)]) if e.get("fase") == "perto"]


def test_teto():
    # pessoas novas, andando, a cada 4 s (fora da rajada), dentro da janela de 10 min
    seq = []
    for k in range(MAX_AVISOS + 10):
        seq += [(andando(P | {"y": 0.05 + (k % 3) * 0.3, "w": 0.04, "h": 0.1}), 1), ([], 3)]
    assert fases(roda(seq)).count("entrou") == MAX_AVISOS


def test_ponto_no_poligono():
    assert dentro((0.1, 0.8), ZONA) and not dentro((0.5, 0.8), ZONA)


def test_zona_alerta_na_entrada_uma_vez():
    evs = roda([([P], 5), ([P_ZONA], 30), ([], 5)], grupos=(), zonas={"invasao": ZONA})
    assert fases(evs) == ["invasao"] and evs[0]["jpeg"] and evs[0]["visita"].startswith("1-i-")


def test_zona_pes_fora_nao_alerta():
    assert roda([([P], 30)], grupos=(), zonas={"invasao": ZONA}) == []


def test_zona_volta_logo_nao_repete_volta_depois_repete():
    seq = [([P_ZONA], 3), ([P], 20), ([P_ZONA], 3), ([P], 50), ([P_ZONA], 3)]
    evs = roda(seq, grupos=(), zonas={"campainha": ZONA})
    assert fases(evs) == ["campainha", "campainha"]  # 20 s depois não; 73 s depois sim


def test_zona_parado_dentro_nao_repete():
    assert fases(roda([([P_ZONA], 200)], grupos=(), zonas={"invasao": ZONA})) == ["invasao"]


def test_zona_segunda_pessoa_no_descanso_alerta_quando_ele_acaba():
    # A entra e alerta; B entra 20 s depois (zona descansando) e FICA: alerta aos 60 s de A.
    b_zona = P_ZONA | {"x": 0.2, "y": 0.45}
    seq = [([P_ZONA], 20), ([P_ZONA, b_zona], 50)]
    evs = roda(seq, grupos=(), zonas={"invasao": ZONA})
    assert fases(evs) == ["invasao", "invasao"]
    assert 59_000 <= evs[1]["ts"] - evs[0]["ts"] <= 61_000


def test_zona_segunda_pessoa_no_descanso_que_sai_nao_alerta():
    b_zona = P_ZONA | {"x": 0.2, "y": 0.45}
    seq = [([P_ZONA], 20), ([P_ZONA, b_zona], 20), ([P_ZONA], 60)]
    assert fases(roda(seq, grupos=(), zonas={"invasao": ZONA})) == ["invasao"]


def test_fila_pelo_mesmo_caminho_cada_pessoa_e_nova():
    # Uma pessoa a cada 4 s pelo mesmo caminho, andando rápido (caixa fina: sobrepõe pouco
    # entre duas inferências). Quem vem atrás não pode herdar a trilha parada de quem já
    # passou: com a sobreposição medida na última caixa vista, só 17 das 30 eram avisadas.
    def fila(k):
        t = k * 0.2
        return [
            P | {"x": 0.05 + 0.1 * (t - 4 * n), "y": 0.3, "w": 0.05, "h": 0.3}
            for n in range(30)
            if 0 <= t - 4 * n <= 8
        ]

    evs = roda([(fila, 130)])
    assert fases(evs).count("entrou") == 30


TELHA = {"cls": "PESSOA", "x": 0.69, "y": 0.0, "w": 0.105, "h": 0.325, "conf": 0.44}


def pisca(caixa, ligado=1.0, desligado=12.0, tremor=0.004):
    """Falso parado: aparece `ligado` s, some `desligado` s, com a caixa tremendo um pouco."""
    ciclo = round((ligado + desligado) / 0.2)

    def f(k):
        if k % ciclo >= round(ligado / 0.2):
            return []
        d = tremor if k % 2 else -tremor
        return [caixa | {"x": caixa["x"] + d, "h": caixa["h"] + d}]

    return f


def test_falso_parado_que_pisca_avisa_uma_vez_so():
    # a telha do canal 4: some mais que os 8 s da trilha e volta no mesmo lugar, por 20 min
    evs = roda([(pisca(TELHA | {"conf": 0.7}), 1200)])
    assert fases(evs).count("entrou") == 1


def test_parado_fraco_e_curto_nao_avisa():
    # 44% por 1 s (5 inferências) de cada vez: nunca chega a ser avisado
    assert roda([(pisca(TELHA), 1200)]) == []


def test_parado_fraco_que_fica_avisa_depois_de_um_tempo():
    evs = roda([([TELHA], 10)])  # gente de verdade parada ao longe: avisa, ~1,6 s depois
    assert fases(evs) == ["entrou"]
    assert 1.4 <= evs[0]["ts"] / 1000 - 1000 <= 1.8


def test_fraco_que_anda_avisa_na_hora():
    evs = roda([(andando(P | {"conf": 0.4}), 5)])
    assert fases(evs) == ["entrou"] and evs[0]["ts"] / 1000 - 1000 <= 0.61


def test_gente_nova_no_lugar_do_parado_avisa_quando_anda():
    # depois do falso parado avisado e sumido, alguém aparece ali e sai andando
    sai = lambda k: [TELHA | {"conf": 0.7, "x": 0.69 - 0.02 * min(k, 15)}]  # noqa: E731
    evs = roda([([TELHA | {"conf": 0.7}], 2), ([], 60), (sai, 5)])
    assert fases(evs).count("entrou") == 2


def test_parado_ja_na_cena_quando_o_detector_sobe_avisa():
    # reinício não pode calar quem já está lá: gente parada ao fundo no canal 4 à noite
    assert fases(roda([([P], 60)], ligado_ha=0)) == ["entrou"]


def test_zona_falso_parado_que_pisca_alerta_uma_vez_so():
    parado = P_ZONA | {"conf": 0.5}
    evs = roda([(pisca(parado, 2.0, 70.0), 1200)], grupos=(), zonas={"invasao": ZONA})
    assert fases(evs) == ["invasao"]


def test_zona_continua_imediata_mesmo_parado_e_fraco():
    evs = roda([([P_ZONA | {"conf": 0.36}], 5)], grupos=(), zonas={"invasao": ZONA})
    assert fases(evs) == ["invasao"] and evs[0]["ts"] / 1000 - 1000 <= 0.41


def test_dica_aquece_sai_antes_do_aviso_e_no_maximo_uma_a_cada_20s():
    evs = roda([([], 1), (andando(P), 4), ([], 10), (andando(P2), 4)], dicas=True)
    tipos = [e["type"] for e in evs if e.get("fase") != "saiu"]
    assert tipos == ["aquece", "visita", "visita"]  # 2ª pessoa 14 s depois: sem dica nova
    # câmera que não avisa nem tem zona não manda dica (nem acompanha nada)
    assert roda([(andando(P), 4)], grupos=(), dicas=True) == []
    # zona sozinha também aquece: o alerta dela é o mais urgente
    z = roda([(andando(P_ZONA), 2)], grupos=(), zonas={"invasao": ZONA}, dicas=True)
    assert [e["type"] for e in z] == ["aquece", "zona"]


def _fila(espaco, n):
    """n pessoas, uma a cada `espaco` s, atravessando o quadro em 8 s (cada uma numa altura)."""

    def f(k):
        t = k * 0.2
        return [
            P | {"x": 0.05 + 0.1 * (t - espaco * i), "y": 0.05 + 0.3 * (i % 3), "w": 0.05, "h": 0.25}
            for i in range(n)
            if 0 <= t - espaco * i <= 8
        ]

    return f


def test_intervalo_do_perfil_limita_os_avisos_da_camera():
    # 12 pessoas, uma a cada 10 s (2 min): "todos" avisa as 12; 30 s, 4; 2 min, só a 1ª
    todos = fases(roda([(_fila(10, 12), 130)])).count("entrou")
    trinta = fases(roda([(_fila(10, 12), 130)], intervalo=30)).count("entrou")
    dois_min = fases(roda([(_fila(10, 12), 130)], intervalo=120)).count("entrou")
    assert (todos, trinta, dois_min) == (12, 4, 1)


def test_intervalo_quem_fica_avisa_quando_o_intervalo_acaba():
    # A passa e sai; B chega 40 s depois (dentro dos 120 s) e FICA: avisa aos 120 s de A
    seq = [(andando(P), 5), ([], 35), ([P2], 120)]
    evs = [e for e in roda(seq, intervalo=120) if e.get("fase") == "entrou"]
    assert len(evs) == 2 and 119_000 <= evs[1]["ts"] - evs[0]["ts"] <= 121_000
    # e quem chega e vai embora dentro do intervalo não avisa
    curto = [(andando(P), 5), ([], 35), (andando(P2), 5), ([], 100)]
    assert fases(roda(curto, intervalo=120)).count("entrou") == 1


def test_intervalo_nao_atrasa_a_zona():
    seq = [(andando(P), 5), ([], 5), ([P_ZONA], 3)]
    evs = roda(seq, zonas={"invasao": ZONA}, intervalo=120)
    zona = [e for e in evs if e["type"] == "zona"]
    assert len(zona) == 1 and zona[0]["ts"] / 1000 - 1010 <= 0.41


def test_pendente_so_quando_falta_uma_inferencia_para_o_alerta_de_zona():
    # quem APARECE já com os pés na zona precisa da 2ª inferência (protege do quadro falso)
    a = AvisosCamera(1)
    a.define(set(), {"invasao": ZONA}, 998.0)
    assert a.atualiza([P_ZONA | {"conf": 0.4}], 1000.2, IMG) == [{"type": "aquece", "channel": 1}]
    assert a.pendente(1000.2) and a.apressa(1000.2)
    evs = a.atualiza([P_ZONA | {"conf": 0.4}], 1000.266, IMG)  # a confirmação adiantada
    assert [e["type"] for e in evs] == ["zona"]
    assert not a.pendente(1000.266)  # já alertou: nada pendente
    sem_zona = AvisosCamera(1)
    sem_zona.define({"pessoas"}, {}, 998.0)
    sem_zona.atualiza([P_ZONA], 1000.2, IMG)
    assert not sem_zona.pendente(1000.2)


def test_zona_quem_vinha_andando_alerta_no_primeiro_quadro_com_os_pes_dentro():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    # anda da direita para a esquerda; a zona começa em x = 0,35 (pés = x + 0,05)
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": ZONA}, 998.0)
    t, alertou_em, x_alerta = 1000.0, None, None
    for k in range(20):
        t += 0.2
        x = 0.49 - 0.03 * k  # o 1º quadro dentro fica a 0,02 da linha (fora da folga)
        evs = a.atualiza([P | {"x": x}], t, IMG)
        if any(e["type"] == "zona" for e in evs):
            alertou_em, x_alerta = k, x
            break
    assert alertou_em is not None
    assert x_alerta + 0.05 <= 0.35, "só alerta com os pés dentro"
    assert x_alerta + 0.05 + 0.03 > 0.35, "e no primeiro quadro em que estão dentro (sem esperar o segundo)"


def test_zona_perto_da_borda_pede_ritmo_rapido_e_pes_longe_nao():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)  # pés em (0,45; 0,70): a 0,10 da borda
    assert not a.apressa(1000.2)
    a.atualiza([P | {"x": 0.34}], 1000.4, IMG)  # pés em 0,39: a 0,04 da borda, ainda fora
    assert a.apressa(1000.4)
    evs = a.atualiza([P | {"x": 0.27}], 1000.466, IMG)  # cruzou (0,03 para dentro): alerta já
    assert [e["type"] for e in evs] == ["zona"]
    assert not a.apressa(1000.466)  # já alertou nesta zona: acabou a pressa


def test_zona_rente_a_borda_espera_a_segunda_inferencia():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    # a zona vai até x = 0,35; pés = x + 0,05
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)
    evs = a.atualiza([P | {"x": 0.295}], 1000.4, IMG)  # pés em 0,345: dentro, a 0,005 da linha
    assert not [e for e in evs if e["type"] == "zona"]
    assert a.pendente(1000.4) and a.confirmar(1000.4)  # a 2ª inferência vem em 66 ms
    evs = a.atualiza([P | {"x": 0.31}], 1000.466, IMG)  # o tremor devolveu os pés para fora
    assert not [e for e in evs if e["type"] == "zona"]
    b = AvisosCamera(1, toque=False)
    b.define(set(), {"invasao": ZONA}, 998.0)
    b.atualiza([P], 1000.2, IMG)
    b.atualiza([P | {"x": 0.295}], 1000.4, IMG)
    evs = b.atualiza([P | {"x": 0.29}], 1000.466, IMG)  # continuou dentro: alerta
    assert [e["type"] for e in evs if e["type"] == "zona"] == ["zona"]


def test_primeira_vista_dentro_da_zona_pede_a_inferencia_de_confirmacao_mesmo_ja_alertada():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)
    evs = a.atualiza([P | {"x": 0.2}], 1000.4, IMG)  # entrou fundo: alerta na hora
    assert [e["type"] for e in evs if e["type"] == "zona"] == ["zona"]
    assert a.confirmar(1000.4) and not a.pendente(1000.4)
    a.atualiza([P | {"x": 0.19}], 1000.466, IMG)
    assert not a.confirmar(1000.466)  # só uma vez por entrada


def test_zona_ate_a_borda_de_baixo_pega_quem_tem_os_pes_cortados_pela_imagem():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    # zona desenhada "até embaixo" (o clique para em 0,985) e pessoa perto da câmera, com a
    # caixa cortada pela borda de baixo (pés em y = 1,0)
    zona = [(0.0, 0.6), (0.5, 0.6), (0.5, 0.985), (0.0, 0.985)]
    perto = {"cls": "PESSOA", "x": 0.2, "y": 0.4, "w": 0.2, "h": 0.6, "conf": 0.8}
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": zona}, 998.0)
    a.atualiza([perto], 1000.2, IMG)
    evs = a.atualiza([perto], 1000.266, IMG)
    assert [e["type"] for e in evs if e["type"] == "zona"] == ["zona"]
    # o lado da zona que é a própria borda da imagem não pede ritmo rápido: fora da zona,
    # andando rente à borda de baixo, só o lado de verdade (x = 0,5) conta
    b = AvisosCamera(1, toque=False)
    b.define(set(), {"invasao": zona}, 998.0)
    b.atualiza([perto | {"x": 0.7}], 1000.2, IMG)  # pés em (0,80; 1,0): longe do lado x = 0,5
    assert not b.apressa(1000.2)
    b.atualiza([perto | {"x": 0.44}], 1000.4, IMG)  # pés em (0,54; 1,0): a 0,04 do lado
    assert b.apressa(1000.4)


def test_zona_descansando_nao_pede_ritmo_rapido():
    # regra dos pés (ZELO_ZONA_TOQUE=0)
    a = AvisosCamera(1, toque=False)
    a.define(set(), {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)
    assert [e["type"] for e in a.atualiza([P | {"x": 0.2}], 1000.4, IMG)] == ["zona"]
    # a 1ª fica parada lá dentro; outra chega junto da borda 5 s depois: a zona descansa por
    # REARMA_S, não há alerta que a pressa adiante
    outra = P | {"x": 0.34, "y": 0.35}
    t = 1000.4
    while t < 1004.9:
        t += 0.2
        a.atualiza([P | {"x": 0.2}], t, IMG)
    a.atualiza([P | {"x": 0.2}, outra], t + 0.2, IMG)
    assert not a.apressa(t + 0.2)
    # passado o descanso, a pressa volta
    while t < 1061.0:
        t += 0.2
        a.atualiza([P | {"x": 0.2}, outra], t, IMG)
    assert a.apressa(t)


def test_chaves_desligam_a_zona_cedo_e_a_foto_de_perto():
    a = AvisosCamera(1, zona_cedo=False, foto_perto=0, toque=False)
    a.define({"pessoas"}, {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)
    a.atualiza([P | {"x": 0.34}], 1000.4, IMG)  # junto da borda: sem pressa
    assert not a.apressa(1000.4)
    evs = a.atualiza([P | {"x": 0.29}], 1000.6, IMG)  # 1ª inferência dentro: ainda não alerta
    assert not [e for e in evs if e["type"] == "zona"] and a.pendente(1000.6)
    evs = a.atualiza([P | {"x": 0.27}], 1000.666, IMG, adiantada=True)  # a 2ª (adiantada) alerta
    assert [e["type"] for e in evs if e["type"] == "zona"] == ["zona"]
    cresce = lambda k: [P | {"w": 0.03 + 0.01 * min(k, 10), "h": 0.1 + 0.03 * min(k, 10)}]  # noqa: E731
    b = AvisosCamera(1, foto_perto=0)
    b.define({"pessoas"}, {}, 998.0)
    t, evs = 1000.0, []
    for k in range(25):
        t += 0.2
        evs += b.atualiza(cresce(k), t, IMG)
    assert not [e for e in evs if e.get("fase") == "perto"]


def test_aviso_comum_nao_pede_pressa_e_inferencia_adiantada_nao_mexe_nos_veiculos():
    a = AvisosCamera(1)
    a.define({"pessoas", "veiculos"}, {}, 998.0)
    a.atualiza([P, NOVO], 1000.2, IMG)  # pessoa de confiança alta e carro, vistos pela 1ª vez
    assert not a.apressa(1000.2)  # sem zona não há o que adiantar
    # inferência adiantada (por causa de uma zona): só o rastreio de pessoas a usa
    antes = a._rastreio["veiculos"].trilhas[0].vistas
    evs = a.atualiza([P, NOVO | {"x": 0.58}], 1000.266, IMG, adiantada=True)
    assert a._rastreio["veiculos"].trilhas[0].vistas == antes
    # ...e sem contar para o aviso comum: duas vistas a 66 ms confirmam o que pisca
    p = a._rastreio["pessoas"].trilhas[0]
    assert (p.vistas, p.hits, p.todas) == (1, 1, 2) and not fases(evs)
    assert fases(a.atualiza([P, NOVO], 1000.4, IMG)) == ["entrou"]  # a regular confirma


def test_zona_e_aviso_juntos():
    evs = roda([([P_ZONA], 10)], grupos=("pessoas",), zonas={"invasao": ZONA})
    assert sorted(fases(evs)) == ["entrou", "invasao"]



# ── zona por toque (16/10: qualquer parte do corpo encostando, pessoa ou cachorro) ──
# Pessoa ao lado da zona (x 0,30–0,60, y 0,25–0,65): os pés (0,45; 0,65) ficam fora, mas o canto
# de baixo à esquerda do corpo entra 0,05 na zona.
P_ENCOSTA = {"cls": "PESSOA", "x": 0.30, "y": 0.25, "w": 0.30, "h": 0.40, "conf": 0.8}  # pés (0,45; 0,65): fora


def test_toca_geometria():
    assert toca(P_ZONA, ZONA) and not toca(P, ZONA)
    assert toca(P_ENCOSTA, ZONA) and not dentro((0.45, 0.65), ZONA)
    # caixa que engole a zona inteira (pessoa colada na câmera) também toca
    assert toca({"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}, ZONA)
    # zona inteira dentro da caixa, sem cantos da caixa dentro da zona
    assert toca({"x": 0.0, "y": 0.5, "w": 0.5, "h": 0.5}, [(0.1, 0.7), (0.2, 0.7), (0.2, 0.8)])
    # folga: de raspão (0,01 por dentro) não toca encolhida; alargada alcança quem está a 0,03
    raspao = P | {"x": 0.34}
    assert toca(raspao, ZONA) and not toca(raspao, ZONA, 0.015)
    perto = P | {"x": 0.38}
    assert not toca(perto, ZONA) and toca(perto, ZONA, -0.06)


def test_zona_toque_alerta_com_o_corpo_e_pes_nao():
    seq = [([P], 2), ([P_ENCOSTA], 5)]
    assert fases(roda(seq, grupos=(), zonas={"invasao": ZONA})) == ["invasao"]
    assert roda(seq, grupos=(), zonas={"invasao": ZONA}, toque=False) == []


def test_zona_toque_de_raspao_confirma_na_segunda():
    # quem vinha andando e encosta de raspão (0,01) espera a 2ª inferência (200 ms aqui; 66 no ritmo
    # rápido); encostando de verdade, alerta na 1ª
    raspao = P | {"x": 0.34}
    e1 = roda([([P], 2), ([raspao], 2)], grupos=(), zonas={"invasao": ZONA})
    e2 = roda([([P], 2), ([P_ENCOSTA], 2)], grupos=(), zonas={"invasao": ZONA})
    assert round(e1[0]["ts"] - e2[0]["ts"]) == 200


def test_zona_toque_cachorro_e_pessoa_cada_um_alerta_uma_vez():
    cao = CAO | {"x": 0.1, "y": 0.7}
    evs = roda([([P_ZONA, cao], 3)], grupos=(), zonas={"invasao": ZONA, "campainha": ZONA})
    # a zona descansa REARMA_S depois do 1º alerta: pessoa e cachorro juntos = 1 alerta por zona
    assert sorted(fases(evs)) == ["campainha", "invasao"]



def test_zona_toque_quem_vinha_andando_alerta_quando_o_corpo_encosta():
    a = AvisosCamera(1)
    a.define(set(), {"invasao": ZONA}, 998.0)
    t, x_alerta = 1000.0, None
    for k in range(20):
        t += 0.2
        x = 0.49 - 0.03 * k
        if any(e["type"] == "zona" for e in a.atualiza([P | {"x": x}], t, IMG)):
            x_alerta = x
            break
    # x 0,34 encosta só de raspão (0,01 < folga 0,015): confirma na inferência seguinte, x 0,31.
    # Os pés (x + 0,05) só entrariam com x <= 0,30: o toque alerta antes deles.
    assert x_alerta is not None and abs(x_alerta - 0.31) < 1e-9


def test_zona_toque_junto_da_borda_pede_ritmo_rapido():
    a = AvisosCamera(1)
    a.define(set(), {"invasao": ZONA}, 998.0)
    a.atualiza([P], 1000.2, IMG)  # corpo começa em x 0,40: a 0,05 da zona
    assert a.apressa(1000.2)
    a.atualiza([P | {"x": 0.6}], 1000.4, IMG)  # a 0,25: longe
    assert not a.apressa(1000.4)


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
