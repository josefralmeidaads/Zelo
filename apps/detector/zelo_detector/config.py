"""Configuração lida do .env da raiz do monorepo. Senha só fica em memória."""

from __future__ import annotations

import ipaddress
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit, urlunsplit

from dotenv import load_dotenv


def _find_env() -> Path | None:
    d = Path(__file__).resolve()
    for parent in [d, *d.parents]:
        candidate = parent / ".env"
        if candidate.exists():
            return candidate
    return None


load_dotenv(_find_env())


def _float(name: str, default: float) -> float:
    v = os.environ.get(name)
    try:
        return float(v) if v else default
    except ValueError:
        return default


def _int(name: str, default: int) -> int:
    v = os.environ.get(name)
    try:
        return int(v) if v else default
    except ValueError:
        return default


# Fonte de vídeo: qual stream usar para exibir e para detectar.
#   principal  -> exibe e detecta no principal (subtype=0, 720p H265)  [melhor qualidade]
#   substream  -> exibe e detecta no substream (subtype=1, 352x240)    [mais leve]
#   hibrido    -> exibe o substream e detecta no principal             [equilíbrio; 2 conexões/canal]
FONTES = ("principal", "substream", "hibrido")

# subtype usado para exibir e para detectar, por fonte
# Presets do x264 aceitos em ZELO_ECON_PRESET (lista fechada: o valor vai direto ao x264).
_PRESETS_X264 = frozenset(
    ("ultrafast", "superfast", "veryfast", "faster", "fast", "medium")
)
_DISPLAY_SUB = {"principal": 0, "substream": 1, "hibrido": 1}
_DETECT_SUB = {"principal": 0, "substream": 1, "hibrido": 0}


Caixa = tuple[float, float, float, float]  # x, y, w, h normalizados [0..1]


# Teto de câmeras do painel (a detecção simultânea tem o teto dela: ZELO_MAX_DETECCOES).
# 9 desde 13/10: 4 do DVR + até 5 de endereço próprio (o cliente vai ter 8; sobra uma).
MAX_CAMERAS = 9


def _urls() -> dict[int, tuple[str, str]]:
    """Câmeras que não estão no DVR. ZELO_RTSP_<n>="<url da detecção>|<url do ao vivo>": a
    câmera n lê esses endereços RTSP em vez do DVR (uma URL só = a mesma para os dois).
    A 1ª faz o papel do stream principal (detecção), a 2ª o do substream (ao vivo); o resto
    do caminho — portão de movimento, modelo, avisos, zonas, ao vivo econômico — é o mesmo.
    A URL leva usuário e senha: fica só no .env e sai mascarada de todo log."""
    out: dict[int, tuple[str, str]] = {}
    for n in range(1, MAX_CAMERAS + 1):
        partes = [p.strip() for p in os.environ.get(f"ZELO_RTSP_{n}", "").split("|") if p.strip()]
        if partes and all(p.lower().startswith(("rtsp://", "rtsps://")) for p in partes[:2]):
            out[n] = (partes[0], partes[1] if len(partes) > 1 else partes[0])
    return out


def _cameras(
    dvr_canais: int, urls: dict[int, tuple[str, str]] | None = None
) -> dict[int, tuple[int, str]]:
    """Câmeras do Zelo -> (canal do DVR, nome). Por padrão uma por canal do DVR;
    ZELO_CAMERA_<n>="<canal do DVR>|<nome>" renomeia uma ou cria outra (ex.: a 5ª câmera
    que reaproveita o canal 3); ZELO_RTSP_<n> cria uma câmera com endereço próprio (o nome
    vem de ZELO_CAMERA_<n>="|<nome>"). Numeração contínua a partir de 1, até MAX_CAMERAS."""
    cams = {ch: (ch, f"Canal {ch}") for ch in range(1, dvr_canais + 1)}
    for n in urls or {}:
        cams[n] = (n, f"Canal {n}")
    for n in range(1, MAX_CAMERAS + 1):
        valor = os.environ.get(f"ZELO_CAMERA_{n}", "").strip()
        if not valor:
            continue
        canal, _, nome = valor.partition("|")
        try:
            cams[n] = (int(canal) if canal.strip() else n, nome.strip() or f"Canal {n}")
        except ValueError:
            continue
    total = 0
    while total + 1 in cams and total < MAX_CAMERAS:
        total += 1
    return {n: cams[n] for n in range(1, total + 1)}


