"""Busca de câmera que mudou de endereço (busca.py). Sem câmera: uma câmera RTSP de mentira,
com senha, num endereço de laço; a "rede" da busca é 127.0.0.0/29.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_busca.py
"""

import hashlib
import json
import os
import re
import socket
import tempfile
import threading
import time
from pathlib import Path

from zelo_detector import busca, config

SENHA = "s3nh@-da-camera"
BASE = {"DVR_HOST": "10.9.9.9", "DVR_USER": "admin", "DVR_PASSWORD": "x", "DVR_CHANNELS": "4", "ZELO_VIDEO_FONTE": "hibrido"}


def _md5(s: str) -> str:
    return hashlib.md5(s.encode()).hexdigest()


class CameraFalsa(threading.Thread):
    """Responde DESCRIBE como a câmera da chácara: Digest primeiro, caminho depois."""

    def __init__(self, host: str, caminhos: tuple[str, ...] = ("/main", "/sub"), senha: str = SENHA, porta: int = 0) -> None:
        super().__init__(daemon=True)
        self.s = socket.socket()
        self.s.bind((host, porta))
        self.s.listen(16)
        self.host, self.porta = host, self.s.getsockname()[1]
        self.caminhos, self.senha = caminhos, senha
        self.start()

    def run(self) -> None:
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            threading.Thread(target=self._atende, args=(c,), daemon=True).start()

    def _atende(self, c: socket.socket) -> None:
        with c:
            c.settimeout(3)
            try:
                while True:
                    dados = b""
                    while b"\r\n\r\n" not in dados:
                        parte = c.recv(4096)
                        if not parte:
                            return
                        dados += parte
                    txt = dados.decode()
                    cseq = re.search(r"CSeq: (\d+)", txt).group(1)
                    uri = txt.split(" ")[1]
                    m = re.search(r'response="([0-9a-f]+)"', txt)
                    certo = _md5(f"{_md5(f'admin:cam:{self.senha}')}:abc123:{_md5(f'DESCRIBE:{uri}')}")
                    if not m or m.group(1) != certo:
                        c.sendall(f'RTSP/1.0 401 Unauthorized\r\nCSeq: {cseq}\r\nWWW-Authenticate: Digest realm="cam", nonce="abc123"\r\n\r\n'.encode())
                    elif not uri.endswith(self.caminhos):
                        c.sendall(f"RTSP/1.0 404 Stream Not Found\r\nCSeq: {cseq}\r\n\r\n".encode())
                    else:
                        sdp = "v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n"
                        c.sendall(f"RTSP/1.0 200 OK\r\nCSeq: {cseq}\r\nContent-Length: {len(sdp)}\r\n\r\n{sdp}".encode())
            except (OSError, AttributeError):
                return

    def fecha(self) -> None:
        self.s.close()


def _cfg(pasta: str, **extra: str) -> config.Config:
    for k in list(os.environ):
        if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_ARQUIVO_", "ZELO_BUSCA_", "ZELO_MAC_")):
            del os.environ[k]
    os.environ.update(BASE | {"ZELO_DADOS": pasta} | extra)
    return config.load_config()


def _url(host: str, porta: int, caminho: str = "/main", senha: str = SENHA) -> str:
    return f"rtsp://admin:{senha.replace('@', '%40')}@{host}:{porta}{caminho}"


def _espera(eventos: list[dict], estado: str, prazo: float = 15.0) -> dict:
    fim = time.time() + prazo
    while time.time() < fim:
        for e in eventos:
            if e["estado"] == estado:
                return e
        time.sleep(0.05)
    raise AssertionError(f"sem '{estado}' em {eventos}")


def test_faixa_e_limitada_a_256_enderecos():
    assert len(busca.candidatos("10.0.0.0/24")) == 254
    assert busca.candidatos("10.0.0.137/32") == ["10.0.0.137"]
    assert len(busca.candidatos("fd7a:115c:a1e0:b1a:0:2:a00:0/120")) == 255
    for grande in ("10.0.0.0/23", "fd7a:115c:a1e0:b1a:0:2:a00:0/112"):
        try:
            busca.candidatos(grande)
        except ValueError:
            continue
        raise AssertionError(f"{grande} devia ser recusada")


