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

from . import auto as _auto
from .auto import RAM_PARTIDA_MB, Auto
from .model import Detection, Model, sozinho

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


class Dia:
    """Modelo do dia, compartilhado pelos canais. Carregado na partida (é o caso comum),
    mas liberado no "26s sempre", em que nenhum canal o usa: cada modelo ocupa ~110–125 MB
    (medido) e com os dois carregados o 26s custava +130 MB sobre o híbrido."""

    def __init__(self, nome: str, device: str) -> None:
        self.nome = nome
        self._device = device
        self._lock = threading.Lock()
        self._modelo: Model | None = Model(nome, device)
        self.device = self._modelo.device

    def get(self) -> Model:
        m = self._modelo
        if m is None:
            with self._lock:
                if self._modelo is None:
                    t = time.perf_counter()
                    self._modelo = Model(self.nome, self._device)
                    ms = (time.perf_counter() - t) * 1000
                    print(f"[detector] {self.nome} carregado ({ms:.0f} ms)", file=sys.stderr)
                m = self._modelo
        return m

    def libera(self) -> None:
        with self._lock:
            if self._modelo is not None:
                # Solta sem ninguém inferindo (model.sozinho): o modelo e os InferRequests
                # dele são destruídos aqui, não no meio da inferência de outra câmera.
                with sozinho():
                    self._modelo = None
                print(f"[detector] {self.nome} liberado (modo 26s)", file=sys.stderr)


class SobDemanda:
    """Modelo da noite compartilhado pelos canais, carregado no 1º canal em IR."""

    def __init__(self, nome: str, device: str) -> None:
        self.nome = nome
        self._device = device
        self._lock = threading.Lock()
        self._modelo: Model | None = None
        self._em_ir: set[int] = set()
        self._livre_desde = time.monotonic()
        # Modo efetivo: "n" = ninguém usa o modelo da noite; "hibrido" = só canais em
        # IR; "s" = todos, dia e noite (sem medir a crominância). No "auto" do painel,
        # quem escolhe o efetivo é o Auto, pela folga da máquina.
        self.efetivo = "hibrido"
        self.ativo = True
        self.sempre = False
        self.auto: Auto | None = None
        # Muda a cada troca de modo: o Seletor reavalia já, sem esperar _INTERVALO_S.
        self.versao = 0
        self.dia: Dia | None = None  # liberado no "26s sempre" (definido no __main__)

    def define_modo(self, modo: str) -> None:
        if modo == "auto":
            # Parte no 26s quando há RAM para carregá-lo sem chegar à crítica (13/10, noite): é o
            # modo em que o Auto passa o dia, e partir no híbrido deixava a produção no 26n depois
            # de um reinício com a máquina apertada (subir pede 550 MB livres). Sem essa folga,
            # começa no híbrido e a folga decide.
            primeira = self.auto is None
            self.auto = self.auto or Auto()
            if primeira and self.efetivo != "s" and _auto.ram_livre_mb() > RAM_PARTIDA_MB:
                self._aplica("s")
            else:
                self._aplica(self.efetivo if self.efetivo in ("hibrido", "s") else "hibrido")
        else:
            self.auto = None
            self._aplica(modo)

    def ajusta(self, dia: str) -> None:
        """Chamado a cada inferência no modo auto; só faz algo a cada tick do Auto."""
        auto = self.auto
        if auto is not None and (novo := auto.decide(self.efetivo, dia, self.nome)):
            self._aplica(novo)

    def _aplica(self, modo: str) -> None:
        with self._lock:
            self.efetivo = modo
            ativo = modo in ("hibrido", "s")
            self.ativo = ativo
            self.sempre = modo == "s"
            self.versao += 1
            if self.sempre and self.dia is not None:
                # Cada canal troca para o 26s na própria próxima inferência (versao mudou),
                # antes de inferir: ninguém mais pede o modelo do dia.
                self.dia.libera()
            if not ativo:
                self._em_ir.clear()
                self._livre_desde = time.monotonic()
                if self._modelo is not None:
                    # Libera já (não espera _LIBERA_S): quem escolhe 26n quer a RAM de volta.
                    with sozinho():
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
                with sozinho():
                    self._modelo = None
                print(f"[detector] {self.nome} liberado (nenhum canal em IR)", file=sys.stderr)


