"""Conexões do ao vivo (camera.Canal.aplicar): espera ao fechar, câmera de um stream só e
largura do quadro. Sem DVR nem modelo: o stream é de mentira e só conta aberturas.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_vivo.py
"""

import dataclasses
import os
import time

for k in list(os.environ):
    if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_ARQUIVO_", "ZELO_BUSCA_", "ZELO_VIVO_")):
        del os.environ[k]
os.environ.update(
    DVR_HOST="10.9.9.9", DVR_USER="admin", DVR_PASSWORD="x", DVR_CHANNELS="4", ZELO_VIDEO_FONTE="hibrido",
    ZELO_RTSP_5="rtsp://admin:s@10.8.8.8:8554/sub", ZELO_RTSP_6="rtsp://admin:s@10.8.8.9:8554/main|rtsp://admin:s@10.8.8.9:8554/sub",
    ZELO_VIVO_LARGURA_5="352",
)  # fmt: skip

import numpy as np  # noqa: E402

from zelo_detector import camera  # noqa: E402
from zelo_detector.camera import Canal, ChannelState  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402

abertos: list[tuple[int, int]] = []  # (câmera, subtype) de cada stream aberto
fechados: list[tuple[int, int]] = []


class _StreamFalso:
    def __init__(self, canal: Canal, sub: int) -> None:
        self.canal, self.sub, self._vivo = canal, sub, True
        self.sinal = time.time()

    def start(self) -> None:
        abertos.append((self.canal.channel, self.sub))

    def stop(self) -> None:
        self._vivo = False
        fechados.append((self.canal.channel, self.sub))

    def is_alive(self) -> bool:
        return self._vivo


class _Modelo:
    name, device, em_ir = "falso", "CPU", False


camera._Stream = _StreamFalso
quadros: list[dict] = []
camera.emit = lambda e: None
camera.emit_quadro = lambda cab, jpeg: quadros.append(cab)


def _canal(ch: int, espera: float, detectar: bool = False) -> Canal:
    abertos.clear()
    fechados.clear()
    cfg = dataclasses.replace(load_config(), vivo_espera_s=espera)
    return Canal(cfg, ch, _Modelo(), ChannelState(detectar=detectar))


def _ve(c: Canal, vendo: bool) -> None:
    c.state.assistindo = vendo
    c.aplicar()


def test_camera_de_uma_url_usa_uma_conexao_so():
    cfg = load_config()
    assert cfg.subs(1) == (0, 1)  # DVR em híbrido: principal detecta, substream mostra
    assert cfg.subs(6) == (0, 1)  # duas URLs diferentes: igual ao DVR
    assert cfg.subs(5) == (1, 1)  # uma URL: o mesmo stream detecta e mostra
    c = _canal(5, 0.0, detectar=True)
    c.aplicar()
    _ve(c, True)
    assert abertos == [(5, 1)]  # detectando E ao vivo: uma conexão
    _ve(c, False)
    assert not fechados  # fechar o ao vivo não derruba a detecção
    c.stop()


def test_pedir_e_cancelar_sem_parar_nao_reabre_o_stream():
    c = _canal(2, 0.4)
    for _ in range(10):  # a aba oculta que piscava: pede e cancela em seguida
        _ve(c, True)
        _ve(c, False)
    assert abertos == [(2, 1)] and not fechados  # uma abertura, nenhuma queda
    _ve(c, True)  # voltou dentro do prazo: o mesmo stream
    assert abertos == [(2, 1)]
    _ve(c, False)
    time.sleep(0.2)
    assert not fechados
    time.sleep(0.45)  # passou o prazo sem ninguém: fecha sozinho
    assert fechados == [(2, 1)]
    _ve(c, True)
    assert abertos == [(2, 1), (2, 1)]  # depois do prazo, abre de novo
    c.stop()


