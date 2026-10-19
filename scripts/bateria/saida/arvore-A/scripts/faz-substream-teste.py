"""Substream de teste parecido com o do DVR de verdade (medido em 11/10: H.264 High, 352x240,
15 q/s, ~194 kbps, quadro-chave a cada 2 s, sem quadros B). Sai em sub2-<gravação>.mkv.
Uso (de apps/detector): .venv/Scripts/python ../../scripts/faz-substream-teste.py <gravações .dav...>
Serve ao teste de rede lenta (docs/specs/video-rede-movel.md): ZELO_ARQUIVO_<n>="<gravação>|<sub2-…mkv>"."""
import sys
from fractions import Fraction
from pathlib import Path

import av

for v in sys.argv[1:]:
    destino = Path(v).with_name("sub2-" + Path(v).stem + ".mkv")
    if destino.exists():
        continue
    ent = av.open(v)
    s = ent.streams.video[0]
    s.thread_type = "AUTO"
    sai = av.open(str(destino), "w")
    codec = "libx264" if "libx264" in av.codecs_available else "h264"
    o = sai.add_stream(codec, rate=15)
    o.width, o.height, o.pix_fmt = 352, 240, "yuv420p"
    o.time_base = Fraction(1, 15)
    o.bit_rate = 190_000
    o.options = {"g": "30", "bf": "0", "sc_threshold": "0", "profile": "high", "preset": "veryfast", "tune": "zerolatency"}
    n = k = 0
    for f in ent.decode(s):
        n += 1
        if n % 2:
            continue
        g = f.reformat(width=352, height=240, format="yuv420p")
        g.pts = k
        g.time_base = Fraction(1, 15)
        g.pict_type = 0
        k += 1
        for p in o.encode(g):
            sai.mux(p)
        if k >= 15 * 180:  # 3 min bastam para o laço
            break
    for p in o.encode():
        sai.mux(p)
    sai.close()
    ent.close()
    print(destino.name, k, "quadros", codec, flush=True)
