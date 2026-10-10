"""Avisos de pessoa por câmera: uma visita = um aviso.

Roda só nas câmeras marcadas para avisar (o gateway manda a lista). Usa as caixas que a
detecção já produziu: nenhuma inferência nem conexão a mais. O custo por inferência é
contar PESSOA na lista; a foto (recorte + nitidez + JPEG) só nos ~2 s após a entrada.

- Entrou: PESSOA em 2 das últimas 3 inferências (corta falso positivo de um quadro).
- Foto: nos primeiros FOTO_S, o melhor quadro por nº de pessoas, depois área (mais perto)
  ponderada pela nitidez (variância do Laplaciano; tremido perde). Várias pessoas: recorte
  da união das caixas, todas na foto.
- Saiu: nenhuma PESSOA por SAI_S. Voltou em até JUNTA_S: mesma visita (sem aviso novo). A
  saída só é emitida depois de JUNTA_S sem volta: uma saída por visita (no máximo 2 pushes
  por visita: entrada com som, saída em silêncio). Medido: sem isso, 8 saídas para 3 avisos.
- Teto: no máximo MAX_VISITAS avisos por câmera em JANELA_S (o resto não avisa).
"""

from __future__ import annotations

import base64
from collections import deque

import cv2
import numpy as np

SAI_S = 15.0
JUNTA_S = 30.0
FOTO_S = 2.0
FOTO_MAX_S = 6.0  # sem quadro inferido com pessoa até aqui: avisa sem foto
MAX_VISITAS = 6
JANELA_S = 600.0
_NITIDO = 120.0  # variância do Laplaciano a partir da qual a foto conta como nítida
_LARGURA = 640


def _uniao(pessoas: list[dict]) -> tuple[float, float, float, float]:
    x1 = min(d["x"] for d in pessoas)
    y1 = min(d["y"] for d in pessoas)
    x2 = max(d["x"] + d["w"] for d in pessoas)
    y2 = max(d["y"] + d["h"] for d in pessoas)
    return x1, y1, x2, y2


def _recorte(img: np.ndarray, pessoas: list[dict]) -> np.ndarray:
    h, w = img.shape[:2]
    x1, y1, x2, y2 = _uniao(pessoas)
    # Margem de 35% e no mínimo 1/3 da largura: dá contexto (onde a pessoa está).
    mx, my = (x2 - x1) * 0.35, (y2 - y1) * 0.35
    cx = (x1 + x2) / 2
    meia = max((x2 - x1) / 2 + mx, 1 / 6)
    a, b = max(0.0, cx - meia), min(1.0, cx + meia)
    c, d = max(0.0, y1 - my), min(1.0, y2 + my)
    return img[int(c * h) : int(d * h), int(a * w) : int(b * w)]


def _pontua(img: np.ndarray, pessoas: list[dict]) -> tuple[float, np.ndarray]:
    corte = _recorte(img, pessoas)
    cinza = cv2.cvtColor(corte, cv2.COLOR_BGR2GRAY)
    if cinza.shape[1] > 256:  # nitidez numa versão pequena: custo de microssegundos
        cinza = cv2.resize(cinza, (256, int(cinza.shape[0] * 256 / cinza.shape[1])))
    nitidez = float(cv2.Laplacian(cinza, cv2.CV_16S).var())
    area = sum(d["w"] * d["h"] for d in pessoas)
    return len(pessoas) * 10.0 + area * min(1.0, nitidez / _NITIDO), corte


def _jpeg(corte: np.ndarray) -> str:
    if corte.shape[1] > _LARGURA:
        corte = cv2.resize(corte, (_LARGURA, int(corte.shape[0] * _LARGURA / corte.shape[1])))
    ok, buf = cv2.imencode(".jpg", corte, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""


class Presenca:
    def __init__(self, canal: int) -> None:
        self._canal = canal
        self._hist: deque[bool] = deque(maxlen=3)
        self._dentro = False
        self._visita: str | None = None
        self._inicio = 0.0
        self._ultima = 0.0
        self._saiu_em = -1e9
        self._avisou = False
        self._saida_pendente = False
        self._foto_ate = 0.0
        self._melhor: tuple[float, np.ndarray, int] | None = None
        self._visitas: deque[float] = deque()

    def reinicia(self) -> None:
        self._hist.clear()
        self._dentro = False
        self._visita = None
        self._melhor = None

    def atualiza(self, lista: list[dict], agora: float, img: np.ndarray | None) -> dict | None:
        pessoas = [d for d in lista if d["cls"] == "PESSOA"]
        self._hist.append(bool(pessoas))
        if pessoas:
            self._ultima = agora

        if not self._dentro:
            if sum(self._hist) < 2:
                if self._saida_pendente and agora - self._saiu_em > JUNTA_S:
                    self._saida_pendente = False  # não voltou: agora a visita acabou
                    return {
                        "type": "pessoa",
                        "channel": self._canal,
                        "fase": "saiu",
                        "visita": self._visita,
                        "ts": int(self._inicio * 1000),
                        "duracaoS": round(self._ultima - self._inicio),
                    }
                return None
            self._dentro = True
            if self._visita and agora - self._saiu_em <= JUNTA_S:
                self._saida_pendente = False
                return None  # voltou logo: mesma visita, sem aviso novo
            self._saida_pendente = False
            while self._visitas and agora - self._visitas[0] > JANELA_S:
                self._visitas.popleft()
            self._visita = f"{self._canal}-{int(agora * 1000)}"
            self._inicio = agora
            self._melhor = None
            self._avisou = False
            if len(self._visitas) >= MAX_VISITAS:
                self._foto_ate = float("inf")  # teto atingido: acompanha, mas não avisa
                return None
            self._visitas.append(agora)
            self._foto_ate = agora + FOTO_S

        if not self._avisou and self._foto_ate != float("inf"):
            if img is not None and pessoas:
                pontos, corte = _pontua(img, pessoas)
                if self._melhor is None or pontos > self._melhor[0]:
                    self._melhor = (pontos, corte, len(pessoas))
            pronto = agora >= self._foto_ate and self._melhor is not None
            if pronto or agora >= self._inicio + FOTO_MAX_S:
                self._avisou = True
                n = self._melhor[2] if self._melhor else len(pessoas)
                foto = _jpeg(self._melhor[1]) if self._melhor else ""
                self._melhor = None
                return {
                    "type": "pessoa",
                    "channel": self._canal,
                    "fase": "entrou",
                    "visita": self._visita,
                    "ts": int(self._inicio * 1000),
                    "pessoas": max(1, n),
                    "jpeg": foto,
                }

        if agora - self._ultima >= SAI_S:
            self._dentro = False
            self._saiu_em = agora
            self._saida_pendente = self._avisou  # confirma depois de JUNTA_S sem volta
        return None
