"""Cão de guarda do detector: stream travado derruba o processo com o despejo das threads.

Rodar (dentro de apps/detector): PYTHONPATH=. .venv/Scripts/python tests/test_vigia.py
"""

import subprocess
import sys
import textwrap

FILHO = textwrap.dedent(
    """
    import threading, time
    from zelo_detector.__main__ import _vigia

    class Stream(threading.Thread):
        def __init__(self, trava):
            super().__init__(daemon=True)
            self.sinal = time.time()
            self.trava = trava
        def run(self):
            while True:
                if not self.trava or time.time() - T0 < 1.0:
                    self.sinal = time.time()  # stream saudável: dá sinal
                time.sleep(0.05)

    class Canal:
        def __init__(self, s):
            self.s = s
        def travado(self, agora, limite):
            return self.s.is_alive() and agora - self.s.sinal > limite

    import zelo_detector.__main__ as m
    m._VIGIA_CADA_S = 0.2
    T0 = time.time()
    s = Stream(TRAVA)
    s.start()
    threading.Thread(target=_vigia, args=({1: Canal(s)}, 1.5), daemon=True).start()
    time.sleep(6)
    print("SOBREVIVEU")
    """
)


def _roda(trava: bool) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-c", FILHO.replace("TRAVA", str(trava))],
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_stream_saudavel_nao_derruba() -> None:
    r = _roda(False)
    assert "SOBREVIVEU" in r.stdout, r.stderr[-400:]
    assert r.returncode == 0


def test_stream_travado_despeja_e_encerra() -> None:
    r = _roda(True)
    assert "SOBREVIVEU" not in r.stdout
    assert r.returncode != 0
    assert "Timeout" in r.stderr and "Thread" in r.stderr, r.stderr[-400:]


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
