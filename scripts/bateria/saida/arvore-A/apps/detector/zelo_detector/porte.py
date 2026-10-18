"""Caminhão de verdade × caminhonete: o porte do veículo contra os carros da mesma câmera.

O COCO chama de "truck" tudo que tem caçamba ou baú: caminhão, mas também caminhonete
(Hilux, Saveiro), furgão (Fiorino) e até SUV. Conferido a olho em 13/10 nas gravações do
canal 1: de 24 "caminhões" sorteados, 6 eram caminhão. O que separa um do outro sem trocar de
modelo é o tamanho: no mesmo ponto da rua, um caminhão é bem mais alto na imagem que um carro.

Cada câmera aprende sozinha a altura de um carro por faixa da imagem (onde estão as rodas:
quanto mais embaixo, mais perto e maior) com os "car" que o modelo vê com confiança, e só
mantém o rótulo CAMINHÃO/CARRETA em quem passa de `LIMIAR` vezes essa altura, com confiança
e tamanho para se ter certeza. Sem carros
bastantes naquela faixa ainda, não rotula: fica veículo (pedido do usuário: "tirando isso
será veículo"). Por dentro continua tudo CARRO — avisos, zonas e filtros não mudam.

Custo: uma conta por veículo detectado (microssegundos); memória: 10 faixas × 40 alturas.
"""

from __future__ import annotations

import dataclasses
from collections import deque
from statistics import median

from .model import Detection

FAIXAS = 10
_GUARDA = 40  # alturas por faixa
_MINIMO = 6  # carros vistos na faixa (ou nas vizinhas) para ter referência
_CADA_S = 1.0  # no máximo uma amostra por faixa por segundo (carro parado não domina)
_CONF_CARRO = 0.5
# Calibrado em 13/10 em 172 "trucks" dos canais 1 e 2 (folha de recortes ordenada pela razão):
# caminhonete, furgão e SUV ficam entre 0,8 e 1,3; trator com carreta agrícola 1,48; caminhões
# inteiros na imagem de 1,68 para cima. Os dois enganos acima de 1,55 (um SUV borrado e um
# furgão de perto) tinham confiança abaixo de 0,5. Longe demais (caixa baixa) o modelo confunde
# ônibus com caminhão: visto na câmera da chácara, na estrada ao fundo.
LIMIAR = 1.55  # altura do "truck" ÷ altura de um carro naquele ponto
CONF_ROTULO = 0.50
ALTURA_ROTULO = 0.08  # fração da altura do quadro
# Veículo miúdo demais para o lugar (15/10): no canal 2 um objetinho no chão, perto da câmera, saía
# CARRO 30–53%. No mesmo ponto um carro de verdade é muito maior; com confiança baixa e menos de
# MIUDO_RAZAO da altura de um carro naquela faixa, sai. Moto não entra (é menor que carro de
# verdade). Sem régua na faixa ainda, não tira nada. Calibrado em 15/10 (avalia_miudo.py, 22
# gravações das 8 câmeras, 9.695 CARRO): o objeto do canal 2 fica em 0,11–0,15 de um carro; as
# lanternas de um carro de verdade à noite, em 0,24–0,30 (com 0,35 seriam tiradas); carro com
# confiança ≥ 0,6 nunca abaixo de 0,69 (1%). Com 0,20 saem 79 caixas, todas do objeto.
MIUDO_RAZAO = 0.20
MIUDO_CONF = 0.60


def _faixa(d: Detection) -> int:
    return min(FAIXAS - 1, int((d.y + d.h) * FAIXAS))


class Porte:
    """Altura típica de um carro por faixa da imagem, de uma câmera."""

    def __init__(self, miudo: bool = False) -> None:
        self.miudo = miudo  # tira o "carro" miúdo demais para o lugar (ZELO_MIUDO)
        self._alturas: list[deque[float]] = [deque(maxlen=_GUARDA) for _ in range(FAIXAS)]
        self._ultima = [0.0] * FAIXAS

    def aprende(self, dets: list[Detection], agora: float) -> None:
        for d in dets:
            if d.cls != "CARRO" or d.sub or d.conf < _CONF_CARRO:
                continue
            # cortado pela borda é mais baixo do que é: não serve de régua
            if d.x <= 0.01 or d.x + d.w >= 0.99 or d.y <= 0.01 or d.y + d.h >= 0.99:
                continue
            f = _faixa(d)
            if agora - self._ultima[f] >= _CADA_S:
                self._ultima[f] = agora
                self._alturas[f].append(d.h)

    def carro(self, faixa: int) -> float | None:
        """Altura de um carro naquela faixa; sem amostras, a média das vizinhas (a altura
        cresce quase em linha reta com a faixa); sem vizinhas, não sabe."""
        a = self._alturas[faixa]
        if len(a) >= _MINIMO:
            return median(a)
        viz = [
            median(self._alturas[f])
            for f in (faixa - 1, faixa + 1)
            if 0 <= f < FAIXAS and len(self._alturas[f]) >= _MINIMO
        ]
        return sum(viz) / 2 if len(viz) == 2 else None

    def razao(self, d: Detection) -> float | None:
        ref = self.carro(_faixa(d))
        return d.h / ref if ref else None

    def e_miudo(self, d: Detection) -> bool:
        """CARRO com confiança baixa e bem menor que um carro naquele ponto da imagem."""
        if d.cls != "CARRO" or d.conf >= MIUDO_CONF:
            return False
        r = self.razao(d)
        return r is not None and r < MIUDO_RAZAO

    def ajusta(self, dets: list[Detection], agora: float) -> list[Detection]:
        """Aprende com os carros e tira o rótulo de caminhão de quem não tem porte para isso."""
        if not dets:
            return dets
        self.aprende(dets, agora)
        if self.miudo:
            dets = [d for d in dets if not self.e_miudo(d)]
        if not any(d.sub for d in dets):
            return dets
        saida = []
        for d in dets:
            if d.sub:
                r = self.razao(d) if d.conf >= CONF_ROTULO and d.h >= ALTURA_ROTULO else None
                if r is None or r < LIMIAR:
                    d = dataclasses.replace(d, sub="")
            saida.append(d)
        return saida
