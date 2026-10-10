"""Grava o stream de detecção (principal) de um canal, sem recodificar, para análise.

Uso: uv run python -m zelo_detector.gravar <canal> <minutos>
Copia os pacotes H.265 direto para um .mkv (remux): CPU quase zero, mesma imagem
que o detector vê. Saída em apps/detector/gravacoes/ (fora do git: imagens do cliente).
"""

from __future__ import annotations

import sys
import time
from datetime import datetime
from pathlib import Path

import av

from .config import load_config

PASTA = Path(__file__).resolve().parents[1] / "gravacoes"


def main() -> int:
    canal = int(sys.argv[1])
    minutos = float(sys.argv[2]) if len(sys.argv) > 2 else 10
    cfg = load_config()
    PASTA.mkdir(exist_ok=True)
    destino = PASTA / f"canal{canal}-{datetime.now():%Y%m%d-%H%M}.mkv"
    entrada = av.open(
        cfg.rtsp_url(canal, cfg.detect_sub),
        options={"rtsp_transport": "tcp", "stimeout": "5000000"},
        timeout=8,
    )
    vin = entrada.streams.video[0]
    saida = av.open(str(destino), "w")
    vout = saida.add_stream_from_template(vin)
    fim = time.monotonic() + minutos * 60
    n = 0
    primeiro = None
    ultimo = -1
    try:
        for pkt in entrada.demux(vin):
            if time.monotonic() >= fim:
                break
            if pkt.dts is None or pkt.size == 0:
                continue
            if primeiro is None:
                if not pkt.is_keyframe:
                    continue  # começa num keyframe: o arquivo abre limpo
                primeiro = pkt.dts
            pkt.dts -= primeiro
            if pkt.pts is not None:
                pkt.pts -= primeiro
            # Depois de oscilação da rede o RTSP pode mandar dts repetido ou para trás:
            # o .mkv recusa ("Invalid argument") e a gravação parava. Pula só esse pacote.
            if pkt.dts <= ultimo:
                continue
            ultimo = pkt.dts
            pkt.stream = vout
            try:
                saida.mux(pkt)
            except av.error.ArgumentError:
                continue
            n += 1
    finally:
        saida.close()
        entrada.close()
    print(f"canal {canal}: {n} quadros, {destino.stat().st_size / 1e6:.1f} MB -> {destino.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
