"""Rede das câmeras: Local, Externa ou Automático (zelo_detector/rede.py). Sem câmera nem rede.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_rede.py

O que estes testes seguram:
  - a escolha do endereço por modo, inclusive o caso que mais importa — o dono aperta "Local"
    DO CELULAR, estando na rua, e o computador do Zelo também não está na rede das câmeras:
    nenhuma câmera pode cair por causa disso;
  - o endereço escolhido vira URL de verdade (DVR e câmera de endereço próprio);
  - a lista de endereços do .env (DVR_HOST com dois IPs: o DVR alterna .30/.31 por DHCP);
  - o arquivo de escolha não derruba nada quando está ilegível, e nunca ressuscita endereço
    que saiu do .env.
"""

import contextlib
import io
import json
import os
import tempfile
import time
from pathlib import Path

from zelo_detector import config, rede

BASE = {"DVR_HOST": "10.0.0.31,10.0.0.30", "DVR_USER": "admin", "DVR_PASSWORD": "s3nh@", "DVR_CHANNELS": "2"}


def _cfg(**extra: str) -> config.Config:
    for k in list(os.environ):
        if k.startswith(("ZELO_RTSP_", "ZELO_CAMERA_", "ZELO_HOSTS_", "ZELO_BUSCA_", "ZELO_REDE")):
            del os.environ[k]
    os.environ.update(BASE | extra)
    return config.load_config()


def _r(host: str, caminho: str, ms: float = 10.0, vivo: bool = True, desvio: bool = False) -> rede.Resposta:
    return rede.Resposta(host, vivo, caminho, ms, desvio)


def _parada(r: rede.Rede, prazo: float = 5.0) -> None:
    """Espera as sondas em andamento acabarem (elas rodam em thread)."""
    fim = time.time() + prazo
    while r._rodando and time.time() < fim:
        time.sleep(0.005)
    assert not r._rodando, "sonda não terminou"


# ── lista de endereços ────────────────────────────────────────────────────────────────────
def test_lista_hosts_aceita_virgula_ponto_e_virgula_e_espaco():
    assert config._lista_hosts("10.0.0.31, 10.0.0.30") == ("10.0.0.31", "10.0.0.30")
    assert config._lista_hosts("a;b c") == ("a", "b", "c")
    assert config._lista_hosts(" 10.0.0.31 ") == ("10.0.0.31",)
    assert config._lista_hosts("x,x,y") == ("x", "y")  # sem repetir
    assert config._lista_hosts("") == ()


def test_um_endereco_so_continua_como_antes():
    c = _cfg(DVR_HOST="10.0.0.30")
    assert c.host == "10.0.0.30"
    assert c.hosts_camera(1) == ("10.0.0.30",)
    assert "10.0.0.30:554" in c.rtsp_url(1, 0)


def test_dvr_com_dois_enderecos():
    c = _cfg()
    assert c.host == "10.0.0.31"  # o 1º é o padrão de quem não sondou ainda
    assert c.hosts_camera(2) == ("10.0.0.31", "10.0.0.30")


def test_camera_propria_junta_o_endereco_da_url_com_zelo_hosts():
    c = _cfg(ZELO_RTSP_2="rtsp://u:p@192.168.1.104:554/x", ZELO_HOSTS_2="10.0.0.77")
    assert c.hosts_camera(2) == ("192.168.1.104", "10.0.0.77")


def test_modo_do_env_e_o_lixo_vira_automatico():
    assert _cfg(ZELO_REDE="local").rede_modo == "local"
    assert _cfg(ZELO_REDE="seila").rede_modo == "automatico"
    assert _cfg().rede_modo == "automatico"


# ── escolha por modo ──────────────────────────────────────────────────────────────────────
def test_automatico_prefere_o_caminho_direto():
    assert rede.escolhe("automatico", [_r("A", "tailscale", 5), _r("B", "direto", 40)]).host == "B"


def test_automatico_desempata_pelo_mais_rapido():
    assert rede.escolhe("automatico", [_r("A", "tailscale", 50), _r("B", "tailscale", 9)]).host == "B"


def test_local_pega_o_direto_e_externa_pega_o_tailscale():
    opcoes = [_r("A", "tailscale"), _r("B", "direto")]
    assert rede.escolhe("local", opcoes).host == "B"
    assert rede.escolhe("externa", opcoes).host == "A"


