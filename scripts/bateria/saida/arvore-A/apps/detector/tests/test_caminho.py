"""Sonda de caminho (camera.sonda_caminho e _Stream.run): depois de uma queda o stream só
reabre o RTSP quando a câmera volta a aceitar conexão, e volta a tentar em ≤ 0,3 s.
Sem câmera nem modelo: uma porta local que abre e fecha faz o papel da câmera.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_caminho.py
"""

import os
import socket
import threading
import time

for k in list(os.environ):
    if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_ARQUIVO_", "ZELO_BUSCA_", "ZELO_VIVO_", "ZELO_CAMINHO")):
        del os.environ[k]


def _porta_livre() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


PORTA = _porta_livre()
os.environ.update(
    DVR_HOST="10.9.9.9", DVR_USER="admin", DVR_PASSWORD="x", DVR_CHANNELS="4", ZELO_VIDEO_FONTE="hibrido",
    ZELO_RTSP_5=f"rtsp://admin:s@127.0.0.1:{PORTA}/sub",
)  # fmt: skip

from zelo_detector import camera  # noqa: E402
from zelo_detector.camera import Canal, ChannelState, sonda_caminho  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402


def _escuta(porta: int) -> socket.socket:
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", porta))
    s.listen(16)
    return s


def test_sonda_devolve_na_hora_com_a_camera_no_ar():
    s = _escuta(PORTA)
    try:
        t0 = time.time()
        assert sonda_caminho(("127.0.0.1", PORTA), threading.Event(), 5.0)
        assert time.time() - t0 < 0.5
    finally:
        s.close()


def test_sonda_espera_a_camera_voltar_e_percebe_em_menos_de_um_segundo():
    volta = 1.5
    aberto: list[socket.socket] = []
    threading.Timer(volta, lambda: aberto.append(_escuta(PORTA))).start()
    t0 = time.time()
    assert sonda_caminho(("127.0.0.1", PORTA), threading.Event(), 8.0)
    demora = time.time() - t0
    aberto[0].close()
    assert volta - 0.1 <= demora <= volta + 1.0, demora


def test_sonda_desiste_no_prazo_e_obedece_ao_parar():
    t0 = time.time()
    assert not sonda_caminho(("127.0.0.1", PORTA), threading.Event(), 0.8)
    assert 0.7 <= time.time() - t0 <= 1.6
    parar = threading.Event()
    threading.Timer(0.3, parar.set).start()
    t0 = time.time()
    assert not sonda_caminho(("127.0.0.1", PORTA), parar, 30.0)
    assert time.time() - t0 < 1.0


def test_stream_que_caiu_so_reabre_quando_a_camera_volta():
    cfg = load_config()
    canal = Canal(cfg, 5, None, ChannelState())  # type: ignore[arg-type]
    fases: list[str] = []
    canal.phase = lambda sub, fase, detalhe="": fases.append(fase)  # type: ignore[method-assign]
    st = camera._Stream(canal, 1)
    aberturas: list[float] = []

    def ler() -> None:
        aberturas.append(time.time())
        if len(aberturas) == 1:
            st._transmitiu = True
            raise TimeoutError("caiu")
        st._parar.wait(5)  # a segunda abertura "fica transmitindo" até mandarem parar

    st._ler = ler  # type: ignore[method-assign]
    volta = 2.0
    aberto: list[socket.socket] = []
    threading.Timer(volta, lambda: aberto.append(_escuta(PORTA))).start()
    t0 = time.time()
    st.start()
    while len(aberturas) < 2 and time.time() - t0 < 8:
        time.sleep(0.02)
    st.stop()
    st.join(3)
    aberto[0].close()
    assert len(aberturas) == 2, aberturas  # nenhuma abertura às cegas enquanto a câmera estava fora
    assert volta - 0.1 <= aberturas[1] - t0 <= volta + 1.0, aberturas[1] - t0
    assert "conectando" in fases and fases[0] == "erro"


def test_sonda_desligada_volta_ao_jeito_antigo():
    os.environ["ZELO_CAMINHO_SONDA"] = "0"
    try:
        cfg = load_config()
        assert not cfg.caminho_sonda
        canal = Canal(cfg, 5, None, ChannelState())  # type: ignore[arg-type]
        canal.phase = lambda *a, **k: None  # type: ignore[method-assign]
        st = camera._Stream(canal, 1)
        t0 = time.time()
        assert st._espera_caminho() and time.time() - t0 < 0.1  # não espera nada
    finally:
        del os.environ["ZELO_CAMINHO_SONDA"]



def test_camera_lenta_para_abrir_ganha_mais_prazo_e_volta_ao_normal_quando_transmite():
    os.environ["ZELO_CAMINHO_SONDA"] = "0"  # aqui só interessa o prazo de abrir
    try:
        cfg = load_config()
        canal = Canal(cfg, 5, None, ChannelState())  # type: ignore[arg-type]
        canal.phase = lambda *a, **k: None  # type: ignore[method-assign]
        st = camera._Stream(canal, 1)
        st._abrir_s = 0.2  # prazo curto só para o teste não demorar
        prazos: list[float] = []

        def ler() -> None:
            prazos.append(st._prazos()[0])
            if len(prazos) <= 2:
                time.sleep(st._abrir_s)  # "estoura" o prazo de abrir, sem transmitir
                raise TimeoutError("abrir demorou")
            if len(prazos) == 3:
                st._transmitiu = True  # agora abriu e transmitiu, depois caiu
                raise TimeoutError("caiu")
            st._parar.wait(5)

        st._ler = ler  # type: ignore[method-assign]
        st.start()
        t0 = time.time()
        while len(prazos) < 4 and time.time() - t0 < 15:
            time.sleep(0.02)
        st.stop()
        st.join(3)
        assert prazos[:3] == [0.2, 0.4, 0.8], prazos  # dobra a cada estouro
        assert prazos[3] == camera._PRAZOS_VIVO[0]  # transmitiu: volta aos 8 s
        assert camera._ABRIR_MAX_S < 45  # nunca passa da vigia de stream travado
    finally:
        del os.environ["ZELO_CAMINHO_SONDA"]



def test_pacote_corrompido_e_pulado_e_so_muitos_seguidos_reabrem():
    import av

    cfg = load_config()
    canal = Canal(cfg, 5, None, ChannelState())  # type: ignore[arg-type]
    st = camera._Stream(canal, 1)

    class _Pacote:
        def __init__(self, ruim: bool) -> None:
            self.ruim = ruim

        def decode(self):
            if self.ruim:
                raise av.error.InvalidDataError(1094995529, "Invalid data found when processing input")
            return ["quadro"]

    assert st._decodifica(_Pacote(True)) == []  # um ruim: pula, não derruba
    assert st._decodifica(_Pacote(False)) == ["quadro"] and st._ruins == 0
    for _ in range(camera._RUINS_MAX):
        st._decodifica(_Pacote(True))
    try:
        st._decodifica(_Pacote(True))
        raise AssertionError("devia reabrir com muitos seguidos")
    except av.error.InvalidDataError:
        pass


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
