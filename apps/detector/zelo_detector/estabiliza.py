"""Histerese de confiança: objeto confirmado não pisca.

Uma moto estacionada no canal 1 oscila entre 0,20 e 0,45 de confiança: com limiar fixo
0,35 a caixa aparece e some o tempo todo. Medido em 6 gravações (dia, noite, 4 canais):
piscadas 197 -> 71 na moto do canal 1, 34 -> 17 no canal 4, e nenhum evento novo (nenhum
falso positivo a mais); FICA 0,25 só levava a 103. Ideia do ByteTrack (detecções de baixa
confiança só servem para continuar o que já foi confirmado): objeto **novo** precisa de
ENTRA; o que já estava na tela continua enquanto a mesma classe, no mesmo lugar
(IoU ≥ MESMO), ficar acima de FICA. Custo: comparar poucas caixas por inferência.

Falso positivo fixo que um dia passa de ENTRA também fica mais tempo — por isso os fixos
vão para ZELO_IGNORAR_<canal>, que é aplicado antes daqui.
"""

from __future__ import annotations

from .model import Detection

ENTRA = 0.35
FICA = 0.20
MESMO = 0.5


def _iou(a: Detection, b: Detection) -> float:
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    i = ix * iy
    return i / (a.w * a.h + b.w * b.h - i + 1e-9)


class Histerese:
    """Por câmera: lembra o que estava na tela na inferência anterior."""

    def __init__(self) -> None:
        self._antes: list[Detection] = []

    def filtra(self, dets: list[Detection]) -> list[Detection]:
        """dets inferidas com limiar FICA; devolve as que ficam na tela."""
        fica = [
            d
            for d in dets
            if d.conf >= ENTRA or any(a.cls == d.cls and _iou(a, d) >= MESMO for a in self._antes)
        ]
        self._antes = fica
        return fica

    def reinicia(self) -> None:
        self._antes = []
