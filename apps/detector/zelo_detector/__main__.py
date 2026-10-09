"""Entrada do detector. Sobe um worker por canal e lê comandos (toggle) do stdin."""

from __future__ import annotations

import json
import sys
import threading

from .camera import CameraWorker, ChannelState, emit
from .config import load_config
from .dianoite import Seletor, SobDemanda
from .model import MODELS_DIR, Model


def _read_commands(
    states: dict[int, ChannelState], channels: int, noite: SobDemanda | None
) -> None:
    """Lê linhas JSON do stdin: toggle de grupo e troca de modo (n | hibrido) do painel."""
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("type") == "modo":
            if noite is not None:
                noite.define_ativo(msg.get("modo") == "hibrido")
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
    noite = None
    if cfg.model_noite:
        # Só confere o arquivo agora; carrega quando o 1º canal entrar em IR.
        xml = MODELS_DIR / f"{cfg.model_noite}_openvino_model" / f"{cfg.model_noite}.xml"
        if not xml.exists():
            print(f"modelo da noite não encontrado: {xml}", file=sys.stderr)
            return 1
        noite = SobDemanda(cfg.model_noite, cfg.device)

    extra = f" noite={cfg.model_noite}" if noite else ""
    print(
        f"[detector] modelo={cfg.model}{extra} device={model.device} canais={cfg.channels}",
        file=sys.stderr,
    )

    states: dict[int, ChannelState] = {}
    workers: list[CameraWorker] = []
    for ch in range(1, cfg.channels + 1):
        st = ChannelState()
        states[ch] = st
        # Um Seletor por canal: cada câmera entra em IR na sua hora.
        w = CameraWorker(cfg, ch, Seletor(ch, model, noite), st)
        workers.append(w)
        w.start()

    cmd_thread = threading.Thread(
        target=_read_commands, args=(states, cfg.channels, noite), daemon=True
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