def _senhas(urls: dict[int, tuple[str, str]]) -> tuple[str, ...]:
    """Senhas embutidas nas URLs próprias (para mascarar em log)."""
    achadas: set[str] = set()
    for par in urls.values():
        for u in par:
            try:
                senha = urlsplit(u).password
            except ValueError:
                continue
            if senha:
                achadas.add(senha)
                achadas.add(unquote(senha))
            for m in _CRED_XM.finditer(u):  # senha no caminho (Xiongmai)
                achadas.add(m.group(0).split("=", 1)[1])
    return tuple(sorted(achadas, key=len, reverse=True))


def troca_host(url: str, host: str) -> str:
    """A mesma URL (usuário, senha, porta e caminho) em outro endereço."""
    p = urlsplit(url)
    onde = f"[{host}]" if ":" in host else host
    if p.port:
        onde += f":{p.port}"
    return urlunsplit((p.scheme, f"{p.netloc.rpartition('@')[0]}@{onde}" if "@" in p.netloc else onde, p.path, p.query, p.fragment))


def _lista_hosts(texto: str) -> tuple[str, ...]:
    """"10.0.0.31, 10.0.0.30" -> ("10.0.0.31", "10.0.0.30"). Um endereço só continua valendo
    como antes; a lista existe porque a mesma câmera pode atender em mais de um endereço (o
    DVR alterna .30/.31 por DHCP) — quem escolhe entre eles é o rede.py."""
    vistos: list[str] = []
    for parte in texto.replace(";", ",").replace(" ", ",").split(","):
        host = parte.strip()
        if host and host not in vistos:
            vistos.append(host)
    return tuple(vistos)


def _hosts_camera(
    cameras: dict[int, tuple[int, str]], urls: dict[int, tuple[str, str]], dvr: tuple[str, ...]
) -> dict[int, tuple[str, ...]]:
    """Endereços onde cada câmera pode atender (dentro e fora da rede dela), para o rede.py.
    ZELO_HOSTS_<n>="ip, ip" acrescenta endereços à câmera de endereço próprio; as do DVR
    herdam a lista do DVR_HOST."""
    out: dict[int, tuple[str, ...]] = {}
    for n in cameras:
        extra = _lista_hosts(os.environ.get(f"ZELO_HOSTS_{n}", ""))
        proprio = urls.get(n)
        if proprio:
            try:
                padrao: tuple[str, ...] = (urlsplit(proprio[0]).hostname or "",)
            except ValueError:
                padrao = ("",)
            juntos = tuple(h for h in (*padrao, *extra) if h)
        else:
            juntos = extra or dvr
        if juntos:
            out[n] = tuple(dict.fromkeys(juntos))
    return out


def _busca(urls: dict[int, tuple[str, str]]) -> dict[int, str]:
    """ZELO_BUSCA_<n>="<faixa>": onde procurar a câmera n (de endereço próprio) quando ela
    some — a rede DELA, em CIDR, com até 256 endereços (ver busca.py). Faixa inválida ou
    maior é ignorada: sem faixa a câmera não tem busca."""
    out: dict[int, str] = {}
    for n in urls:
        faixa = os.environ.get(f"ZELO_BUSCA_{n}", "").strip()
        if not faixa:
            continue
        try:
            if ipaddress.ip_network(faixa, strict=False).num_addresses <= 256:
                out[n] = faixa
        except ValueError:
            continue
    return out


def _macs(urls: dict[int, tuple[str, str]]) -> dict[int, str]:
    """ZELO_MAC_<n>="7C:AA:DE:0B:17:A5": a placa de rede da câmera n, só para a busca desempatar.
    Dois endereços podem responder igual — duas câmeras com a mesma senha, ou a mesma câmera
    atendendo no IP novo do DHCP e no antigo ao mesmo tempo. Sem isto a busca via "varias" e
    desistia (23/10: a Recanto respondia no .10 e no .104). Vale só dentro da rede da câmera,
    que é onde o MAC aparece; de fora o campo é ignorado e a busca decide pelo vídeo, como antes."""
    out: dict[int, str] = {}
    for n in urls:
        mac = normaliza_mac(os.environ.get(f"ZELO_MAC_{n}", ""))
        if mac:
            out[n] = mac
    return out