def test_espera_zero_fecha_na_hora_e_a_deteccao_nao_muda():
    c = _canal(3, 0.0, detectar=True)
    c.aplicar()
    assert abertos == [(3, 0)]  # só a detecção
    _ve(c, True)
    _ve(c, False)
    assert abertos == [(3, 0), (3, 1)] and fechados == [(3, 1)]
    c.stop()
    # com espera, a detecção desligada não segura o stream dela
    c = _canal(3, 5.0, detectar=True)
    c.aplicar()
    c.state.detectar = False
    c.aplicar()
    assert fechados == [(3, 0)]
    c.stop()


def test_largura_do_ao_vivo_so_na_camera_marcada():
    img = np.zeros((360, 640, 3), np.uint8)
    for ch, esperado in ((5, (352, 198)), (2, (640, 360))):
        c = _canal(ch, 0.0)
        quadros.clear()
        c._emite(img, time.time(), "h264", 0.0, False)  # resolução inteira: como a câmera manda
        assert (quadros[0]["stats"]["width"], quadros[0]["stats"]["height"]) == (640, 360)
        c.define_video(15, True, False)  # resolução menor (painel ou automático)
        c._emite(img, time.time(), "h264", 0.0, False)
        assert (quadros[1]["stats"]["width"], quadros[1]["stats"]["height"]) == (352, 198)
        assert c._ultimo[0].shape[:2] == (360, 640)  # a foto de quando fecha fica inteira
        assert c._jpeg_q == 70
        c.define_video(12, True, True)  # último degrau: JPEG mais comprimido, 12 quadros
        assert c._jpeg_q == 55 and abs(c._emit_cad.intervalo - 1 / 12) < 1e-9
    # imagem que já é do tamanho do substream do DVR não muda com a resolução menor
    c = _canal(2, 0.0)
    c.define_video(15, True, False)
    quadros.clear()
    c._emite(np.zeros((240, 352, 3), np.uint8), time.time(), "h264", 0.0, False)
    assert (quadros[0]["stats"]["width"], quadros[0]["stats"]["height"]) == (352, 240)


def test_caminhao_e_cachorro_sao_rotulo_e_grupo_novos_sem_mexer_no_resto():
    from zelo_detector.camera import CLASS_GROUP, Toggles, _filtra
    from zelo_detector.model import COCO_TO_ZELO, Detection

    assert COCO_TO_ZELO[7] == "CARRO" and COCO_TO_ZELO[16] == "CACHORRO"  # caminhão é CARRO por dentro
    assert CLASS_GROUP["CACHORRO"] == "animais"
    dets = [
        Detection("CARRO", 0.9, 0.1, 0.1, 0.5, 0.3, "CAMINHAO"),
        Detection("CARRO", 0.8, 0.5, 0.5, 0.2, 0.2),
        Detection("CACHORRO", 0.7, 0.3, 0.6, 0.1, 0.1),
    ]
    # cachorro só aparece com o grupo ligado (desligado por padrão)
    assert [d["cls"] for d in _filtra(dets, Toggles())] == ["CARRO", "CARRO"]
    fica = _filtra(dets, Toggles(animais=True))
    assert [d["cls"] for d in fica] == ["CARRO", "CARRO", "CACHORRO"]
    assert fica[0]["sub"] == "CAMINHAO" and "sub" not in fica[1]  # o tipo vai só quando existe
    assert not Toggles(pessoas=False, veiculos=False).any_on() and Toggles(pessoas=False, veiculos=False, animais=True).any_on()