def test_local_pedido_de_um_celular_fora_de_casa_nao_derruba_camera():
    """O dono aperta "Local" no celular, na rua, e o computador do Zelo TAMBÉM está fora da
    rede das câmeras: não existe endereço direto. Tem de ficar com o que responde."""
    assert rede.escolhe("local", [_r("A", "tailscale", 30)]).host == "A"


def test_externa_sem_caminho_externo_fica_com_o_direto():
    assert rede.escolhe("externa", [_r("B", "direto")]).host == "B"


def test_endereco_morto_nunca_e_escolhido():
    assert rede.escolhe("automatico", [_r("A", "sem", 4000, vivo=False), _r("B", "tailscale")]).host == "B"
    assert rede.escolhe("local", [_r("A", "sem", 4000, vivo=False)]) is None
    assert rede.escolhe("automatico", []) is None


# ── a escolha vira URL ────────────────────────────────────────────────────────────────────
def test_escolha_troca_o_endereco_na_url_do_dvr():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg()
        r = rede.Rede(c, lambda _m: None, Path(pasta) / "r.json")
        assert "10.0.0.31:554" in c.rtsp_url(1, 0)
        r.define(1, _r("10.0.0.30", "direto"))
        url = c.rtsp_url(1, 0)
        assert "10.0.0.30:554" in url and "channel=1&subtype=0" in url  # só o endereço muda
        assert "10.0.0.31:554" in c.rtsp_url(2, 0)  # e só na câmera sondada
        r.define(1, _r("10.0.0.31", "direto"))  # de volta ao do .env: some a escolha
        assert c.escolhidos == {}


def test_escolha_troca_o_endereco_de_camera_propria():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(ZELO_RTSP_2="rtsp://u:p@192.168.1.104:554/sub", ZELO_HOSTS_2="10.0.0.77")
        rede.Rede(c, lambda _m: None, Path(pasta) / "r.json").define(2, _r("10.0.0.77", "tailscale"))
        url = c.rtsp_url(2, 1)
        assert "10.0.0.77:554" in url and url.endswith("/sub")


def test_senha_nao_sai_na_mensagem_do_painel():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg()
        ditas: list[dict] = []
        r = rede.Rede(c, ditas.append, Path(pasta) / "r.json")
        r.define(1, _r("10.0.0.30", "direto"))
        r.avisa()
        assert "s3nh@" not in json.dumps(ditas)


# ── arquivo ───────────────────────────────────────────────────────────────────────────────
def test_escolha_sobrevive_ao_reinicio():
    with tempfile.TemporaryDirectory() as pasta:
        arq = Path(pasta) / "r.json"
        rede.Rede(_cfg(), lambda _m: None, arq).define(1, _r("10.0.0.30", "direto"))
        c2 = _cfg()
        rede.Rede(c2, lambda _m: None, arq)
        assert c2.escolhidos[1] == "10.0.0.30"
        assert "10.0.0.30:554" in c2.rtsp_url(1, 0)  # sobe já no endereço que funcionava


def test_arquivo_ilegivel_nao_derruba_nada():
    with tempfile.TemporaryDirectory() as pasta:
        arq = Path(pasta) / "r.json"
        arq.write_text("{isto não é json", encoding="utf-8")
        c = _cfg()
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            rede.Rede(c, lambda _m: None, arq)
        assert c.escolhidos == {}
        assert "[rede]" in saida.getvalue()  # catch mudo, nunca: diz o porquê


def test_endereco_que_saiu_do_env_nao_volta():
    with tempfile.TemporaryDirectory() as pasta:
        arq = Path(pasta) / "r.json"
        arq.write_text(json.dumps({"modo": "local", "hosts": {"1": "10.9.9.9", "x": "10.0.0.30"}}), encoding="utf-8")
        c = _cfg()
        rede.Rede(c, lambda _m: None, arq)
        assert c.escolhidos == {}  # o .env manda


def test_sem_arquivo_funciona_igual():
    c = _cfg()
    r = rede.Rede(c, lambda _m: None, None)
    r.define(1, _r("10.0.0.30", "direto"))
    assert c.escolhidos[1] == "10.0.0.30"


