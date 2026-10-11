"""Zoom: 2ª inferência numa região da câmera, em resolução nativa.

Pessoa ao longe no fundo da rua (canal 1) tem ~15x35 px no quadro 1280x720; reduzido
para a entrada do modelo fica com ~7x17 px, no limite do YOLO, e some. Recortando a
região do fundo (ex.: 640x360 px) e inferindo de novo, ela entra 2x maior.

Medido nas gravações do canal 1 (09–10/10): de dia +14 eventos de pessoa em 8 min, todos
reais (ciclista, motociclistas e pedestres ao fundo); à noite, em IR, quase só falsos
(poste e sombra viram pessoa), por isso o zoom só roda em câmera colorida.

Custo: uma inferência a mais, mas só quando há movimento *dentro* da região (portão
próprio, na miniatura que o portão do quadro já calculou) — ideia do recorte guiado
por movimento, alternativa barata ao SAHI (fatiar a imagem toda).
"""

from __future__ import annotations

import numpy as np

from .config import Caixa
from .model import Detection
from .movimento import Portao

# Caixa do zoom que coincide com uma do quadro inteiro é a mesma coisa: fica a do quadro.
# Mede a sobreposição pela caixa menor, não por IoU: o zoom vê o objeto mais nítido e a
# caixa sai bem menor (ou maior) que a do quadro inteiro; com IoU ≥ 0,4 as duas passavam e
# o painel mostrava o mesmo carro/pessoa duas vezes.
_MESMA = 0.5
# Objeto que ocupa mais que isso do recorte não é "pequeno ao longe": o quadro inteiro já o
# vê. No canal 4 à noite a única caixa falsa do zoom era um "PESSOA" enorme sobre o telhado.
_MAX_AREA = 0.25
# Nem o que vai de cima a baixo do recorte: pessoa desse tamanho o quadro inteiro já vê, e
# no canal 4 à noite a beira do telhado e a quina do muro viravam "PESSOA" com a altura toda
# do recorte (0,35–0,80, piscando): 24 avisos falsos em 20 min em 10/10. A área (22% do
# recorte) passava por pouco no limite acima.
_MAX_ALTURA = 0.8


def _sobrepoe(a: Detection, b: Detection) -> float:
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    return ix * iy / (min(a.w * a.h, b.w * b.h) + 1e-9)


class Zoom:
    def __init__(self, regiao: Caixa) -> None:
        self.regiao = regiao
        self._portao = Portao()

    def precisa(self, mini: np.ndarray, agora: float) -> bool:
        """Movimento dentro da região (ou refresco), olhando só o pedaço da miniatura."""
        x, y, w, h = self.regiao
        mh, mw = mini.shape
        pedaco = mini[int(y * mh) : int((y + h) * mh), int(x * mw) : int((x + w) * mw)]
        return self._portao.precisa_inferir(pedaco, agora)

    def recorte(self, img: np.ndarray) -> np.ndarray:
        x, y, w, h = self.regiao
        ih, iw = img.shape[:2]
        return img[int(y * ih) : int((y + h) * ih), int(x * iw) : int((x + w) * iw)]

    def junta(self, base: list[Detection], dets: list[Detection]) -> list[Detection]:
        """Leva as caixas do recorte para o quadro inteiro e acrescenta só as novas."""
        x, y, w, h = self.regiao
        novas = [
            Detection(d.cls, d.conf, x + d.x * w, y + d.y * h, d.w * w, d.h * h)
            for d in dets
            if d.w * d.h <= _MAX_AREA and d.h <= _MAX_ALTURA
        ]
        return base + [
            n for n in novas if not any(n.cls == b.cls and _sobrepoe(n, b) >= _MESMA for b in base)
        ]
