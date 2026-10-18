"""Heurística do farol: veículo que vira só clarão no infravermelho.

À noite, em IR, um carro de farol alto estoura a imagem (branco puro) e nenhum
modelo o reconhece — no canal 1 o mesmo carro aparece no canal 2 segundos depois
e é detectado lá. O clarão em si é o sinal: uma mancha saturada grande que *não*
estava na cena (poste e luminoso ficam no fundo aprendido) e que dura mais que um
piscar. Usa a miniatura de luminância do portão de movimento (já calculada) e uma
rotulação de componentes: ~0,1 ms por detecção. Só roda em canal em IR, com a chave
de veículos ligada e quando o modelo não achou veículo (decidido pelo chamador).

Medido nas gravações de 09/10 (canal 1, 8,5 min de noite): pegou os 3 carros de
clarão conhecidos e mais 4 carros reais de farol que nenhum modelo via; 0 falsos.
"""

from __future__ import annotations

import cv2
import numpy as np

from .model import Detection

# Miniatura 160x90 de luminância (Y): no IR é a própria imagem.
_SATURADO = 245
# Fundo aprendido: média móvel da máscara saturada. 0,01 por detecção a 5/s ≈ 20 s
# de memória: luz fixa entra no fundo, um carro passando (2–6 s) não.
_ALFA = 0.01
_NO_FUNDO = 0.3
# Mancha nova mínima (fração do quadro) e máxima (acima disso é o IR/exposição
# mudando a imagem inteira, não um farol).
_AREA_MIN = 0.006
_AREA_MAX = 0.35
# Quadros de detecção seguidos com a mancha (5/s: 2 = 0,4 s) antes de acusar.
_SEGUIDOS = 2


class Farol:
    """Estado por canal (o fundo aprendido é da câmera)."""

    def __init__(self) -> None:
        self._fundo: np.ndarray | None = None
        self._seguidos = 0

    def reinicia(self) -> None:
        # Saiu do IR ou a câmera trocou: o fundo antigo não vale mais.
        self._fundo = None
        self._seguidos = 0

    def avalia(self, mini: np.ndarray, procura: bool = True) -> Detection | None:
        """mini = luminância reduzida (uint8). procura=False só aprende o fundo."""
        sat = (mini >= _SATURADO).astype(np.float32)
        if self._fundo is None or self._fundo.shape != sat.shape:
            self._fundo = sat
            return None
        nova = ((sat > 0) & (self._fundo < _NO_FUNDO)).astype(np.uint8)
        # Aprende depois de comparar: o próprio clarão entra devagar no fundo.
        cv2.accumulateWeighted(sat, self._fundo, _ALFA)
        mh, mw = mini.shape
        total = int(nova.sum())
        if not procura or total < _AREA_MIN * mw * mh or total > _AREA_MAX * mw * mh:
            self._seguidos = 0
            return None
        _, _, stats, _ = cv2.connectedComponentsWithStats(nova, connectivity=8)
        i = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        x, y, w, h, area = (int(v) for v in stats[i])
        if area < _AREA_MIN * mw * mh:
            self._seguidos = 0
            return None
        self._seguidos += 1
        if self._seguidos < _SEGUIDOS:
            return None
        # O farol fica na frente do carro: a caixa cresce em volta do clarão.
        cx, cy = (x + w / 2) / mw, (y + h / 2) / mh
        bw, bh = max(w * 1.6 / mw, 0.08), max(h * 1.6 / mh, 0.08)
        x1, y1 = max(0.0, cx - bw / 2), max(0.0, cy - bh / 2)
        x2, y2 = min(1.0, cx + bw / 2), min(1.0, cy + bh / 2)
        # Confiança proporcional ao tamanho do clarão, limitada: é indício, não modelo.
        conf = min(0.6, 0.3 + area / (mw * mh))
        return Detection(cls="CARRO", conf=conf, x=x1, y=y1, w=x2 - x1, h=y2 - y1)
