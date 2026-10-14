"""Ao vivo econômico de câmera HEVC: recodificação em H.264 (recodifica.py) e o encaixe no Canal.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_recodifica.py
"""

import os

for k in list(os.environ):
    if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_ARQUIVO_", "ZELO_BUSCA_", "ZELO_VIVO_", "ZELO_ECON_")):
        del os.environ[k]
os.environ.update(
    DVR_HOST="10.9.9.9", DVR_USER="admin", DVR_PASSWORD="x", DVR_CHANNELS="4", ZELO_VIDEO_FONTE="hibrido",
    ZELO_RTSP_5="rtsp://admin:s@10.8.8.8:8554/sub", ZELO_MOVIMENTO="0",
)  # fmt: skip

import av  # noqa: E402
import numpy as np  # noqa: E402

from zelo_detector import camera, recodifica  # noqa: E402
from zelo_detector.camera import Canal, ChannelState, _codec_h264  # noqa: E402
from zelo_detector.config import load_config  # noqa: E402
from zelo_detector.recodifica import Recodificador  # noqa: E402

pacotes: list[tuple[dict, bytes]] = []
recados: list[dict] = []
camera.emit = recados.append
camera.emit_quadro = lambda cab, dados: pacotes.append((cab, dados))
relogio = [5000.0]
camera.time.time = lambda: relogio[0]  # os quadros chegam no ritmo da câmera (12 por segundo)


def _chega(c: Canal, k: int) -> None:
    relogio[0] += 1 / 12
    c.on_frame(c.display_sub, _quadro(k, 640, 360), "hevc")


def _quadro(k: int, larg: int = 640, alt: int = 720) -> av.VideoFrame:
    img = np.zeros((alt, larg, 3), np.uint8)
    img[:, :, 1] = 60
    x = (k * 7) % (larg - 80)
    img[100:260, x : x + 80] = 220  # algo que anda: os quadros do meio não saem vazios
    return av.VideoFrame.from_ndarray(img, format="bgr24").reformat(format="yuv420p")


def _tem_sps(dados: bytes) -> bool:
    i = dados.find(b"\x00\x00\x01")
    while i >= 0 and i + 4 <= len(dados):
        if dados[i + 3] & 0x1F == 7:
            return True
        i = dados.find(b"\x00\x00\x01", i + 3)
    return False


def test_quadro_chave_no_comeco_a_cada_2_s_e_quando_pedem():
    r = Recodificador(352, 27)
    saida = []
    for k in range(60):  # 5 s a 12 quadros/s
        if k == 30:
            r.pede_chave()  # um painel entrou aos 2,5 s
        saida += [(k, d, c) for d, c in r.codifica(_quadro(k), 1000 + k / 12)]
    assert (r.largura, r.altura) == (352, 396)
    assert len(saida) == 60  # um pacote por quadro, sem atraso (zerolatency, sem quadros B)
    chaves = [k for k, _, c in saida if c]
    assert chaves == [0, 24, 30, 54], chaves  # 0 s, 2 s, o pedido, e 2 s depois dele
    for _, d, c in saida:
        assert d.startswith((b"\x00\x00\x00\x01", b"\x00\x00\x01"))  # códigos de início
        assert _tem_sps(d) == c  # SPS/PPS junto de cada quadro-chave, como o DVR manda
    assert _codec_h264(None, saida[0][1]).startswith("avc1.")
    # o que sai é decodificável do 1º quadro-chave em diante, no tamanho do ao vivo
    dec = av.CodecContext.create("h264", "r")
    vistos = [f for _, d, _ in saida for f in dec.decode(av.Packet(d))]
    assert len(vistos) == 60 and (vistos[0].width, vistos[0].height) == (352, 396)
    # pedidos seguidos não viram um quadro-chave por pedido
    r2 = Recodificador(352, 27)
    n = 0
    for k in range(12):
        r2.pede_chave()
        n += sum(c for _, c in r2.codifica(_quadro(k), 2000 + k / 12))
    assert n == 2  # o do começo e um 0,5 s depois


