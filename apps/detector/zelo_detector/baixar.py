"""Baixa um trecho gravado pelo próprio DVR (loadfile.cgi) para avaliar detecção.

Uso: python -m zelo_detector.baixar <rotulo> "AAAA-MM-DD HH:MM:SS" "AAAA-MM-DD HH:MM:SS" 1,2
Saída: apps/detector/gravacoes/dvr-<rotulo>-canal<N>.dav (fora do git: imagens do cliente).
Uma requisição por canal, sequencial: não disputa o link do site com o ao vivo.
"""

from __future__ import annotations

import sys
import time
import urllib.request
from pathlib import Path

from .config import load_config

PASTA = Path(__file__).resolve().parents[1] / "gravacoes"


def main() -> int:
    rotulo, ini, fim, canais = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    cfg = load_config()
    base = f"http://{cfg.host}"
    mgr = urllib.request.HTTPPasswordMgrWithDefaultRealm()
    mgr.add_password(None, base, cfg.user, cfg.password)
    op = urllib.request.build_opener(urllib.request.HTTPDigestAuthHandler(mgr))
    PASTA.mkdir(exist_ok=True)
    for canal in (int(c) for c in canais.split(",")):
        destino = PASTA / f"dvr-{rotulo}-canal{canal}.dav"
        # O DVR quer data com %20 e dois-pontos literais (com : codificado devolve 400).
        url = (
            f"{base}/cgi-bin/loadfile.cgi?action=startLoad&channel={canal}"
            f"&startTime={ini.replace(' ', '%20')}&endTime={fim.replace(' ', '%20')}&subtype=0"
        )
        t = time.perf_counter()
        try:
            with op.open(url, timeout=120) as r, open(destino, "wb") as f:
                while bloco := r.read(1 << 16):
                    f.write(bloco)
        except Exception as err:  # noqa: BLE001
            print(f"canal {canal}: {cfg.mascara(str(err))[:120]}", file=sys.stderr)
            continue
        mb = destino.stat().st_size / 1e6
        print(f"{destino.name}: {mb:.1f} MB em {time.perf_counter() - t:.0f} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