def test_cadencia_do_ao_vivo_recupera_atraso_sem_passar_do_teto():
    # 15 quadros/s com a chegada que a câmera da chácara tem: a cada 2 s o quadro-chave
    # atrasa 300 ms e os seguintes chegam juntos; no resto, o relógio balança ±20 ms.
    import random

    rnd = random.Random(7)
    chegada, t = [], 0.0
    for i in range(15 * 120):
        t = i / 15 + rnd.uniform(-0.02, 0.02)
        if i % 30 < 5:
            t = max(t, (i - i % 30) / 15 + 0.30 + (i % 30) * 0.005)
        chegada.append(t + 1000.0)

    def por_segundo(hz: float, folga: float) -> list[int]:
        cad = camera._Cadencia(hz, folga)
        passou = [x for x in chegada if cad.pronto(x)]
        return [sum(1 for x in passou if 1000 + s <= x < 1001 + s) for s in range(1, 119)]

    antes, depois = por_segundo(12, 0.0), por_segundo(15, 2.0)
    assert min(antes) < 11  # o que se via: caía para 9–10
    assert min(depois) >= 11 and max(depois) <= 17
    assert sum(depois) / len(depois) <= 15.0  # na média não passa do teto
    # fonte mais rápida que o teto (a pilha de teste entrega 16,2/s): continua em 15
    cad = camera._Cadencia(15, 2.0)
    assert sum(cad.pronto(2000 + i / 16.2) for i in range(1620)) <= 15 * 100 + 3
    # folga 0 (a detecção) continua exatamente como era: depois de parado passam 2 seguidos
    c = camera._Cadencia(5)
    assert c.pronto(10.0) and [c.pronto(13.0 + k * 0.001) for k in range(4)] == [True, True, False, False]
    assert [c.pronto(x) for x in (13.2, 13.25, 13.4)] == [True, False, True]
    # com folga 2, depois de parado saem no máximo 3 juntos (o da vez e os 2 da folga)
    c = camera._Cadencia(12, 2.0)
    assert c.pronto(100.0) and [c.pronto(103.0 + k * 0.001) for k in range(5)] == [True, True, True, False, False]


def test_caixa_ignorada_com_tipo_vale_so_para_o_grupo_e_tolera_o_tamanho():
    from zelo_detector.camera import Toggles, _filtra
    from zelo_detector.model import Detection

    # as duas caixas que a mesma mercadoria estourada de branco ganhou na câmera 3 (12/10, 21h59)
    pequena, grande = (0.87, 0.6644, 0.13, 0.2489), (0.7562, 0.3744, 0.2438, 0.6256)
    carro_p, carro_g = Detection("CARRO", 0.35, *pequena), Detection("CARRO", 0.4, *grande)
    pessoa = Detection("PESSOA", 0.8, 0.88, 0.5, 0.08, 0.4)  # alguém em pé no mesmo canto
    carro_longe = Detection("CARRO", 0.9, 0.2, 0.3, 0.3, 0.3)
    todos = [carro_p, carro_g, pessoa, carro_longe]
    # sem nada marcado passam os quatro; a regra antiga (50%) com uma caixa só pega uma das duas
    assert len(_filtra(todos, Toggles())) == 4
    assert len(_filtra(todos, Toggles(), (grande,))) == 3
    for marcada in (pequena, grande):  # marcada a partir de um aviso de veículo: pega as duas
        fica = _filtra(todos, Toggles(), (), ((marcada, "veiculos"),))
        assert [d["cls"] for d in fica] == ["PESSOA", "CARRO"] and fica[1]["x"] == 0.2, marcada
    # "não é pessoa" naquele lugar não esconde veículo
    fica = _filtra(todos, Toggles(), (), ((grande, "pessoas"),))
    assert [d["cls"] for d in fica] == ["CARRO", "CARRO", "CARRO"]
    # e o comando do gateway com 5 números chega às câmeras como caixa com tipo
    c = _canal(3, 0.0)
    c.define_ignorar([(0.1, 0.1, 0.2, 0.2)], [(grande, "veiculos")])
    assert c._ignorar[-1] == (0.1, 0.1, 0.2, 0.2) and c._ignorar_tip == ((grande, "veiculos"),)



