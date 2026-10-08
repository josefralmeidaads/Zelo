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


@dataclass(frozen=True)
class Config:
    host: str
    user: str
    password: str
    channels: int
    subtype: int
    rtsp_port: int
    model: str
    device: str  # AUTO | CPU | GPU
    detect_fps: int

    def rtsp_url(self, channel: int) -> str:
        """URL RTSP do canal (padrão Intelbras/Dahua). Senha embutida na URL."""
        auth = f"{self.user}:{self.password}@" if self.password else ""
        return (
            f"rtsp://{auth}{self.host}:{self.rtsp_port}"
            f"/cam/realmonitor?channel={channel}&subtype={self.subtype}"
        )

    def safe_rtsp_url(self, channel: int) -> str:
        """Mesma URL com a senha mascarada, para log."""
        return self.rtsp_url(channel).replace(f":{self.password}@", ":***@") if self.password else self.rtsp_url(channel)


def load_config() -> Config:
    return Config(
        host=os.environ.get("DVR_HOST", ""),
        user=os.environ.get("DVR_USER", "admin"),
        password=os.environ.get("DVR_PASSWORD", ""),
        channels=_int("DVR_CHANNELS", 4),
        subtype=_int("DVR_SUBTYPE", 1),
        rtsp_port=_int("DVR_RTSP_PORT", 554),
        model=os.environ.get("ZELO_MODEL", "yolo26n"),
        device=os.environ.get("ZELO_DEVICE", "AUTO"),
        detect_fps=_int("ZELO_DETECT_FPS", 5),
    )