def normaliza_mac(texto: str) -> str:
    """"7C:AA:DE:0B:17:A5" ou "7c-aa-de-0b-17-a5" -> "7caade0b17a5"; "" se não for um MAC."""
    so = re.sub(r"[^0-9a-f]", "", texto.strip().lower())
    return so if len(so) == 12 else ""


def arquivo_enderecos() -> Path:
    """Endereços achados pela busca. Fica com os outros dados (ZELO_DADOS ou a raiz), fora
    do .env: o .env continua sendo só do usuário."""
    env = _find_env()
    return Path(os.environ.get("ZELO_DADOS", "").strip() or (env.parent if env else Path.cwd())) / ".zelo-enderecos.json"


def arquivo_porte() -> Path:
    """Régua de porte de cada câmera (altura de um carro por faixa da imagem), aprendida de dia
    e guardada para valer à noite. Mesma pasta dos outros dados, como os endereços da busca."""
    env = _find_env()
    return Path(os.environ.get("ZELO_DADOS", "").strip() or (env.parent if env else Path.cwd())) / ".zelo-porte.json"


def arquivo_rede() -> Path:
    """Modo de rede e endereço em vigor de cada câmera (rede.py). Mesma pasta dos outros dados."""
    env = _find_env()
    return Path(os.environ.get("ZELO_DADOS", "").strip() or (env.parent if env else Path.cwd())) / ".zelo-rede.json"


