"""Câmeras de endereço próprio (ZELO_RTSP_<n>) e a senha fora dos logs. Sem câmera nem modelo.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_config.py
"""

import os

from zelo_detector import config

SENHA_DVR = "dvr-S3nh@"
BASE = {"DVR_HOST": "10.9.9.9", "DVR_USER": "admin", "DVR_PASSWORD": SENHA_DVR, "DVR_CHANNELS": "4", "ZELO_VIDEO_FONTE": "hibrido"}


def _cfg(**extra: str) -> config.Config:
    for k in list(os.environ):
        if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_ARQUIVO_")):
            del os.environ[k]
    os.environ.update(BASE | extra)
    return config.load_config()


def test_cameras_do_dvr_ficam_exatamente_como_eram():
    c = _cfg()
    assert c.channels == 4 and not c.urls
    assert c.rtsp_url(3, 0) == f"rtsp://admin:{SENHA_DVR}@10.9.9.9:554/cam/realmonitor?channel=3&subtype=0"
    assert c.rtsp_url(3, 1) == f"rtsp://admin:{SENHA_DVR}@10.9.9.9:554/cam/realmonitor?channel=3&subtype=1"
    # e continuam assim com uma câmera de endereço próprio ao lado
    c = _cfg(ZELO_RTSP_5="rtsp://admin:outra%40S@100.64.1.2:8554/profile0|rtsp://admin:outra%40S@100.64.1.2:8554/profile1")
    assert c.rtsp_url(3, 0).endswith("channel=3&subtype=0") and "10.9.9.9" in c.rtsp_url(3, 0)


def test_camera_de_endereco_proprio_usa_as_duas_urls():
    c = _cfg(
        ZELO_RTSP_5="rtsp://admin:outra%40S@100.64.1.2:8554/profile0|rtsp://admin:outra%40S@100.64.1.2:8554/profile1",
        ZELO_CAMERA_5="|Chácara",
    )
    assert c.channels == 5 and c.cameras[5][1] == "Chácara"
    assert c.rtsp_url(5, c.detect_sub).endswith("/profile0")  # detecção: a 1ª
    assert c.rtsp_url(5, c.display_sub).endswith("/profile1")  # ao vivo: a 2ª
    uma = _cfg(ZELO_RTSP_5="rtsp://100.64.1.2:8554/unico")
    assert uma.rtsp_url(5, 0) == uma.rtsp_url(5, 1) == "rtsp://100.64.1.2:8554/unico"
    assert uma.cameras[5][1] == "Canal 5"  # sem nome: o padrão


def test_senha_da_camera_propria_nunca_aparece():
    c = _cfg(ZELO_RTSP_5="rtsp://admin:outra%40S@100.64.1.2:8554/profile0|rtsp://admin:outra%40S@100.64.1.2:8554/profile1")
    for sub in (0, 1):
        assert "outra" not in c.safe_rtsp_url(5, sub) and "***" in c.safe_rtsp_url(5, sub)
    erro = f"Erro ao abrir {c.rtsp_url(5, 0)}: senha outra@S recusada; e a do DVR {SENHA_DVR}"
    limpo = c.mascara(erro)
    assert "outra" not in limpo and SENHA_DVR not in limpo
    # URL de terceiro que apareça num erro também sai mascarada
    assert "x1y2" not in c.mascara("rtsp://u:x1y2@host/z falhou")


def test_o_que_nao_e_rtsp_e_ignorado_e_o_teto_e_de_9_cameras():
    c = _cfg(ZELO_RTSP_5="http://100.64.1.2/video", ZELO_RTSP_6="rtsp://100.64.1.2/a")
    assert c.channels == 4 and not c.urls  # a 5 não vale; a 6 fica sem a 5 (numeração contínua)
    muitas = {f"ZELO_RTSP_{n}": f"rtsp://100.64.1.{n}/a" for n in range(5, 14)}
    c = _cfg(**muitas)
    assert c.channels == config.MAX_CAMERAS == 9 and sorted(c.urls) == [5, 6, 7, 8, 9]


def test_mascara_senha_xiongmai_no_caminho():
    c = _cfg(ZELO_RTSP_5="rtsp://192.168.1.9:554/user=admin_password=S3gr3doXM_channel=0_stream=1&onvif=0.sdp?real_stream")
    limpo = c.mascara("falhou " + c.rtsp_url(5, 0))
    # 17/10: o USUÁRIO também sai mascarado (antes ia inteiro para o registro e para medicoes/).
    assert "S3gr3doXM" not in limpo and "password=***" in limpo
    assert "admin" not in limpo and "user=***" in limpo
    # o canal continua identificável no erro (é o que serve para diagnosticar)
    assert "192.168.1.9" in limpo


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