def test_troca_de_endereco_mantem_senha_porta_e_caminho():
    u = "rtsp://admin:a%40b@10.0.0.137:8554/main?x=1"
    assert config.troca_host(u, "10.0.0.140") == "rtsp://admin:a%40b@10.0.0.140:8554/main?x=1"
    assert config.troca_host(u, "fd7a::89") == "rtsp://admin:a%40b@[fd7a::89]:8554/main?x=1"
    assert config.troca_host("rtsp://10.0.0.137/v", "10.0.0.9") == "rtsp://10.0.0.9/v"


def test_reconhece_a_camera_pela_senha_e_pelo_caminho():
    cam = CameraFalsa("127.0.0.1")
    try:
        assert busca.responde(_url("127.0.0.1", cam.porta))
        assert not busca.responde(_url("127.0.0.1", cam.porta, senha="errada"))
        assert not busca.responde(_url("127.0.0.1", cam.porta, "/profile0"))  # 404: não é ela
        assert not busca.responde(_url("127.0.0.2", cam.porta), prazo=0.5)  # ninguém lá
    finally:
        cam.fecha()


def test_acha_no_novo_endereco_troca_e_guarda():
    cam = CameraFalsa("127.0.0.5")
    # outro aparelho da rede com a mesma porta aberta e outra senha: não é ela
    outra = CameraFalsa("127.0.0.3", senha="de-outro-dono", porta=cam.porta)
    with tempfile.TemporaryDirectory() as pasta:
        try:
            c = _cfg(pasta, ZELO_RTSP_5=f"{_url('127.0.0.2', cam.porta)}|{_url('127.0.0.2', cam.porta, '/sub')}", ZELO_BUSCA_5="127.0.0.0/29")
            assert c.busca == {5: "127.0.0.0/29"} and not c.enderecos
            eventos: list[dict] = []
            b = busca.Buscador(c, eventos.append, config.arquivo_enderecos())
            assert b.pede(5, manual=True)
            assert _espera(eventos, "achou")["endereco"] == "127.0.0.5"
            assert eventos[0]["estado"] == "procurando"
            # as duas URLs passam a usar o endereço novo, com a mesma senha e caminho
            assert c.rtsp_url(5, 0) == _url("127.0.0.5", cam.porta) and c.rtsp_url(5, 1) == _url("127.0.0.5", cam.porta, "/sub")
            assert json.loads(Path(pasta, ".zelo-enderecos.json").read_text()) == {"5": "127.0.0.5"}
            assert SENHA not in Path(pasta, ".zelo-enderecos.json").read_text()
            # ao reiniciar, o endereço guardado vale; as câmeras do DVR não mudam
            c2 = _cfg(pasta, ZELO_RTSP_5=_url("127.0.0.2", cam.porta), ZELO_BUSCA_5="127.0.0.0/29")
            assert c2.enderecos == {5: "127.0.0.5"} and "127.0.0.5" in c2.rtsp_url(5, 0)
            assert "10.9.9.9" in c2.rtsp_url(1, 0)
            # procurar de novo com ela no lugar: "igual", nada muda
            eventos.clear()
            assert b.pede(5, manual=True)
            assert _espera(eventos, "igual")["endereco"] == "127.0.0.5"
            # endereço guardado fora da faixa (faixa mudou no .env) é ignorado
            c3 = _cfg(pasta, ZELO_RTSP_5=_url("127.0.0.2", cam.porta), ZELO_BUSCA_5="127.0.1.0/29")
            assert not c3.enderecos
        finally:
            cam.fecha()
            outra.fecha()


def test_nao_acha_duas_iguais_e_intervalo_da_automatica():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main", ZELO_BUSCA_5="127.0.0.0/29")
        eventos: list[dict] = []
        b = busca.Buscador(c, eventos.append, None)
        b._procura = lambda url, faixa, mac="": []
        assert b.pede(5, agora=1000.0)
        _espera(eventos, "nao_achou")
        assert not c.enderecos
        time.sleep(0.1)
        assert not b.pede(5, agora=1000.0 + busca.AUTO_CADA_S - 1)  # automática: cedo demais
        assert b.pede(5, manual=True, agora=1001.0)  # o botão não espera
        time.sleep(0.2)
        assert b.pede(5, agora=1000.0 + busca.AUTO_CADA_S + 1)
        time.sleep(0.2)
        eventos.clear()
        b._procura = lambda url, faixa, mac="": ["127.0.0.4", "127.0.0.6"]
        assert b.pede(5, manual=True)
        assert _espera(eventos, "varias")["quantas"] == 2 and not c.enderecos  # não escolhe no escuro
        # uma busca de cada vez por câmera
        solta = threading.Event()
        b._procura = lambda url, faixa, mac="": solta.wait(5) and []
        time.sleep(0.1)
        assert b.pede(5, manual=True) and not b.pede(5, manual=True)
        solta.set()