# ── sonda e modo ──────────────────────────────────────────────────────────────────────────
def test_sonda_so_roda_uma_por_camera_e_respeita_o_intervalo():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg()
        r = rede.Rede(c, lambda _m: None, Path(pasta) / "r.json")
        vistos: list[str] = []

        def falsa(url: str, host: str, prazo: float = 4.0, so_caminho: bool = False) -> rede.Resposta:
            vistos.append(host)
            return _r(host, "direto" if host.endswith(".30") else "tailscale")

        r._sonda = falsa
        assert r.pede(1, agora=1000.0) is True
        assert r.pede(1, agora=1001.0) is False  # a de 1 s atrás ainda vale
        _parada(r)
        assert r.pede(1, manual=True, agora=1001.0) is True  # o botão do painel passa
        _parada(r)
        assert r.pede(1, agora=1000.0 + rede.AUTO_CADA_S + 1) is True
        _parada(r)
        assert sorted(set(vistos)) == ["10.0.0.30", "10.0.0.31"]
        assert c.escolhidos[1] == "10.0.0.30"  # automático preferiu o caminho direto


def test_sonda_que_estoura_nao_derruba_o_detector():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg()
        r = rede.Rede(c, lambda _m: None, Path(pasta) / "r.json")

        def explode(url: str, host: str, prazo: float = 4.0, so_caminho: bool = False) -> rede.Resposta:
            raise OSError("rede sumiu")

        r._sonda = explode
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            r._roda(1)
        assert "[rede]" in saida.getvalue()
        assert c.escolhidos == {}  # nada muda quando a sonda falha


def test_trocar_de_modo():
    with tempfile.TemporaryDirectory() as pasta:
        r = rede.Rede(_cfg(), lambda _m: None, Path(pasta) / "r.json")
        assert r.modo == "automatico"
        assert r.define_modo("local") is True
        assert r.define_modo("local") is False  # já era
        assert r.define_modo("qualquer") is False and r.define_modo(None) is False
        assert r.modo == "local"


def test_estado_para_o_painel():
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg()
        r = rede.Rede(c, lambda _m: None, Path(pasta) / "r.json")
        r.define(1, _r("10.0.0.30", "tailscale", 12.0, desvio=True))
        est = r.estado()
        cam = {x["channel"]: x for x in est["cameras"]}
        assert cam[1]["host"] == "10.0.0.30" and cam[1]["caminho"] == "tailscale"
        assert cam[1]["desvio"] is True and cam[1]["candidatos"] == 2 and cam[1]["ms"] == 12
        assert est["modo"] == "automatico" and len(est["cameras"]) == 2
        assert "sondando" not in est  # sem sonda rodando, nem aparece


def test_camera_que_nao_existe_nao_sonda():
    with tempfile.TemporaryDirectory() as pasta:
        r = rede.Rede(_cfg(), lambda _m: None, Path(pasta) / "r.json")
        assert r.pede(9) is False
        assert rede.pede(1) is False  # sem rede ligada, o stream não faz nada


# ── caminho ───────────────────────────────────────────────────────────────────────────────
def test_reconhece_o_endereco_do_tailscale():
    assert rede.e_tunel("100.64.135.122") is True
    assert rede.e_tunel("100.127.255.255") is True
    assert rede.e_tunel("100.128.0.1") is False  # já fora da faixa do CGNAT
    assert rede.e_tunel("192.168.1.151") is False
    assert rede.e_tunel("10.0.0.31") is False
    assert rede.e_tunel("nome-que-nao-e-ip") is False


def test_fontes_locais_nao_incluem_tailscale_nem_loopback():
    for ip in rede.fontes_locais():
        assert not rede.e_tunel(ip)
        assert not ip.startswith(("127.", "169.254."))


def test_camera_de_um_endereco_so_nao_abre_rtsp():
    """Nao ha o que escolher: olhar a porta basta, e camera pequena (a CareCam da chacara)
    nao leva sessao RTSP a mais por uma informacao que o Zelo ja tem."""
    with tempfile.TemporaryDirectory() as pasta:
        c = _cfg(ZELO_RTSP_2="rtsp://u:p@192.168.1.104:554/sub")  # camera 2: um endereco so
        r = rede.Rede(c, lambda _m: None, Path(pasta) / "r.json")
        pedidos: list[tuple[str, bool]] = []

        def falsa(url: str, host: str, prazo: float = 4.0, so_caminho: bool = False) -> rede.Resposta:
            pedidos.append((host, so_caminho))
            return _r(host, "tailscale")

        r._sonda = falsa
        r.pede(2, manual=True)
        _parada(r)
        assert pedidos == [("192.168.1.104", True)], "um endereco so = sem RTSP"
        pedidos.clear()
        r.pede(1, manual=True)  # canal do DVR: dois enderecos, aí sim pergunta o video
        _parada(r)
        assert [p[1] for p in pedidos] == [False, False]


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_") and callable(f):
            f()
            print("ok", nome)
