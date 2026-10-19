"""Grava o principal e o substream do MESMO canal ao mesmo tempo, com a hora de chegada de cada pacote
(16/10: a caixa vem do principal e é pintada no substream; mede-se se os dois andam juntos).
Copia os pacotes sem decodificar (CPU quase zero). Saída: gravacoes/dois-<canal>-<hora>-{principal,sub}.mkv
e .json com [hora de chegada (s, relógio do PC), pts (s)] de cada pacote.
Uso (de apps/detector): .venv/Scripts/python.exe -I ../../scripts/bateria/grava_dois_streams.py <canal> <segundos>
"""

from __future__ import annotations

import json
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "apps" / "detector"))

import av  # noqa: E402

from zelo_detector.config import load_config  # noqa: E402


def grava(url: str, destino: Path, seg: float, marcas: list) -> None:
    entrada = av.open(url, options={"rtsp_transport": "tcp", "stimeout": "5000000"}, timeout=8)
    vin = entrada.streams.video[0]
    saida = av.open(str(destino), "w")
    vout = saida.add_stream_from_template(vin)
    fim = time.time() + seg
    for p in entrada.demux(vin):
        if p.dts is None:
            continue
        marcas.append([time.time(), float(p.pts * vin.time_base) if p.pts is not None else None])
        p.stream = vout
        saida.mux(p)
        if time.time() > fim:
            break
    saida.close()
    entrada.close()


def main() -> int:
    canal, seg = int(sys.argv[1]), float(sys.argv[2])
    cfg = load_config()
    base = RAIZ / "apps" / "detector" / "gravacoes" / f"dois-{canal}-{datetime.now():%Y%m%d-%H%M}"
    marcas: dict[str, list] = {"principal": [], "sub": []}
    fios = [
        threading.Thread(target=grava, args=(cfg.rtsp_url(canal, 0), Path(f"{base}-principal.mkv"), seg, marcas["principal"])),
        threading.Thread(target=grava, args=(cfg.rtsp_url(canal, 1), Path(f"{base}-sub.mkv"), seg, marcas["sub"])),
    ]
    for f in fios:
        f.start()
    for f in fios:
        f.join()
    Path(f"{base}.json").write_text(json.dumps(marcas), encoding="utf-8")
    print(f"{base}: principal {len(marcas['principal'])} pacotes, sub {len(marcas['sub'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
