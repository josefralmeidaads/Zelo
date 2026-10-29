"""Entrada do detector. Um controlador por canal; comandos do painel chegam pelo stdin."""

from __future__ import annotations

import faulthandler
import json
import os
import sys
import threading
import time

from . import busca, perfil, rede
from .camera import Canal, ChannelState, emit
from .config import arquivo_enderecos, arquivo_rede, load_config
from .dianoite import Dia, Seletor, SobDemanda
from .fps import Regente
from .recursos import Recursos
from .model import MODELS_DIR
from .porte import guarda_reguas
from .teto import Teto

# Espelha MAX_DETECCOES do @zelo/protocol: até 6 câmeras × 5 det/s (13/10; eram 4). Quantas
# detectam de fato é o teto escolhido no painel (4, 6 ou automático): ver teto.py.
# O gateway já limita; aqui é a segunda trava, para nunca passar do teto.
# ZELO_MAX_DETECCOES muda o teto nos dois (ex.: 8 câmeras; só com medida).
try:
    MAX_DETECCOES = min(16, max(1, int(os.environ.get("ZELO_MAX_DETECCOES", "") or 6)))
except ValueError:
    MAX_DETECCOES = 6


# Cão de guarda. Em 11/10 o detector ficou parado duas vezes logo depois de subir (uma na
# pilha de teste, uma na produção: 16 min sem vídeo nem detecção) e nada o religou, porque o
# processo continuava vivo. Um stream aberto sempre dá sinal: ou chega pacote, ou a leitura
# estoura o prazo (5–8 s) e ele tenta de novo. Se algum fica VIGIA_S sem sinal — ou se o
# Python inteiro parou e esta thread nem roda —, o temporizador do faulthandler (que não
# depende do Python estar andando) despeja a pilha de todas as threads no registro e encerra
# o processo; o gateway religa o detector em segundos. Custo: uma conta a cada 5 s.
# ZELO_VIGIA_DETECTOR=0 desliga.
VIGIA_S = 45.0
_VIGIA_CADA_S = 5.0
_GUARDA_PORTE_CADA_S = 300.0  # a régua muda devagar; gravar de 5 em 5 min basta


_GRUPO_IGNORAR = {1: "pessoas", 2: "veiculos", 3: "animais"}


def _aplica_video(canais: dict[int, Canal], regente: Regente) -> None:
    """Põe nas câmeras o que o regente decidiu e conta ao gateway (que conta aos painéis)."""
    hz, menor, economia = regente.estado()
    for canal in canais.values():
        canal.define_video(hz, menor, economia)
    emit({"type": "fps", "atual": hz, "menor": menor, "economia": economia})


def _aplica_recursos(canais: dict[int, Canal], recursos: Recursos) -> None:
    """Põe o preset nas câmeras e conta ao gateway (que conta aos painéis)."""
    for canal in canais.values():
        canal.define_preset_econ(recursos.preset)
    emit({"type": "recursos", **recursos.estado()})


def _prioridade(canais: dict[int, Canal], ordem: list[int]) -> list[int]:
    """Ordem em que as escolhidas ganham vaga no teto: primeiro as com zona ligada (uma zona
    pausada pararia de alertar sem ninguém saber), depois as que avisam no celular, depois as
    outras; dentro de cada grupo, a ordem em que foram ligadas. Até 15/10 valia só a ordem: com
    teto 5 e as 6 escolhidas, a Garagem (zona de invasão ligada) seria a pausada."""

    def peso(ch: int) -> int:
        c = canais[ch]
        return 0 if c.tem_zona() else 1 if c.avisa() else 2

    return sorted(ordem, key=peso)  # sorted é estável: mantém a ordem dentro do grupo


def _aplica_teto(canais: dict[int, Canal], teto: Teto, ordem: list[int]) -> None:
    """Detectam `teto.ativas` câmeras escolhidas, pela prioridade (_prioridade); as outras ficam
    pausadas, com o stream de detecção fechado."""
    ativas = set(_prioridade(canais, ordem)[: teto.ativas])
    for ch, canal in canais.items():
        if canal.state.detectar != (ch in ativas):
            canal.state.detectar = ch in ativas
            canal.aplicar()
    emit({"type": "teto", "modo": teto.modo, "ativas": teto.ativas, "pausadas": [c for c in ordem if c not in ativas]})


