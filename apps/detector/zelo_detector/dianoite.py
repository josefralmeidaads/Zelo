"""Modelo por canal conforme a imagem: colorida (dia) ou infravermelho (noite).

Com ZELO_MODEL_NOITE definido, cada canal troca sozinho para o modelo da noite
quando a câmera entra em IR. Decide pela imagem, não pelo relógio: o IR liga em
horários diferentes por câmera (área sombreada liga antes) e um canal com rua
iluminada continua colorido à noite, onde o modelo leve já basta.

O modelo da noite só fica carregado enquanto algum canal está em IR: de dia a
RAM e a GPU ficam iguais às do modelo único (com os dois carregados eram
+150–170 MB o dia inteiro, numa máquina de 8 GB que já fica com pouca folga).
"""

from __future__ import annotations

import sys
import threading
import time

import cv2
import numpy as np

from .model import Detection, Model

# Desvio médio da crominância (Cr/Cb) em relação ao neutro. Medido neste DVR:
# IR 0,07–1,07; colorido 5,1–11,9. Histerese para não alternar na transição.
_ENTRA_NOITE = 2.0
_VOLTA_DIA = 3.0
_INTERVALO_S = 5.0
# Sem nenhum canal em IR por esse tempo, libera o modelo da noite. Longo o
# bastante para nuvem/farol não ficar carregando e descarregando.
_LIBERA_S = 600.0


def _croma(img: np.ndarray) -> float:
    # Miniatura: a medida é global e assim custa microssegundos.
    mini = cv2.resize(img, (64, 36), interpolation=cv2.INTER_AREA)
    ycc = cv2.cvtColor(mini, cv2.COLOR_BGR2YCrCb).astype(np.int16)
    return float(np.abs(ycc[..., 1:] - 128).mean())


class SobDemanda:
    """Modelo da noite compartilhado pelos canais, carregado no 1º canal em IR."""

    def __init__(self, nome: str, device: str) -> None:
        self.nome = nome
        self._device = device
        self._lock = threading.Lock()
        self._modelo: Model | None = None
        self._em_ir: set[int] = set()
        self._livre_desde = time.monotonic()
        # False = modo "YOLO26n" escolhido no painel: ninguém usa o modelo da noite.
        self.ativo = True

    def define_ativo(self, ativo: bool) -> None:
        with self._lock:
            self.ativo = ativo
            if not ativo:
                self._em_ir.clear()
                self._livre_desde = time.monotonic()
                if self._modelo is not None:
                    # Libera já (não espera _LIBERA_S): quem escolhe 26n quer a RAM de volta.
                    self._modelo = None
                    print(f"[detector] {self.nome} liberado (modo YOLO26n)", file=sys.stderr)

    def entra(self, canal: int) -> Model | None:
        with self._lock:
            if not self.ativo:
                return None  # trocaram para 26n enquanto este canal decidia
            self._em_ir.add(canal)
            if self._modelo is None:
                t = time.perf_counter()
                self._modelo = Model(self.nome, self._device)
                ms = (time.perf_counter() - t) * 1000
                print(f"[detector] {self.nome} carregado ({ms:.0f} ms)", file=sys.stderr)
            return self._modelo

    def sai(self, canal: int) -> None:
        with self._lock:
            self._em_ir.discard(canal)
            if not self._em_ir:
                self._livre_desde = time.monotonic()

    def manutencao(self) -> None:
        with self._lock:
            ocioso = time.monotonic() - self._livre_desde
            if self._modelo is not None and not self._em_ir and ocioso > _LIBERA_S:
                # Quem estiver no meio de um infer segura a própria referência.
                self._modelo = None
                print(f"[detector] {self.nome} liberado (nenhum canal em IR)", file=sys.stderr)


class Seletor:
    """Fachada com a mesma interface do Model (infer/device/name), uma por canal."""

    def __init__(self, canal: int, dia: Model, noite: SobDemanda | None) -> None:
        self._canal = canal
        self._dia = dia
        self._noite = noite
        self._modelo_noite: Model | None = None
        self._proxima = 0.0

    @property
    def device(self) -> str:
        return self._dia.device

    @property
    def name(self) -> str:
        return (self._modelo_noite or self._dia).name

    def infer(self, frame: np.ndarray) -> list[Detection]:
        if self._noite is not None and not self._noite.ativo:
            self._modelo_noite = None  # solta a referência para o modelo sair da memória
        elif self._noite is not None:
            agora = time.monotonic()
            if agora >= self._proxima:
                self._proxima = agora + _INTERVALO_S
                self._decide(_croma(frame))
            m = self._modelo_noite
            if m is not None:
                return m.infer(frame)
        return self._dia.infer(frame)

    def _decide(self, croma: float) -> None:
        assert self._noite is not None
        if self._modelo_noite is not None and croma > _VOLTA_DIA:
            self._modelo_noite = None
            self._noite.sai(self._canal)
        elif self._modelo_noite is None and croma < _ENTRA_NOITE:
            self._modelo_noite = self._noite.entra(self._canal)
        self._noite.manutencao()
