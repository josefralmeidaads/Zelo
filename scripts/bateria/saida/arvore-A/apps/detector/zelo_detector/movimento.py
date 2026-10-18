"""Portão de movimento: só converte e infere quando a cena mudou.

A miniatura sai direto do plano Y do quadro decodificado (0,2 ms), sem a conversão
para BGR (8,9 ms de CPU por quadro 1280x720, medido) nem a inferência. Cena parada
reaproveita as caixas da última inferência, que continuam valendo; mesmo assim
infere a cada REFRESCO_S, para nada ficar velho.

Medido nas gravações de 09/10 (canais 1 e 2, dia e noite, 5 det/s): pula 38–71%
das inferências e não perdeu nenhum evento de pessoa, carro ou moto.
"""

from __future__ import annotations

import av
import cv2
import numpy as np

_W, _H = 160, 90
# Diferença de nível (0–255) e fração de pixels da miniatura que contam como movimento.
_NIVEL = 12
_FRACAO = 0.002
REFRESCO_S = 2.0


def mini_luma(frame: av.VideoFrame) -> np.ndarray:
    """Luminância 160x90 em 0–255. yuv: lê o plano Y sem copiar; outro formato: converte."""
    nome = frame.format.name
    if nome.startswith(("yuv", "nv12")):
        p = frame.planes[0]
        y = np.frombuffer(p, np.uint8).reshape(frame.height, p.line_size)[:, : frame.width]
    else:
        y = frame.to_ndarray(format="gray")
    # Amostra 1 a cada 4 e faz a média 2x2: 0,19 ms contra 1 ms da média completa.
    mini = cv2.resize(y[::4, ::4], (_W, _H), interpolation=cv2.INTER_AREA)
    if nome.startswith(("yuv", "nv12")) and not nome.startswith("yuvj"):
        # Faixa limitada (16–235, a deste DVR): estica para 0–255, a escala em que os
        # limiares (aqui e no farol) foram medidos.
        mini = cv2.convertScaleAbs(mini, alpha=255 / 219, beta=-16 * 255 / 219)
    return mini


class Portao:
    def __init__(self) -> None:
        self._ref: np.ndarray | None = None
        self._t_ref = -1e9

    def precisa_inferir(self, mini: np.ndarray, agora: float) -> bool:
        # Desfoque 3x3: a amostragem 1/4 deixa o ruído do IR passar (sem ele, de noite o
        # portão quase não pulava: 1%; com ele, 42%). Microssegundos em 160x90.
        mini = cv2.blur(mini, (3, 3))
        # Compara com o quadro da última inferência (não com o anterior): movimento
        # lento também acumula diferença e dispara.
        if (
            self._ref is None
            or agora - self._t_ref >= REFRESCO_S
            or np.count_nonzero(cv2.absdiff(mini, self._ref) > _NIVEL) >= _FRACAO * mini.size
        ):
            self._ref = mini
            self._t_ref = agora
            return True
        return False

    def mexeu(self, mini: np.ndarray) -> bool:
        """Só olha (não troca a referência): a cena mudou desde a última inferência?"""
        if self._ref is None:
            return True
        dif = cv2.absdiff(cv2.blur(mini, (3, 3)), self._ref)
        return bool(np.count_nonzero(dif > _NIVEL) >= _FRACAO * mini.size)

    def reinicia(self) -> None:
        self._ref = None
