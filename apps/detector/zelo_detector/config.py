"""Configuração lida do .env da raiz do monorepo. Senha só fica em memória."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


def _find_env() -> Path | None:
    d = Path(__file__).resolve()
    for parent in [d, *d.parents]:
        candidate = parent / ".env"
        if candidate.exists():
            return candidate
    return None


load_dotenv(_find_env())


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
_DISPLAY_SUB = {"principal": 0, "substream": 1, "hibrido": 1}
_DETECT_SUB = {"principal": 0, "substream": 1, "hibrido": 0}


Caixa = tuple[float, float, float, float]  # x, y, w, h normalizados [0..1]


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
    channels: int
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
    # Falsos positivos fixos (placa, luminoso...) por canal. Ver camera._filtra.
    ignorar: dict[int, tuple[Caixa, ...]]
    # ZELO_ZOOM_<canal>: região (x,y,w,h normalizados) inferida de novo em resolução
    # nativa para pegar pessoa pequena ao longe (zoom.py). Só a 1ª caixa vale.
    zoom: dict[int, Caixa]

    @property
    def display_sub(self) -> int:
        return _DISPLAY_SUB[self.fonte]

    @property
    def detect_sub(self) -> int:
        return _DETECT_SUB[self.fonte]

    @property
    def dois_streams(self) -> bool:
        return self.fonte == "hibrido"

    def rtsp_url(self, channel: int, subtype: int) -> str:
        """URL RTSP do canal (padrão Intelbras/Dahua). Senha embutida na URL."""
        auth = f"{self.user}:{self.password}@" if self.password else ""
        return (
            f"rtsp://{auth}{self.host}:{self.rtsp_port}"
            f"/cam/realmonitor?channel={channel}&subtype={subtype}"
        )

    def safe_rtsp_url(self, channel: int, subtype: int) -> str:
        """Mesma URL com a senha mascarada, para log."""
        return self.mascara(self.rtsp_url(channel, subtype))

    def mascara(self, texto: str) -> str:
        """Tira a senha de qualquer texto que vá para log/painel.

        Erros do FFmpeg/PyAV citam a URL RTSP inteira, com a senha embutida.
        """
        return texto.replace(self.password, "***") if self.password else texto


def _hwaccel() -> str:
    v = os.environ.get("ZELO_HWACCEL", "software").strip().lower()
    return "" if v in ("", "software", "cpu", "off") else v


def load_config() -> Config:
    fonte = os.environ.get("ZELO_VIDEO_FONTE", "principal").strip().lower()
    if fonte not in FONTES:
        fonte = "principal"
    channels = _int("DVR_CHANNELS", 4)
    return Config(
        host=os.environ.get("DVR_HOST", ""),
        user=os.environ.get("DVR_USER", "admin"),
        password=os.environ.get("DVR_PASSWORD", ""),
        channels=channels,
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
        ignorar=_caixas_ignoradas(channels),
        zoom={ch: cs[0] for ch, cs in _caixas_ignoradas(channels, "ZELO_ZOOM").items()},
    )
