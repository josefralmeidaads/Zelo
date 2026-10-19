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

A régua é GUARDADA por câmera (19/10). Sem isso havia uma armadilha circular, medida nas
gravações da noite dos canais 1 e 2: ali só passa caminhão, então 100% das caixas de CARRO já
vinham com rótulo — e `aprende()` ignora quem tem rótulo. A régua nunca enchia, `razao()` dava
None e o rótulo era apagado de TODOS. O sistema precisava de um carro para reconhecer um
caminhão, e ali não passa carro. A régua é geometria, não luz: um carro naquele ponto da rua tem
a mesma altura ao meio-dia e à meia-noite, então a de dia vale à noite. As alturas guardadas
entram como semente e as medidas novas as empurram para fora sozinhas (a fila tem tamanho fixo).

Custo: uma conta por veículo detectado (microssegundos); memória: 10 faixas × 40 alturas.
"""

from __future__ import annotations

import dataclasses
import json
from collections import deque
from statistics import median

from .config import arquivo_porte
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
# 19/10: era 0,50 e o caminhão do canal 2 à noite ficava em 0,42–0,45 — o rótulo sumia em 69%
# dos quadros mesmo com a razão em 1,67, bem acima do LIMIAR. Medido nas gravações da noite das
# câmeras 1, 2, 3, 6 e 8, com pisos de 0,50 a 0,35: baixar o piso só acrescenta rótulo no canal 2
# (195 -> 633 de 633), e NADA nos canais 3 e 6, onde a caminhonete e a van do depósito são
# barradas pelo tamanho em qualquer piso (0 de 1.341 e 0 de 347). Quem separa caminhão de
# caminhonete é a RAZÃO, não a confiança; a confiança já foi filtrada na entrada (ENTRA = 0,35).
CONF_ROTULO = 0.35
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
        self._versao = 0  # sobe a cada medida nova: invalida a reta guardada
        self._reta_de = -1
        self._reta_cache: tuple[float, float] | None = None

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
                self._versao += 1

    def estado(self) -> dict[str, float]:
        """Régua para guardar: a altura típica por faixa que já tem amostras bastantes."""
        return {
            str(f): round(median(a), 4) for f, a in enumerate(self._alturas) if len(a) >= _MINIMO
        }

    def semeia(self, guardado: dict[str, float]) -> int:
        """Planta a régua guardada nas faixas ainda vazias. Só semeia o que está vazio: a medida
        de agora manda mais que a de ontem."""
        n = 0
        for chave, altura in guardado.items():
            try:
                f = int(chave)
            except ValueError:
                continue
            if not (0 <= f < FAIXAS) or self._alturas[f] or not (0 < altura < 1):
                continue
            self._alturas[f].extend([float(altura)] * _MINIMO)
            self._versao += 1
            n += 1
        return n

    def carro(self, faixa: int) -> float | None:
        """Altura de um carro naquela faixa. Medida, se houver; senão a RETA das faixas que já
        têm medida — a altura cresce quase em linha reta com a faixa, porque faixa é distância.

        A reta entrou em 19/10. Antes valia só a média das duas vizinhas, e as duas precisavam
        existir: no canal 1 a câmera tinha régua na faixa 2 e os caminhões da noite estavam nas
        faixas 3 e 5, então não havia resposta e o rótulo sumia. Com duas faixas medidas em
        qualquer lugar já há reta. Custo: uma reta por quadro no pior caso, guardada até chegar
        medida nova."""
        a = self._alturas[faixa]
        if len(a) >= _MINIMO:
            return median(a)
        reta = self._reta()
        if reta is None:
            return None
        ang, lin = reta
        h = ang * faixa + lin
        return h if h > 0 else None

    def _reta(self) -> tuple[float, float] | None:
        """Mínimos quadrados sobre as faixas medidas (pelo menos duas). Refeita só quando chega
        medida nova; entre uma e outra é uma leitura de atributo."""
        if self._reta_de == self._versao:
            return self._reta_cache
        pontos = [(f, median(a)) for f, a in enumerate(self._alturas) if len(a) >= _MINIMO]
        self._reta_de = self._versao
        self._reta_cache = None
        if len(pontos) >= 2:
            n = len(pontos)
            sx = sum(f for f, _ in pontos)
            sy = sum(h for _, h in pontos)
            sxx = sum(f * f for f, _ in pontos)
            sxy = sum(f * h for f, h in pontos)
            den = n * sxx - sx * sx
            if den:
                ang = (n * sxy - sx * sy) / den
                self._reta_cache = (ang, (sy - ang * sx) / n)
        return self._reta_cache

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


def regua_guardada() -> dict[str, dict[str, float]]:
    """Réguas de todas as câmeras, como foram guardadas. Arquivo faltando ou torto = sem régua."""
    try:
        lido = json.loads(arquivo_porte().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return lido if isinstance(lido, dict) else {}


def guarda_reguas(por_canal: dict[int, dict[str, float]]) -> None:
    """Grava as réguas que já têm o que gravar, mantendo as das câmeras que não mandaram nada
    (câmera caída não pode apagar o que ela já tinha aprendido)."""
    atual = regua_guardada()
    mudou = False
    for canal, regua in por_canal.items():
        if regua and atual.get(str(canal)) != regua:
            atual[str(canal)] = regua
            mudou = True
    if not mudou:
        return
    try:
        arquivo_porte().write_text(json.dumps(atual, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    except OSError:
        pass  # guardar a régua é conforto, não pode derrubar o detector