def _vigia(
    canais: dict[int, Canal],
    limite: float = VIGIA_S,
    arma: bool = True,
    regente: Regente | None = None,
    teto: Teto | None = None,
    ordem: list[int] | None = None,
    recursos: Recursos | None = None,
) -> None:
    guardou = [time.monotonic()]
    while True:
        if teto is not None and ordem is not None:
            lats = [c.state.boxes.infer_ms for c in canais.values() if c.detectando() and c.state.boxes.infer_ms > 0]
            if teto.passo(time.time(), sum(lats) / len(lats) if lats else 0.0, len(ordem)):
                _aplica_teto(canais, teto, ordem)
                print(f"[detector] detecção: {teto.ativas} câmeras ({teto.modo})", file=sys.stderr)
        if regente is not None:
            # Vídeo normal automático: uma conta a cada 5 s, e só com alguém assistindo.
            vendo = sum(1 for c in canais.values() if c.state.assistindo)
            lats = [c.state.boxes.infer_ms for c in canais.values() if c.detectando() and c.state.boxes.infer_ms > 0]
            if regente.passo(time.time(), vendo, sum(lats) / len(lats) if lats else 0.0):
                _aplica_video(canais, regente)
                hz, menor, economia = regente.estado()
                print(
                    f"[detector] vídeo normal: {hz} quadros/s, resolução {'menor' if menor else 'inteira'}"
                    f"{', JPEG mais comprimido' if economia else ''} (painéis perdendo {regente.descarte:.0%})",
                    file=sys.stderr,
                )
        if recursos is not None:
            # Modo de recursos: só roda com alguma câmera recodificando (painel econômico vendo
            # câmera HEVC); sem isso não há preset a ajustar e a conta nem é feita.
            recodificando = any(c.recodificando for c in canais.values())
            if recursos.decide(recodificando):
                _aplica_recursos(canais, recursos)
        if arma and not any(c.travado(time.time(), limite) for c in canais.values()):
            # tudo andando: rearma (cada chamada troca o prazo anterior)
            faulthandler.dump_traceback_later(limite, exit=True, file=sys.stderr)
        # Sinal de vida para o gateway, que tem o cão de guarda dele do lado de fora: se a
        # saída daqui entupir, este envio fica preso, o prazo acima não é rearmado e o
        # processo sai; e se nem isso acontecer, o gateway vê o silêncio e mata o processo.
        emit({"type": "vivo"})
        # Régua de porte (porte.py): guardada de tempos em tempos para a próxima partida já
        # começar com ela — é o que faz o caminhão continuar sendo caminhão à noite, numa câmera
        # por onde só passa caminhão. Um dicionário de 10 números por câmera, a cada 5 min.
        if time.monotonic() - guardou[0] >= _GUARDA_PORTE_CADA_S:
            guardou[0] = time.monotonic()
            guarda_reguas({ch: c.regua_porte() for ch, c in canais.items()})
        time.sleep(_VIGIA_CADA_S)