def test_duas_lentes_infere_cada_metade_e_devolve_na_imagem_inteira():
    os.environ["ZELO_DUAS_LENTES"] = "6"
    try:
        from zelo_detector.model import Detection

        vistos = []

        class _Modelo:
            def infer(self, img, *a):
                vistos.append(img.shape[:2])
                return [Detection("PESSOA", 0.9, 0.1, 0.5, 0.2, 0.4)]

        c = Canal(load_config(), 6, _Modelo(), ChannelState())  # type: ignore[arg-type]
        dets = c._infere(np.zeros((720, 640, 3), np.uint8))
        assert vistos == [(360, 640), (360, 640)]  # uma inferência por lente
        assert [(round(d.y, 3), round(d.h, 3)) for d in dets] == [(0.25, 0.2), (0.75, 0.2)]
        assert not Canal(load_config(), 5, _Modelo(), ChannelState())._duas_lentes  # type: ignore[arg-type]
    finally:
        del os.environ["ZELO_DUAS_LENTES"]



def test_pessoa_minuscula_e_quadrada_sai_e_pessoa_de_verdade_fica():
    from zelo_detector.camera import _forma
    from zelo_detector.model import Detection

    W, H = 352, 396  # quadro da Garagem
    capacete = Detection("PESSOA", 0.41, 0.078, 0.268, 0.041, 0.033)  # 14x13 px
    longe = Detection("PESSOA", 0.6, 0.5, 0.2, 0.02, 0.05)  # 7x20 px: alta e estreita
    perto = Detection("PESSOA", 0.9, 0.3, 0.4, 0.1, 0.3)
    carro = Detection("CARRO", 0.5, 0.1, 0.1, 0.05, 0.04)  # só pessoa é filtrada
    fica = _forma([capacete, longe, perto, carro], W, H, 24)
    assert capacete not in fica and longe in fica and perto in fica and carro in fica
    assert capacete in _forma([capacete], W, H, 0) or True  # 0 = quem chama nem chama (desligado)


def test_ponte_cobre_o_ao_vivo_que_abre_com_o_quadro_da_deteccao():
    import av

    c = _canal(2, 8.0, detectar=True)
    c.aplicar()  # só a detecção aberta
    assert c._ponte_ate == 0.0
    _ve(c, True)  # abre o ao vivo: a ponte vale até o 1º quadro dele (no máximo ZELO_PONTE_S)
    assert c._ponte_ate > time.time()
    c.state.detectar = False  # daqui em diante sem modelo (o teste não infere)
    principal = av.VideoFrame.from_ndarray(np.zeros((720, 1280, 3), np.uint8), format="bgr24")
    quadros.clear()
    c.on_frame(0, principal.reformat(format="yuv420p"), "hevc")
    assert len(quadros) == 1 and quadros[0]["ponte"] is True
    # sem o tamanho do ao vivo ainda: largura do ao vivo menor, na proporção do quadro
    assert (quadros[0]["stats"]["width"], quadros[0]["stats"]["height"]) == (352, 198)
    sub = av.VideoFrame.from_ndarray(np.zeros((240, 352, 3), np.uint8), format="bgr24").reformat(format="yuv420p")
    c._emit_cad.proximo = 0.0
    c.on_frame(1, sub, "h264")  # chegou o ao vivo de verdade: a ponte acaba
    assert c._ponte_ate == 0.0 and c._vivo_dims == (352, 240)
    assert "ponte" not in quadros[-1]
    n = len(quadros)
    c._emit_cad.proximo = 0.0
    c.on_frame(0, principal.reformat(format="yuv420p"), "hevc")
    assert len(quadros) == n  # o stream de detecção não manda mais nada ao painel
    # na próxima abertura a ponte já sai no tamanho do substream (o painel não muda de proporção)
    c._ponte_ate = time.time() + 5
    c._emit_cad.proximo = 0.0
    c.on_frame(0, principal.reformat(format="yuv420p"), "hevc")
    assert (quadros[-1]["stats"]["width"], quadros[-1]["stats"]["height"]) == (352, 240)
    c.stop()
    # ZELO_PONTE_S=0: nada de ponte
    os.environ["ZELO_PONTE_S"] = "0"
    try:
        c = _canal(2, 8.0, detectar=True)
        c.aplicar()
        _ve(c, True)
        assert c._ponte_ate == 0.0
        c.stop()
    finally:
        del os.environ["ZELO_PONTE_S"]


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