class Seletor:
    """Fachada com a mesma interface do Model (infer/device/name), uma por canal."""

    def __init__(self, canal: int, dia: Dia, noite: SobDemanda | None) -> None:
        self._canal = canal
        self._dia = dia
        self._noite = noite
        self._modelo_noite: Model | None = None
        self._proxima = 0.0
        self._versao = -1
        # Câmera em IR agora (pela crominância). Medido em todo modo: a heurística do
        # farol usa, e no "26s sempre" o modelo não diz se é noite.
        self.em_ir = False

    @property
    def device(self) -> str:
        return self._dia.device

    @property
    def name(self) -> str:
        m = self._modelo_noite
        return m.name if m is not None else self._dia.nome

    def infer(self, frame: np.ndarray, conf_th: float = 0.35) -> list[Detection]:
        noite = self._noite
        if noite is None or noite.auto is None:
            return self._infer(frame, conf_th)
        # Modo auto: mede a latência real (com a disputa entre câmeras) para o Auto.
        t = time.perf_counter()
        dets = self._infer(frame, conf_th)
        ms = (time.perf_counter() - t) * 1000
        auto = noite.auto
        if auto is not None:
            auto.registra(self.name, ms, any(d.cls == "PESSOA" for d in dets))
        noite.ajusta(self._dia.nome)
        return dets

    def infer_extra(self, frame: np.ndarray, conf_th: float = 0.35) -> list[Detection]:
        """Inferência extra (zoom) com o modelo em uso, sem decidir dia/noite nem medir."""
        return self._modelo().infer(frame, conf_th)

    def _modelo(self) -> Model:
        """Modelo a usar agora. Se o modo virou "26s sempre" entre a decisão deste canal e a
        inferência, pega o 26s em vez de pedir o do dia: pedir recarregava o 26n que acabou
        de ser liberado, e ele ficava na memória à toa até o próximo reinício (visto em 2 de
        12 partidas em 12/10; os dois carregados custam ~65 MB a mais)."""
        m = self._modelo_noite
        if m is None and self._noite is not None and self._noite.sempre:
            self._decide(True)
            m = self._modelo_noite
        return m or self._dia.get()

    def _infer(self, frame: np.ndarray, conf_th: float = 0.35) -> list[Detection]:
        noite = self._noite
        agora = time.monotonic()
        mudou_modo = noite is not None and self._versao != noite.versao
        if agora >= self._proxima or mudou_modo:
            self._proxima = agora + _INTERVALO_S
            croma = _croma(frame)  # microssegundos, a cada 5 s
            if self.em_ir and croma > _VOLTA_DIA:
                self.em_ir = False
            elif not self.em_ir and croma < _ENTRA_NOITE:
                self.em_ir = True
            if noite is not None:
                self._versao = noite.versao
                if noite.ativo:
                    # "26s sempre": modelo da noite em todo canal, IR ou não.
                    self._decide(noite.sempre or self.em_ir)
        if noite is not None and not noite.ativo and self._modelo_noite is not None:
            with sozinho():
                self._modelo_noite = None  # solta a referência para o modelo sair da memória
        return self._modelo().infer(frame, conf_th)

    def _decide(self, quer_noite: bool) -> None:
        assert self._noite is not None
        if self._modelo_noite is not None and not quer_noite:
            with sozinho():
                self._modelo_noite = None
            self._noite.sai(self._canal)
        elif self._modelo_noite is None and quer_noite:
            self._modelo_noite = self._noite.entra(self._canal)
        self._noite.manutencao()