def _read_commands(
    canais: dict[int, Canal],
    noite: SobDemanda | None,
    regente: Regente | None = None,
    teto: Teto | None = None,
    ordem: list[int] | None = None,
    recursos: Recursos | None = None,
) -> None:
    """Linhas JSON do stdin (do gateway): toggle, modo, detectar, assistir, avisos, zonas e buscar."""
    teto = teto or Teto()
    ordem = [] if ordem is None else ordem
    for line in sys.stdin:
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        tipo = msg.get("type")
        if tipo == "modo":
            if noite is not None:
                noite.define_modo(str(msg.get("modo")))
        elif tipo == "detectar":
            ordem[:] = [c for c in msg.get("channels", []) if c in canais][:MAX_DETECCOES]
            _aplica_teto(canais, teto, ordem)
        elif tipo == "teto":
            teto.define(msg.get("modo"))
            _aplica_teto(canais, teto, ordem)
        elif tipo == "avisar":
            # Câmeras que avisam (pessoa): o detector acompanha a visita e manda a foto;
            # quem decide se notifica (alarme armado) é o gateway.
            # {"canais": {"1": {"pessoas": true, "veiculos": false}, ...}}
            marcadas = msg.get("canais", {})
            intervalo = msg.get("intervalo")  # s entre avisos da mesma câmera e grupo (perfil)
            for ch, canal in canais.items():
                g = marcadas.get(str(ch), {})
                canal.define_avisar(
                    {k for k in ("pessoas", "veiculos", "animais") if g.get(k)},
                    float(intervalo) if isinstance(intervalo, (int, float)) else None,
                )
            _aplica_teto(canais, teto, ordem)  # quem avisa tem prioridade no teto
        elif tipo == "ignorar":
            # Falsos fixos marcados pela tela: {"canais": {"4": [[x, y, w, h], ...]}}; com um
            # 5º número a caixa vale só para um grupo (1 = pessoas, 2 = veículos, 3 = cachorros).
            todas = msg.get("canais", {})
            for ch, canal in canais.items():
                lista = [c for c in todas.get(str(ch), []) if isinstance(c, list)]
                canal.define_ignorar(
                    [(float(c[0]), float(c[1]), float(c[2]), float(c[3])) for c in lista if len(c) == 4],
                    [
                        ((float(c[0]), float(c[1]), float(c[2]), float(c[3])), _GRUPO_IGNORAR[c[4]])
                        for c in lista
                        if len(c) == 5 and c[4] in _GRUPO_IGNORAR
                    ],
                )
        elif tipo == "zonas":
            # {"canais": {"4": {"invasao": [[x, y], ...], "campainha": [...]}}}
            todas = msg.get("canais", {})
            for ch, canal in canais.items():
                z = todas.get(str(ch), {})
                canal.define_zonas(
                    {
                        nome: [(float(p[0]), float(p[1])) for p in pts]
                        for nome, pts in z.items()
                        if nome in ("invasao", "campainha") and isinstance(pts, list)
                    }
                )
            _aplica_teto(canais, teto, ordem)  # zona ligada tem prioridade no teto
        elif tipo == "zonaTeste":
            # Botão de teste do painel: {"channel": 3, "zona": "campainha", "pontos": [...]}
            canal = canais.get(msg.get("channel"))
            zona = msg.get("zona")
            if canal and zona in ("invasao", "campainha"):
                pts = msg.get("pontos") or []
                canal.pede_teste(zona, [(float(p[0]), float(p[1])) for p in pts])
        elif tipo == "fps" and regente is not None:
            # Seletores do painel: quadros ("auto" ou 11 a 15) e resolução ("auto", "inteira"
            # ou "menor"). Cada mensagem pode trazer um, outro ou os dois (fps.Regente).
            regente.define(msg.get("modo"), msg.get("res"))
            _aplica_video(canais, regente)
        elif tipo == "rede":
            if regente is not None:
                regente.rede(msg.get("descarte"))
            if recursos is not None:
                recursos.rede(msg.get("descarte"))
        elif tipo == "recursos" and recursos is not None:
            recursos.define(msg.get("modo"), msg.get("preset"))
            _aplica_recursos(canais, recursos)
            print(f"[detector] recursos: {recursos.estado()}", file=sys.stderr)
        elif tipo == "buscar":
            # Botão do painel ou do terminal: procurar de novo a câmera que mudou de endereço
            # (busca.py). Canal 0 = todas as que têm faixa configurada.
            if msg.get("channel"):
                busca.pede(msg.get("channel"), manual=True)
            else:
                busca.pede_todas(manual=True)
        elif tipo == "buscaAuto":
            # Chave em Ajustes: deixar (ou não) o Zelo procurar sozinho a câmera que sumiu.
            if busca.define_auto(msg.get("ligado") is not False):
                print(f"[detector] busca sozinha: {'ligada' if busca.ativo and busca.ativo.auto else 'desligada'}", file=sys.stderr)
        elif tipo == "redeModo" and rede.ativo is not None:
            # Painel: Local · Automático · Externa (rede.py). Trocar o modo manda sondar de
            # novo — é a sonda que diz por onde cada câmera responde agora.
            mudou = rede.ativo.define_modo(msg.get("modo"))
            if mudou or msg.get("sondar"):
                rede.ativo.pede_todas(manual=True)
            rede.ativo.avisa()
            if mudou:
                print(f"[detector] rede: modo {rede.ativo.modo}", file=sys.stderr)
        elif tipo == "chave":
            # Um painel econômico entrou numa câmera: se ela é recodificada aqui, quadro-chave já.
            canal = canais.get(msg.get("channel"))
            if canal is not None:
                canal.pede_chave()
        elif tipo == "assistir":
            vendo = set(msg.get("channels", []))
            economico = set(msg.get("h264", []))  # painéis que recebem o H.264 do DVR
            for ch, canal in canais.items():
                canal.state.assistindo = ch in vendo
                canal.state.h264 = ch in economico
                canal.aplicar()
        elif tipo == "toggle":
            group = msg.get("group")
            if group not in ("pessoas", "veiculos", "animais"):
                continue
            alvo = [msg["channel"]] if "channel" in msg else list(canais)
            for ch in alvo:
                canal = canais.get(ch)
                if canal:
                    setattr(canal.state.toggles, group, bool(msg.get("enabled")))
                    canal.aplicar()  # as duas off = fecha o stream de detecção


