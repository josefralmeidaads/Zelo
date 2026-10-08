"""Entrada do detector. Sobe um worker por canal e lê comandos (toggle) do stdin."""

from __future__ import annotations

import json
import sys
import threading

from .camera import CameraWorker, ChannelState, emit
from .config import load_config
from .model import Model


def _read_commands(states: dict[int, ChannelState], channels: int) -> None:
    """Lê linhas JSON do stdin: {"type":"toggle","group":...,"enabled":...,"channel"?:n}."""
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("type") != "toggle":
            continue
        group = msg.get("group")
        enabled = bool(msg.get("enabled"))
        targets = [msg["channel"]] if "channel" in msg else list(range(1, channels + 1))
        for ch in targets:
            st = states.get(ch)
            if st and group in ("pessoas", "veiculos"):
                setattr(st.toggles, group, enabled)


def main() -> int:
    cfg = load_config()
    if not cfg.host:
        print("DVR_HOST vazio no .env — nada a conectar", file=sys.stderr)

    try:
        model = Model(cfg.model, cfg.device)
    except FileNotFoundError as err:
        print(str(err), file=sys.stderr)
        return 1

    print(f"[detector] modelo={cfg.model} device={model.device} canais={cfg.channels}", file=sys.stderr)

    states: dict[int, ChannelState] = {}
    workers: list[CameraWorker] = []
    for ch in range(1, cfg.channels + 1):
        st = ChannelState()
        states[ch] = st
        w = CameraWorker(cfg, ch, model, st)
        workers.append(w)
        w.start()

    cmd_thread = threading.Thread(
        target=_read_commands, args=(states, cfg.channels), daemon=True
    )
    cmd_thread.start()

    try:
        for w in workers:
            w.join()
    except KeyboardInterrupt:
        for w in workers:
            w.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