def _enderecos(busca: dict[int, str]) -> dict[int, str]:
    try:
        lido = json.loads(arquivo_enderecos().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out: dict[int, str] = {}
    for n, faixa in busca.items():
        host = lido.get(str(n)) if isinstance(lido, dict) else None
        try:  # só vale endereço que continua dentro da faixa configurada
            if isinstance(host, str) and ipaddress.ip_address(host) in ipaddress.ip_network(faixa, strict=False):
                out[n] = host
        except ValueError:
            continue
    return out


# usuário:senha@ de qualquer URL RTSP que apareça num texto (erro do FFmpeg, por exemplo)
_CREDENCIAL = re.compile(r"(rtsps?://[^\s:/@]+:)[^\s@]+@")
# Câmera Xiongmai leva usuário e senha no caminho (/user=abcd_password=xyz_…): mascarar OS DOIS.
# 17/10: só a senha saía mascarada e o usuário ia inteiro para o registro e para quem assiste
# (apareceu em medicoes/*.jsonl). O CLAUDE.md manda não deixar sair usuário nem senha.
_CRED_XM = re.compile(r"((?:password|user)=)[^&_\s'\"]+", re.IGNORECASE)


def _caixas_ignoradas(channels: int, prefixo: str = "ZELO_IGNORAR") -> dict[int, tuple[Caixa, ...]]:
    """<prefixo>_<canal>="x,y,w,h;x,y,w,h" -> {canal: (caixa, ...)}; lixo é pulado."""
    out: dict[int, tuple[Caixa, ...]] = {}
    for ch in range(1, channels + 1):
        caixas: list[Caixa] = []
        for parte in os.environ.get(f"{prefixo}_{ch}", "").split(";"):
            try:
                x, y, w, h = (float(v) for v in parte.split(","))
            except ValueError:
                continue
            caixas.append((x, y, w, h))
        if caixas:
            out[ch] = tuple(caixas)
    return out


@dataclass(frozen=True)
class Config:
    host: str
    user: str
    password: str
    channels: int  # câmeras do Zelo (podem ser mais que os canais do DVR)
    cameras: dict[int, tuple[int, str]]  # câmera -> (canal do DVR, nome)
    urls: dict[int, tuple[str, str]]  # câmera fora do DVR -> (url da detecção, url do ao vivo)
    segredos: tuple[str, ...]  # senhas das URLs próprias (só para mascarar)
    busca: dict[int, str]  # câmera -> faixa onde procurá-la se mudar de endereço (busca.py)
    macs: dict[int, str]  # câmera -> placa de rede (ZELO_MAC_<n>), só para a busca desempatar
    enderecos: dict[int, str]  # câmera -> endereço achado pela busca (muda com o Zelo no ar)
    # Rede (20/10, rede.py): endereços possíveis de cada câmera e o que está valendo agora.
    # `hosts` é o DVR_HOST inteiro (pode ter mais de um endereço); `host` é o primeiro, que
    # continua sendo o padrão de quem não sonda. `escolhidos` é mexido com o Zelo no ar e tem
    # a última palavra no rtsp_url.
    hosts: tuple[str, ...]
    hosts_por_camera: dict[int, tuple[str, ...]]
    escolhidos: dict[int, str]
    rede_modo: str  # automatico | local | externa (ZELO_REDE; o painel manda a dele)
    # ZELO_VIVO_ESPERA_S (padrão 8): o stream do ao vivo fica aberto esse tempo depois que o
    # último painel sai. Painel que pede e cancela sem parar (aba oculta que pisca, rede
    # caindo, troca rápida de câmera) abria e fechava a conexão com o DVR a cada pedido; em
    # 12/10 isso foi a cada 2 s por horas e o DVR passou a recusar com "5XX Server Error".
    # Voltar à câmera dentro do prazo é instantâneo. 0 = fecha na hora, como antes.
    vivo_espera_s: float
    # ZELO_VIVO_LARGURA_<n>: largura máxima do quadro JPEG do ao vivo normal dessa câmera
    # (a altura acompanha a proporção). Para câmera cujo stream menor é maior que o do DVR
    # (352 px). Não muda a detecção, a foto nem o ao vivo econômico (H.264 repassado).
    vivo_largura: dict[int, int]
    # ZELO_VIVO_FOLGA (padrão 2): quadros de atraso que a cadência do ao vivo recupera
    # (camera._Cadencia). 0 = como antes (quadro atrasado derruba o seguinte).
    vivo_folga: float
    rtsp_port: int
    model: str
    model_noite: str  # vazio = mesmo modelo dia e noite. Ver dianoite.py
    device: str  # AUTO | CPU | GPU
    detect_fps: int
    fonte: str  # principal | substream | hibrido
    display_fps: int  # teto de frames exibidos por segundo (0 = sem teto)
    jpeg_quality: int
    # Decodificação na GPU (d3d12va | d3d11va | qsv); "" = software (padrão). Medido
    # nesta máquina: d3d12va tira CPU do detector mas sobe a da máquina (driver) e a RAM.
    hwaccel: str
    # Threads de decode por stream em software; 0 = automático do FFmpeg. Medido (4
    # streams 720p30): 1 thread = detector -15% CPU e -178 MB de RAM contra o automático.
    decode_threads: int
    movimento: bool  # portão de movimento (movimento.py)
    farol: bool  # heurística do farol nos canais em IR (farol.py)
    histerese: bool  # objeto confirmado não pisca (estabiliza.py)
    # ZELO_HISTERESE_ANDA (18/10, padrão 0): a caixa lembrada pela histerese é andada pela
    # velocidade que ela vinha tendo antes de ser comparada com a inferência nova. Sem isso a
    # comparação é com o lugar ANTIGO e o veículo rápido perde a caixa (ver estabiliza.py).
    histerese_anda: bool
    # ZELO_HISTERESE_FICA (padrão 0,20, o de hoje): confiança mínima para um objeto JÁ confirmado
    # continuar na tela. Medido em 18/10 no canal 2: o caminhão encostado na câmera cai a 0,08–0,12
    # em 38% dos quadros e a caixa pisca. ZELO_HISTERESE_FALHAS (padrão 0): inferências que um
    # VEÍCULO confirmado continua na tela sem ser visto (o "max_age" dos rastreadores).
    histerese_fica: float
    histerese_falhas: int
    # ZELO_RAPIDO (padrão 1): nas câmeras que avisam, com a cena parada o movimento é olhado
    # entre as detecções e a inferência sai na hora; e quem acabou de aparecer é confirmado
    # na inferência seguinte logo depois, sem esperar o ritmo de 5/s. Ver camera.py.
    rapido: bool
    # ZELO_ZONA_CEDO (padrão 1): quem já vinha sendo seguido alerta na 1ª inferência com os pés
    # na zona, e com os pés junto da borda a inferência seguinte vem em 66 ms. 0 = como antes
    # (2 inferências dentro). ZELO_FOTO_PERTO (padrão 3): fotos de perto por visita de pessoa
    # (trocam a foto do aviso enquanto ela se aproxima, sem push a mais); 0 = desligado.
    zona_cedo: bool
    foto_perto: int
    # ZELO_ZONA_TOQUE (padrão 1, pedido do dono em 16/10): a zona alerta quando qualquer parte da
    # caixa da pessoa ou do cachorro encosta no polígono. 0 = só os pés (base da caixa), como antes.
    zona_toque: bool
    # ZELO_CAIXA_ANDA (padrão 1, 16/10): cada caixa leva a velocidade do objeto (vx, vy) e o painel a
    # anda até o quadro exibido (até 0,4 s): a caixa da última inferência era pintada atrás do carro
    # rápido. Medido nas gravações dos canais 1 e 2 (scripts/bateria/avalia_caixa_canal.py). 0 = como antes.
    caixa_anda: bool
    # ZELO_RTSP_SONDA_MS (padrão 200): quanto o FFmpeg "sonda" o stream antes de entregá-lo.
    # O padrão dele (até 5 s) fazia o ao vivo levar 3,1–3,7 s para abrir; com 200 ms abre em
    # 0,7–0,9 s e o 1º quadro sai em 1,2–1,35 s (medido no MHDX em 11/10).
    # 0 = padrão do FFmpeg.
    rtsp_sonda_ms: int
    # Falsos positivos fixos (placa, luminoso...) por canal. Ver camera._filtra.
    ignorar: dict[int, tuple[Caixa, ...]]
    # ZELO_ZOOM_<canal>: região (x,y,w,h normalizados) inferida de novo em resolução
    # nativa para pegar pessoa pequena ao longe (zoom.py). Só a 1ª caixa vale.
    zoom: dict[int, Caixa]
    # ZELO_ZOOM_IR="4,…": câmeras onde o zoom roda também em IR. Padrão nenhuma: no canal 1 à
    # noite o zoom via poste como pessoa; no canal 4 (fundo do corredor) acerta 19 de 20.
    zoom_ir: frozenset[int]
    # ZELO_ANDANDO="4,…": câmeras onde pessoa fraca (0,15–0,35) que persiste e anda vira caixa
    # (estabiliza.Andando). Precisa da histerese.
    andando: frozenset[int]
    # ZELO_ARQUIVO_<câmera>=<gravação>[|<gravação pequena>]: só para teste de carga. A câmera
    # lê o arquivo em laço, no ritmo do vídeo, no lugar do DVR. O segundo arquivo faz as vezes
    # do substream (ao vivo); sem ele o ao vivo usa o mesmo 720p, bem mais caro que o real.
    arquivos: dict[int, tuple[str, str]]

    @property
    def display_sub(self) -> int:
        return _DISPLAY_SUB[self.fonte]

    @property
    def detect_sub(self) -> int:
        return _DETECT_SUB[self.fonte]

    @property
    def dois_streams(self) -> bool:
        return self.fonte == "hibrido"

    @property
    def forma_px(self) -> int:
        """Altura (px) abaixo da qual PESSOA com caixa quadrada é descartada (camera._forma).
        ZELO_FORMA_PX=0 desliga."""
        return max(0, _int("ZELO_FORMA_PX", 24))

    @property
    def econ_recodifica(self) -> bool:
        """Câmera sem H.264 (HEVC) vai aos painéis econômicos recodificada em H.264 leve
        (recodifica.py) em vez de JPEG. ZELO_ECON_RECODIFICA=0 volta ao JPEG."""
        return os.environ.get("ZELO_ECON_RECODIFICA", "1") != "0"

    @property
    def econ_crf(self) -> int:
        """Qualidade do H.264 recodificado (CRF do x264: menor = melhor e mais pesado)."""
        return max(18, min(36, _int("ZELO_ECON_CRF", 27)))

    @property
    def recursos_modo(self) -> str:
        """Modo de recursos (recursos.py): "manual", "hibrido" (padrão) ou "automatico". Quem
        decide as trocas de custo do econômico pela folga da máquina e da rede. O padrão híbrido
        com o preset padrão é o comportamento de sempre enquanto a máquina não aperta."""
        from .recursos import limpa_modo

        return limpa_modo(os.environ.get("ZELO_RECURSOS"))

    @property
    def econ_preset(self) -> str:
        """Preset do x264 do econômico recodificado. `veryfast` é o medido e o padrão; existe
        como variável só para o A/B intercalado (preset mais rápido = menos CPU e mais bytes).
        Valor desconhecido cai no padrão: nunca passar texto solto ao x264."""
        v = os.environ.get("ZELO_ECON_PRESET", "").strip().lower()
        return v if v in _PRESETS_X264 else "veryfast"

    @property
    def econ_chave_s(self) -> float:
        """Segundos entre quadros-chave do H.264 recodificado (câmeras HEVC no econômico). Quem
        entra no ao vivo e quem perdeu um pacote pede um na hora, então o intervalo só pesa nos
        bytes: ver recodifica.py. A/B intercalado em 14/10 com as 8 câmeras, 4G de 3 Mbps: 2 s ->
        6 s = 11,4 -> 13,2 quadros/s, atraso p95 1.002 -> 606 ms, econômico 2,1 -> 1,8 Mbps."""
        return max(1.0, min(20.0, _float("ZELO_ECON_CHAVE_S", 6.0)))

    @property
    def econ_hevc_hz(self) -> int:
        """Quadros/s do JPEG de câmera sem H.264 (HEVC) para painéis econômicos (camera.Canal).
        0 = manda como o vídeo normal."""
        return max(0, min(15, _int("ZELO_ECON_HEVC_HZ", 10)))

    @property
    def ponte_s(self) -> float:
        """Ponte do ao vivo (camera.Canal._emite_ponte): até tantos segundos depois de abrir o
        stream do ao vivo de uma câmera que já detecta, o painel recebe o quadro do stream de
        detecção reduzido ao tamanho do ao vivo, até chegar o 1º quadro de verdade. 0 = desliga
        (o painel espera o stream do ao vivo abrir, ~0,7 s pelo Tailscale)."""
        return max(0.0, min(15.0, _float("ZELO_PONTE_S", 5.0)))

    @property
    def detect_rapido(self) -> frozenset[int]:
        """Câmeras que detectam a ZELO_DETECT_RAPIDO_FPS (padrão 10) enquanto há veículo andando
        (16/10, escolha do usuário: canais 1 e 2). Nas gravações do canal 2: caixa que perde o
        veículo 15% -> 9,6% com a caixa andando; custo até +79% de inferências naquela câmera com a
        rua movimentada. Trava: inferência média > RAPIDO_INF_MAX_MS volta a detect_fps.
        ZELO_DETECT_RAPIDO="1,2"; vazio = desligado."""
        return _canais("ZELO_DETECT_RAPIDO")

    @property
    def detect_rapido_fps(self) -> int:
        return max(1, min(15, _int("ZELO_DETECT_RAPIDO_FPS", 10)))

    @property
    def rapido_v(self) -> float:
        """Velocidade (fração do quadro/s) a partir da qual um veículo acelera a detecção."""
        return max(0.0, _float("ZELO_RAPIDO_V", 0.1))

    @property
    def rapido_segura_s(self) -> float:
        """Quanto tempo o ritmo rápido fica depois do último veículo andando."""
        return max(0.0, min(5.0, _float("ZELO_RAPIDO_SEGURA_S", 1.0)))

    @property
    def zoom_hz(self) -> float:
        """Teto de inferências do zoom por segundo (17/10; 0 = a cada inferência, o padrão). Com 5 o zoom do
        fundo da rua não acompanha o ritmo rápido: canal 1 −15% de inferências, mas a caixa perde o
        veículo ao fundo 10,8 → 12,2% (o zoom também acha veículo): fica desligado."""
        return max(0.0, _float("ZELO_ZOOM_HZ", 0.0))

    @property
    def vel_suave(self) -> float:
        """Peso da velocidade anterior do mesmo objeto na velocidade da caixa (0 = só as duas últimas
        inferências, como em 16/10)."""
        return max(0.0, min(0.9, _float("ZELO_VEL_SUAVE", 0.0)))

    @property
    def rapido_inf_max_ms(self) -> float:
        """Trava do ritmo rápido: com a inferência média da câmera acima disso, volta ao normal (máquina
        apertada). Medidores nas gravações a sobem para o resultado não depender da carga do momento."""
        return max(1.0, _float("ZELO_RAPIDO_INF_MAX_MS", 60.0))

    @property
    def rapido_v_cheio(self) -> float:
        """Ritmo proporcional à velocidade (17/10): de ZELO_RAPIDO_V (ritmo normal) até esta velocidade
        (ritmo rápido cheio), em linha reta; 0 = desligado (qualquer veículo andando leva ao cheio)."""
        return max(0.0, _float("ZELO_RAPIDO_V_CHEIO", 0.0))

    @property
    def duas_lentes(self) -> frozenset[int]:
        """Câmeras de duas lentes empilhadas (a imagem é uma em cima da outra): cada metade
        vira uma inferência (camera.Canal._infere). ZELO_DUAS_LENTES="6"."""
        return _canais("ZELO_DUAS_LENTES")

    @property
    def vivo_muitas(self) -> int:
        """Câmeras ao vivo no vídeo normal a partir das quais a resolução automática já é a
        menor (fps.Regente). ZELO_VIVO_MUITAS=0 desliga."""
        return max(0, _int("ZELO_VIVO_MUITAS", 6))

    @property
    def porte(self) -> bool:
        """Rótulo CAMINHÃO/CARRETA só em quem é bem mais alto que os carros da mesma câmera
        (porte.py). ZELO_PORTE=0 volta ao rótulo direto do modelo (caminhonete vira caminhão)."""
        return os.environ.get("ZELO_PORTE", "1").strip() != "0"

    @property
    def miudo(self) -> bool:
        """Tira o CARRO de confiança baixa bem menor que um carro naquele ponto da imagem
        (porte.Porte.e_miudo). ZELO_MIUDO=0 desliga."""
        return os.environ.get("ZELO_MIUDO", "1").strip() != "0"

    @property
    def caminho_sonda(self) -> bool:
        """Depois de uma queda, esperar a câmera aceitar conexão antes de reabrir o RTSP
        (camera.sonda_caminho). ZELO_CAMINHO_SONDA=0 desliga (volta a reabrir às cegas)."""
        return os.environ.get("ZELO_CAMINHO_SONDA", "1").strip() != "0"

    @property
    def deteccao_a_parte(self) -> bool:
        """Inferência numa thread própria por câmera (camera.Canal._laco_deteccao): a thread que
        lê o vídeo nunca espera a GPU. Medido em 15/10: nas câmeras de uma conexão só (Garagem de
        duas lentes) o ao vivo travava 26 vezes em 30 s esperando a vez na GPU dividida por 6
        câmeras. ZELO_DETECCAO_A_PARTE=0 volta a inferir dentro da leitura, como antes."""
        return os.environ.get("ZELO_DETECCAO_A_PARTE", "1").strip() != "0"

    def subs(self, channel: int) -> tuple[int, int]:
        """(subtype da detecção, subtype do ao vivo) desta câmera. Câmera de endereço próprio
        com uma URL só (ou as duas iguais) usa UMA conexão para os dois papéis: abrir duas
        vezes o mesmo stream era decodificar o mesmo vídeo duas vezes."""
        propria = self.urls.get(channel)
        if propria and propria[0] == propria[1]:
            return (1, 1)
        return (self.detect_sub, self.display_sub)

    def hosts_camera(self, channel: int) -> tuple[str, ...]:
        """Endereços possíveis desta câmera, na ordem do .env (o 1º é o padrão). Ver rede.py.

        O endereço que a busca achou entra na FRENTE e vira o padrão. Sem isso (29/10) a sonda
        de rede escolhia entre endereços do .env que podem não existir mais — e o painel mostrava
        o endereço velho enquanto o vídeo vinha do novo."""
        base = self.hosts_por_camera.get(channel, self.hosts)
        achado = self.enderecos.get(channel)
        return (achado, *(h for h in base if h != achado)) if achado else base

    def rtsp_url(self, channel: int, subtype: int) -> str:
        """URL RTSP do canal (padrão Intelbras/Dahua). Senha embutida na URL.
        Câmera com endereço próprio (ZELO_RTSP_<n>): subtype 0 = a 1ª URL, outro = a 2ª.
        Endereço: o que o rede.py escolheu, senão o que a busca achou, senão o do .env."""
        propria = self.urls.get(channel)
        if propria:
            url = propria[0] if subtype == 0 else propria[1]
            achado = self.escolhidos.get(channel) or self.enderecos.get(channel)
            return troca_host(url, achado) if achado else url
        auth = f"{self.user}:{self.password}@" if self.password else ""
        canal_dvr = self.cameras.get(channel, (channel, ""))[0]
        host = self.escolhidos.get(channel) or self.host
        return (
            f"rtsp://{auth}{host}:{self.rtsp_port}"
            f"/cam/realmonitor?channel={canal_dvr}&subtype={subtype}"
        )

    def safe_rtsp_url(self, channel: int, subtype: int) -> str:
        """Mesma URL com a senha mascarada, para log."""
        return self.mascara(self.rtsp_url(channel, subtype))

    def mascara(self, texto: str) -> str:
        """Tira a senha de qualquer texto que vá para log/painel.

        Erros do FFmpeg/PyAV citam a URL RTSP inteira, com a senha embutida.
        """
        if self.password:
            texto = texto.replace(self.password, "***")
        for s in self.segredos:
            texto = texto.replace(s, "***")
        return _CRED_XM.sub(r"\1***", _CREDENCIAL.sub(r"\1***@", texto))


def _hwaccel() -> str:
    v = os.environ.get("ZELO_HWACCEL", "software").strip().lower()
    return "" if v in ("", "software", "cpu", "off") else v


def _canais(nome: str) -> frozenset[int]:
    return frozenset(int(c) for c in os.environ.get(nome, "").split(",") if c.strip().isdigit())


def load_config() -> Config:
    fonte = os.environ.get("ZELO_VIDEO_FONTE", "principal").strip().lower()
    if fonte not in FONTES:
        fonte = "principal"
    urls = _urls()
    cameras = _cameras(_int("DVR_CHANNELS", 4), urls)
    urls = {n: u for n, u in urls.items() if n in cameras}
    busca = _busca(urls)
    channels = len(cameras)
    hosts = _lista_hosts(os.environ.get("DVR_HOST", ""))
    rede_modo = os.environ.get("ZELO_REDE", "automatico").strip().lower()
    return Config(
        host=hosts[0] if hosts else "",
        hosts=hosts,
        hosts_por_camera=_hosts_camera(cameras, urls, hosts),
        escolhidos={},
        rede_modo=rede_modo if rede_modo in ("automatico", "local", "externa") else "automatico",
        user=os.environ.get("DVR_USER", "admin"),
        password=os.environ.get("DVR_PASSWORD", ""),
        channels=channels,
        cameras=cameras,
        urls=urls,
        segredos=_senhas(urls),
        busca=busca,
        macs=_macs(urls),
        enderecos=_enderecos(busca),
        vivo_espera_s=max(0.0, _float("ZELO_VIVO_ESPERA_S", 8.0)),
        vivo_folga=max(0.0, _float("ZELO_VIVO_FOLGA", 2.0)),
        vivo_largura={
            n: larg for n in cameras if (larg := _int(f"ZELO_VIVO_LARGURA_{n}", 0)) >= 160
        },
        rtsp_port=_int("DVR_RTSP_PORT", 554),
        model=os.environ.get("ZELO_MODEL", "yolo26n"),
        model_noite=os.environ.get("ZELO_MODEL_NOITE", "").strip(),
        device=os.environ.get("ZELO_DEVICE", "AUTO"),
        detect_fps=_int("ZELO_DETECT_FPS", 5),
        fonte=fonte,
        display_fps=_int("ZELO_DISPLAY_FPS", 12),
        jpeg_quality=_int("ZELO_JPEG_QUALITY", 70),
        hwaccel=_hwaccel(),
        decode_threads=_int("ZELO_DECODE_THREADS", 1),
        movimento=_int("ZELO_MOVIMENTO", 1) == 1,
        farol=_int("ZELO_FAROL", 0) == 1,
        histerese=_int("ZELO_HISTERESE", 1) == 1,
        histerese_anda=_int("ZELO_HISTERESE_ANDA", 0) == 1,
        histerese_fica=max(0.05, min(0.35, _float("ZELO_HISTERESE_FICA", 0.20))),
        histerese_falhas=max(0, min(10, _int("ZELO_HISTERESE_FALHAS", 0))),
        rapido=_int("ZELO_RAPIDO", 1) == 1,
        zona_cedo=_int("ZELO_ZONA_CEDO", 1) == 1,
        foto_perto=max(0, _int("ZELO_FOTO_PERTO", 3)),
        zona_toque=_int("ZELO_ZONA_TOQUE", 1) == 1,
        caixa_anda=_int("ZELO_CAIXA_ANDA", 1) == 1,
        rtsp_sonda_ms=max(0, _int("ZELO_RTSP_SONDA_MS", 200)),
        ignorar=_caixas_ignoradas(channels),
        zoom={ch: cs[0] for ch, cs in _caixas_ignoradas(channels, "ZELO_ZOOM").items()},
        zoom_ir=_canais("ZELO_ZOOM_IR"),
        andando=_canais("ZELO_ANDANDO"),
        arquivos={
            ch: (v.split("|")[0].strip(), v.split("|")[-1].strip())
            for ch in range(1, channels + 1)
            if (v := os.environ.get(f"ZELO_ARQUIVO_{ch}", "").strip())
        },
    )