def main() -> int:
    perfil.instala()  # ZELO_PERFIL=<s>: CPU por etapa no registro (só para medir)
    # OpenCV com 1 thread (ZELO_CV_THREADS, padrão 1; 0 = o padrão do OpenCV, uma por núcleo). As
    # imagens daqui são pequenas: espalhar cada redução de tamanho por 12 threads custava mais CPU que
    # fazê-la numa (14/10, mesmas imagens: pré da inferência 1,64 -> 0,66 ms de CPU, +0,15 ms de
    # relógio). Cada câmera já tem a sua thread; o paralelismo vem delas.
    import cv2

    cv_threads = int(os.environ.get("ZELO_CV_THREADS", "1") or 1)
    if cv_threads > 0:
        cv2.setNumThreads(cv_threads)
    cfg = load_config()
    if not cfg.host:
        print("DVR_HOST vazio no .env — nada a conectar", file=sys.stderr)

    try:
        model = Dia(cfg.model, cfg.device)
    except FileNotFoundError as err:
        print(str(err), file=sys.stderr)
        return 1
    noite = None
    if cfg.model_noite:
        # Só confere o arquivo agora; carrega quando o 1º canal entrar em IR.
        xml = MODELS_DIR / f"{cfg.model_noite}_openvino_model" / f"{cfg.model_noite}.xml"
        if not xml.exists():
            print(f"modelo da noite não encontrado: {xml}", file=sys.stderr)
            return 1
        noite = SobDemanda(cfg.model_noite, cfg.device)
        noite.dia = model

    extra = f" noite={cfg.model_noite}" if noite else ""
    print(
        f"[detector] modelo={cfg.model}{extra} device={model.device} canais={cfg.channels}",
        file=sys.stderr,
    )

    if cfg.busca:
        busca.ativo = busca.Buscador(cfg, emit, arquivo_enderecos())
    # Rede (rede.py): escolhe o endereço de cada câmera e diz por onde ela responde. Carrega a
    # escolha anterior na hora (sem sonda) para as câmeras subirem já no endereço que valia.
    rede.ativo = rede.Rede(cfg, emit, arquivo_rede(), cfg.rede_modo)
    # Na partida só sonda quem tem mais de um endereço: quem tem um só não tem o que escolher
    # (e o desvio, se houver, aparece na primeira falha). Em segundo plano, não segura nada.
    for ch in cfg.cameras:
        if len(cfg.hosts_camera(ch)) > 1:
            rede.ativo.pede(ch)
    canais: dict[int, Canal] = {}
    for ch in range(1, cfg.channels + 1):
        # Padrão até o gateway mandar o estado salvo: detecção nas primeiras 4.
        st = ChannelState(detectar=ch <= MAX_DETECCOES)
        # Um Seletor por canal: cada câmera entra em IR na sua hora.
        canais[ch] = Canal(cfg, ch, Seletor(ch, model, noite), st)
    for canal in canais.values():
        canal.aplicar()

    # Roda enquanto o gateway estiver vivo: stdin fechado = gateway saiu, então
    # encerra junto em vez de ficar órfão segurando conexões com o DVR.
    # A thread roda sempre (é ela que manda o sinal de vida ao gateway); a variável só
    # desliga a saída forçada daqui de dentro.
    arma = os.environ.get("ZELO_VIGIA_DETECTOR", "1") != "0"
    regente = Regente(cfg.display_fps, cfg.vivo_muitas)
    recursos = Recursos(cfg.recursos_modo, cfg.econ_preset)
    teto = Teto()  # quantas câmeras detectam: 4, 6 ou automático (o painel escolhe)
    ordem: list[int] = []  # câmeras escolhidas para detectar, na ordem em que foram ligadas
    threading.Thread(target=_vigia, args=(canais, VIGIA_S, arma, regente, teto, ordem, recursos), daemon=True).start()
    cmd = threading.Thread(target=_read_commands, args=(canais, noite, regente, teto, ordem, recursos), daemon=True)
    cmd.start()
    try:
        cmd.join()
    except KeyboardInterrupt:
        pass
    for canal in canais.values():
        canal.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