def test_so_camera_com_faixa_tem_busca():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main")
        b = busca.Buscador(c, lambda e: None, None)
        assert not b.tem(5) and not b.pede(5, manual=True) and not b.pede(1, manual=True)
        # faixa grande demais ou em câmera do DVR não vale
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main", ZELO_BUSCA_5="10.0.0.0/16", ZELO_BUSCA_1="10.0.0.0/24")
        assert not c.busca
        assert busca.pede(5) is False  # sem buscador ligado, o stream não faz nada


def test_mac_le_qualquer_formato_e_ignora_lixo():
    assert config.normaliza_mac("7C:AA:DE:0B:17:A5") == "7caade0b17a5"
    assert config.normaliza_mac(" 7c-aa-de-0b-17-a5 ") == "7caade0b17a5"
    assert config.normaliza_mac("7caade0b17a5") == "7caade0b17a5"
    for lixo in ("", "7C:AA:DE:0B:17", "sem mac nenhum", "ZZ:AA:DE:0B:17:A5"):
        assert config.normaliza_mac(lixo) == ""


def test_tabela_arp_le_as_duas_formas_e_pula_difusao():
    saida = chr(10).join(
        [
            "Interface: 192.168.1.102 --- 0x5",
            "  Endereco IP           Endereco fisico       Tipo",
            "  192.168.1.68          7c-aa-de-0b-17-a5     dinamico",
            "  192.168.1.255         ff-ff-ff-ff-ff-ff     estatico",
            "? (192.168.1.10) at 48:9a:5b:cb:cc:1a [ether] on eth0",
            "  linha sem nada",
        ]
    )

    class _Saida:
        stdout = saida

    antes = busca.subprocess.run
    busca.subprocess.run = lambda *a, **k: _Saida()
    try:
        tabela = busca.vizinhos()
    finally:
        busca.subprocess.run = antes
    # a difusao (ff:ff:...) fica de fora: nao e camera nenhuma
    assert tabela == {"192.168.1.68": "7caade0b17a5", "192.168.1.10": "489a5bcbcc1a"}


def test_mesma_camera_em_dois_enderecos_nao_vira_varias():
    """A Recanto atendia no .10 e no .104 ao mesmo tempo (23/10): e um aparelho so, e a busca
    precisa escolher em vez de desistir. Duas CAMERAS diferentes continuam parando a troca."""
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main", ZELO_BUSCA_5="127.0.0.0/29")
        eventos: list[dict] = []
        b = busca.Buscador(c, eventos.append, None)
        b._procura = lambda url, faixa, mac="": ["127.0.0.4", "127.0.0.6"]
        antes = busca.vizinhos
        busca.vizinhos = lambda: {"127.0.0.4": "aa" * 6, "127.0.0.6": "aa" * 6}
        try:
            assert b.pede(5, manual=True)
            assert _espera(eventos, "achou")["endereco"] == "127.0.0.4"
            assert c.enderecos == {5: "127.0.0.4"}
            # placas diferentes: sao duas cameras, e ai nao escolhe no escuro
            eventos.clear()
            c.enderecos.clear()
            busca.vizinhos = lambda: {"127.0.0.4": "aa" * 6, "127.0.0.6": "bb" * 6}
            assert b.pede(5, manual=True)
            assert _espera(eventos, "varias")["quantas"] == 2 and not c.enderecos
        finally:
            busca.vizinhos = antes


def test_mac_no_env_separa_duas_cameras_de_mesma_senha():
    """Duas cameras iguais na mesma rede (mesma senha, mesmo caminho): sem ZELO_MAC_<n> a busca
    acha as duas e nao troca; com a placa dela, acha so a dela."""
    cam = CameraFalsa("127.0.0.5")
    gemea = CameraFalsa("127.0.0.6", porta=cam.porta)  # mesma senha e mesmo caminho
    with tempfile.TemporaryDirectory() as pasta:
        try:
            url = _url("127.0.0.2", cam.porta)
            c = _cfg(pasta, ZELO_RTSP_5=url, ZELO_BUSCA_5="127.0.0.0/29")
            assert not c.macs
            assert sorted(busca.procura(url, "127.0.0.0/29")) == ["127.0.0.5", "127.0.0.6"]
            antes = busca.vizinhos
            busca.vizinhos = lambda: {"127.0.0.5": "7caade0b17a5", "127.0.0.6": "489a5bcbcc1a"}
            try:
                assert busca.procura(url, "127.0.0.0/29", mac="7caade0b17a5") == ["127.0.0.5"]
                # placa que nao aparece na tabela: cai no teste de video, como antes
                assert sorted(busca.procura(url, "127.0.0.0/29", mac="cc" * 6)) == ["127.0.0.5", "127.0.0.6"]
            finally:
                busca.vizinhos = antes
            c2 = _cfg(pasta, ZELO_RTSP_5=url, ZELO_BUSCA_5="127.0.0.0/29", ZELO_MAC_5="7C:AA:DE:0B:17:A5")
            assert c2.macs == {5: "7caade0b17a5"}
        finally:
            cam.fecha()
            gemea.fecha()