def test_intervalo_maior_e_pedido_na_perda():
    # ZELO_ECON_CHAVE_S=6 (14/10): quadro-chave a cada 6 s pelo relógio; o pedido (painel que entra
    # ou pacote descartado no gateway) continua saindo na hora, no máximo 1 a cada 0,5 s.
    r = Recodificador(352, 27, 6.0)
    chaves = []
    for k in range(12 * 13):  # 13 s a 12 quadros/s
        if k == 40:
            r.pede_chave()  # o gateway descartou um pacote aos 3,3 s
        chaves += [k for _, c in r.codifica(_quadro(k), 3000 + k / 12) if c]
    assert chaves == [0, 40, 112], chaves  # 0 s, o pedido, e 6 s depois dele
    os.environ["ZELO_ECON_CHAVE_S"] = "6"
    try:
        assert load_config().econ_chave_s == 6.0
    finally:
        del os.environ["ZELO_ECON_CHAVE_S"]


def test_tamanho_par_e_camera_que_muda_de_resolucao():
    r = Recodificador(352, 27)
    r.codifica(_quadro(0, 800, 448), 1.0)
    assert (r.largura, r.altura) == (352, 198)
    _, chave = r.codifica(_quadro(1, 640, 360), 1.1)[0]
    assert chave and (r.largura, r.altura) == (352, 198)  # resolução nova: recomeça com chave
    r = Recodificador(352, 27)
    r.codifica(_quadro(0, 321, 241), 1.0)  # menor que o alvo e ímpar: não amplia, arredonda
    assert (r.largura, r.altura) == (320, 240)


def _canal_hevc() -> Canal:
    pacotes.clear()
    recados.clear()

    class _Modelo:
        name, device, em_ir = "falso", "CPU", False

    c = Canal(load_config(), 5, _Modelo(), ChannelState(detectar=False))  # type: ignore[arg-type]
    c.marca_h264(False)  # o stream abriu e não é H.264
    return c


def test_canal_hevc_no_economico_manda_h264_e_nao_jpeg():
    c = _canal_hevc()
    assert not c.sem_h264 and recados == []  # o gateway nem fica sabendo: serve o econômico
    c.state.h264 = True
    for k in range(30):
        _chega(c, k)
    tipos = [cab["type"] for cab, _ in pacotes]
    assert tipos.count("video") >= 20 and "frame" not in tipos
    assert pacotes[0][0]["key"] and pacotes[0][0]["codec"].startswith("avc1.")
    assert pacotes[0][0]["stats"]["width"] == 352 and pacotes[0][0]["stats"]["height"] == 198
    # painel normal junto: recebe o JPEG de sempre, o econômico continua no H.264
    pacotes.clear()
    c.state.assistindo = True
    for k in range(10):
        _chega(c, k)
    tipos = [cab["type"] for cab, _ in pacotes]
    assert "frame" in tipos and "video" in tipos
    # saiu o último econômico: o codificador é solto (parado custa zero)
    c.state.h264 = False
    _chega(c, 0)
    assert c._recod is None


def test_codificador_que_falha_volta_ao_jpeg():
    c = _canal_hevc()
    c.state.h264 = True

    class _Quebrado:
        def __init__(self, *a) -> None:
            pass

        def codifica(self, *a):
            raise RuntimeError("sem codificador")

    original, camera.Recodificador = camera.Recodificador, _Quebrado
    try:
        for k in range(40):
            _chega(c, k)
    finally:
        camera.Recodificador = original
    assert c.sem_h264 and {"type": "semH264", "channel": 5, "sem": True} in recados
    assert [cab["type"] for cab, _ in pacotes][-1] == "frame"  # o JPEG econômico de antes


def test_desligado_pelo_env_fica_como_antes():
    os.environ["ZELO_ECON_RECODIFICA"] = "0"
    try:
        c = _canal_hevc()
        assert c.sem_h264 and recados == [{"type": "semH264", "channel": 5, "sem": True}]
    finally:
        del os.environ["ZELO_ECON_RECODIFICA"]


if __name__ == "__main__":
    assert recodifica.CHAVE_S == 2.0
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
