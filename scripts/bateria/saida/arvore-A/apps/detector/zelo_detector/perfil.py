"""Medidor de CPU por etapa do detector (14/10). Só para medir: ZELO_PERFIL=<segundos> liga.

Embrulha, na partida, as funções que gastam CPU (decodificar, converter para BGR, olhar o
movimento, inferir, avisos, JPEG do ao vivo, recodificar H.264, repassar H.264, ponte) e soma o
tempo de CPU da própria thread (`time.thread_time`, não o relógio: espera de rede não conta). A
cada <segundos> escreve no registro quanto cada etapa custou, em % de um núcleo, e quanto da CPU
do processo ficou fora delas (threads do OpenVINO, do PyAV e o resto).

Desligado (padrão): nada é embrulhado, custo zero. Ligado: ~1 µs por chamada medida.
"""

from __future__ import annotations

import functools
import os
import sys
import threading
import time

CADA_S = float(os.environ.get("ZELO_PERFIL", "0") or 0)
_acum: dict[str, list[float]] = {}  # etapa -> [cpu em s, chamadas]
_trava = threading.Lock()
_dentro = threading.local()  # etapas aninhadas: só a de fora conta (sem contar duas vezes)


def _embrulha(nome_de, f):
    @functools.wraps(f)
    def medida(*args, **kw):
        if getattr(_dentro, "n", 0):
            return f(*args, **kw)
        _dentro.n = 1
        t = time.thread_time()
        try:
            return f(*args, **kw)
        finally:
            gasto = time.thread_time() - t
            _dentro.n = 0
            nome = nome_de(args) if callable(nome_de) else nome_de
            with _trava:
                a = _acum.setdefault(nome, [0.0, 0])
                a[0] += gasto
                a[1] += 1

    return medida


def _relata() -> None:
    proc0, t0 = time.process_time(), time.time()
    while True:
        time.sleep(CADA_S)
        proc1, t1 = time.process_time(), time.time()
        dt = t1 - t0
        with _trava:
            itens = sorted(_acum.items(), key=lambda kv: -kv[1][0])
            _acum.clear()
        total = (proc1 - proc0) / dt * 100
        medido = sum(v[0] for _, v in itens) / dt * 100
        linhas = [f"[perfil] {time.strftime('%H:%M:%S')} {dt:.0f} s: processo {total:.1f}% de um núcleo; medido {medido:.1f}%"]
        for nome, (cpu, n) in itens:
            linhas.append(f"[perfil]   {cpu / dt * 100:5.1f}%  {nome}  ({n / dt:.0f}/s, {cpu / max(n, 1) * 1000:.2f} ms)")
        linhas.append(f"[perfil]   {total - medido:5.1f}%  fora das etapas (threads do OpenVINO/PyAV, resto)")
        print("\n".join(linhas), file=sys.stderr, flush=True)
        proc0, t0 = proc1, t1


def instala() -> None:
    """Embrulha as etapas (chamado no começo do detector, só com ZELO_PERFIL)."""
    if CADA_S <= 0:
        return
    from . import camera, model
    from .avisos import AvisosCamera

    def papel(args) -> str:
        s = args[0]
        if s.sub == s.canal.detect_sub == s.canal.display_sub:
            return "decodificar (um stream)"
        return "decodificar detecção" if s.sub == s.canal.detect_sub else "decodificar ao vivo"

    camera._Stream._decodifica = _embrulha(papel, camera._Stream._decodifica)
    camera._Stream._repassar = _embrulha("repassar H.264", camera._Stream._repassar)
    camera._bgr = _embrulha("converter para BGR", camera._bgr)
    camera.mini_luma = _embrulha("movimento (miniatura)", camera.mini_luma)
    model.Model.infer = _embrulha("inferir (pré + modelo + pós)", model.Model.infer)
    AvisosCamera.atualiza = _embrulha("avisos e zonas", AvisosCamera.atualiza)
    camera.Canal._emite = _embrulha("JPEG do ao vivo", camera.Canal._emite)
    camera.Canal._recodifica = _embrulha("recodificar H.264", camera.Canal._recodifica)
    camera.Canal._emite_ponte = _embrulha("ponte", camera.Canal._emite_ponte)
    camera.Canal._foto_final = _embrulha("foto ao fechar", camera.Canal._foto_final)
    threading.Thread(target=_relata, name="perfil", daemon=True).start()
    print(f"[perfil] ligado: relatório a cada {CADA_S:.0f} s", file=sys.stderr, flush=True)