def test_chave_de_procurar_sozinho_nao_atrapalha_o_botao():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main", ZELO_BUSCA_5="127.0.0.0/29",
                 ZELO_RTSP_6="rtsp://admin:x@127.0.0.3:9/main", ZELO_BUSCA_6="127.0.0.0/29")
        eventos: list[dict] = []
        b = busca.Buscador(c, eventos.append, None)
        b._procura = lambda url, faixa, mac="": []
        assert b.define_auto(False) and not b.define_auto(False)
        assert not b.pede(5)  # sozinha: desligada
        assert b.pede(5, manual=True)  # o botao e o terminal continuam valendo
        time.sleep(0.2)
        assert b.define_auto(True)
        assert b.pede(5, agora=9e9)
        time.sleep(0.2)
        # "todas" procura so quem tem faixa
        assert b.pede_todas(manual=True) == 2


def test_atalho_pela_tabela_arp_nao_varre_a_rede():
    """Com a placa conhecida e ja na tabela da maquina, achar a camera custa um DESCRIBE — nao
    254 conexoes. Se algum dia a varredura voltar a rodar nesse caso, este teste quebra."""
    cam = CameraFalsa("127.0.0.5")
    try:
        url = _url("127.0.0.2", cam.porta)
        antes_viz, antes_porta = busca.vizinhos, busca._porta_aberta

        def _proibido(*a, **k):
            raise AssertionError("varreu a rede tendo a camera na tabela ARP")

        busca.vizinhos = lambda: {"127.0.0.5": "7caade0b17a5"}
        busca._porta_aberta = _proibido
        try:
            assert busca.procura(url, "127.0.0.0/29", mac="7caade0b17a5") == ["127.0.0.5"]
        finally:
            busca.vizinhos, busca._porta_aberta = antes_viz, antes_porta
        # placa conhecida mas a camera nao esta mais la: cai na varredura e acha mesmo assim
        busca.vizinhos = lambda: {"127.0.0.4": "7caade0b17a5"}
        try:
            assert busca.procura(url, "127.0.0.0/29", mac="7caade0b17a5") == ["127.0.0.5"]
        finally:
            busca.vizinhos = antes_viz
    finally:
        cam.fecha()


def test_endereco_achado_vira_o_padrao_e_apaga_a_escolha_da_sonda():
    """A sonda de rede (rede.py) escolhe entre os enderecos do .env e tem a ultima palavra no
    rtsp_url. Depois de a busca achar a camera, a escolha velha nao pode ganhar dela — e o
    endereco novo precisa entrar na lista que a sonda usa, senao ela devolve o antigo."""
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(pasta, ZELO_RTSP_5="rtsp://admin:x@127.0.0.2:9/main", ZELO_BUSCA_5="127.0.0.0/29",
                 ZELO_HOSTS_5="127.0.0.2,127.0.0.3")
        c.escolhidos[5] = "127.0.0.3"  # a sonda tinha escolhido o outro endereco do .env
        b = busca.Buscador(c, lambda e: None, None)
        b.define(5, "127.0.0.5")
        assert not c.escolhidos and c.enderecos == {5: "127.0.0.5"}
        assert "127.0.0.5" in c.rtsp_url(5, 0)
        # a sonda passa a ver o endereco achado em primeiro lugar (e o padrao dela)
        assert c.hosts_camera(5) == ("127.0.0.5", "127.0.0.2", "127.0.0.3")
        # de volta ao endereco do .env: some o remendo e tudo volta ao normal
        b.define(5, "127.0.0.2")
        assert not c.enderecos and c.hosts_camera(5) == ("127.0.0.2", "127.0.0.3")


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
