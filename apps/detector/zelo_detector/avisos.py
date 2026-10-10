"""Avisos por câmera, de pessoas e/ou veículos: uma visita = um aviso.

Roda só nas câmeras e grupos marcados para avisar (o gateway manda). Usa as caixas que a
detecção já produziu: nenhuma inferência nem conexão a mais. O custo por inferência é
filtrar a lista; a foto (recorte + nitidez + JPEG) só nos ~2 s após a entrada.

- Entrou: o grupo em 2 das últimas 3 inferências (corta falso positivo de um quadro).
- Foto: nos primeiros FOTO_S, o melhor quadro por quantidade, depois área (mais perto)
  ponderada pela nitidez (variância do Laplaciano; tremido perde). Vários: recorte da
  união das caixas, todos na foto.
- Saiu: nenhum por SAI_S. Voltou em até JUNTA_S: mesma visita (sem aviso novo). A saída só
  é emitida depois de JUNTA_S sem volta: uma saída por visita (no máximo 2 pushes por
  visita: entrada com som, saída em silêncio). Medido: sem isso, 8 saídas para 3 avisos.
- Teto: no máximo MAX_VISITAS avisos por câmera e grupo em JANELA_S.
- Veículos: só conta o que está **chegando** (andou; `Parados`). Sem isso, a caminhonete
  parada da loja ficaria "presente" para sempre e nenhum carro novo chegando avisaria.
"""

from __future__ import annotations

import base64
from collections import deque

import cv2
import numpy as np

SAI_S = 15.0
JUNTA_S = 30.0
FOTO_S = 2.0
FOTO_MAX_S = 6.0  # sem quadro inferido com o objeto até aqui: avisa sem foto
MAX_VISITAS = 6
JANELA_S = 600.0
_NITIDO = 120.0  # variância do Laplaciano a partir da qual a foto conta como nítida
_LARGURA = 640

GRUPOS = {"pessoas": ("PESSOA",), "veiculos": ("CARRO", "MOTO")}
_LETRA = {"pessoas": "p", "veiculos": "v"}

# Veículo chegando = trilha (IoU entre inferências) cujo centro ANDOU ≥ ANDOU desde que
# apareceu. Estacionado nunca anda: não avisa nem se sumir atrás de outro e voltar (medido:
# sem isso, um carro parado que a Kombi tapou voltou como "novo" e entrou na contagem).
# Depois de PARADO_S na cena, até o que chegou deixa de contar (estacionou).
ANDOU = 0.04  # fração do quadro (o tremor da caixa de um parado fica em ~1%)
# Parado por QUIETO_S (andou menos que ANDOU) vira estacionado de vez: ser tapado por quem
# passa depois (a caixa muda e o centro "anda") não o faz chegar. Medido: sem isso, um carro
# passando na frente de dois parados fez os dois "andarem". (Tratar mudança brusca de tamanho
# como oclusão foi rejeitado: à noite o farol muda a caixa e escondia carros reais, 3 -> 1.)
QUIETO_S = 8.0
# Nos primeiros AQUECE_S depois de marcar a câmera (ou religar o detector), quem já estava
# na cena só conta se andar ANDOU_AQUECE: carro chegando de verdade anda muito mais.
AQUECE_S = 10.0
ANDOU_AQUECE = 0.12
PARADO_S = 60.0
_PERDE_S = 5.0
_PERDE_PARADO_S = 120.0  # parado escondido por um tempo: volta para a mesma trilha
_MESMO_IOU = 0.3


def _iou(a: dict, b: dict) -> float:
    ix = max(0.0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0.0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    i = ix * iy
    return i / (a["w"] * a["h"] + b["w"] * b["h"] - i + 1e-9)


def _centro(d: dict) -> tuple[float, float]:
    return d["x"] + d["w"] / 2, d["y"] + d["h"] / 2


class _Trilha:
    __slots__ = ("andou", "caixa", "estacionado", "limiar", "origem", "primeiro", "ultimo")

    def __init__(self, caixa: dict, agora: float, aquecendo: bool) -> None:
        self.caixa, self.primeiro, self.ultimo = caixa, agora, agora
        self.origem = _centro(caixa)
        self.andou = False
        self.estacionado = False
        self.limiar = ANDOU_AQUECE if aquecendo else ANDOU

    def chegando(self, agora: float) -> bool:
        return self.andou and not self.estacionado and agora - self.primeiro < PARADO_S


class Parados:
    """Separa veículos chegando (em movimento) dos parados; IoU de poucas caixas."""

    def __init__(self, agora: float = 0.0) -> None:
        self._inicio = agora
        self._trilhas: list[_Trilha] = []

    def novos(self, veiculos: list[dict], agora: float) -> list[dict]:
        # Associação única pela maior sobreposição: um carro passando na frente de um
        # estacionado não "rouba" a trilha dele (o estacionado, também visto, fica com ela).
        pares = sorted(
            (
                (_iou(t.caixa, v), ti, vi)
                for ti, t in enumerate(self._trilhas)
                for vi, v in enumerate(veiculos)
            ),
            reverse=True,
        )
        dono: dict[int, _Trilha] = {}
        usadas: set[int] = set()
        for iou, ti, vi in pares:
            if iou < _MESMO_IOU:
                break
            if ti in usadas or vi in dono:
                continue
            usadas.add(ti)
            dono[vi] = self._trilhas[ti]
        saida = []
        aquecendo = agora - self._inicio < AQUECE_S
        for vi, v in enumerate(veiculos):
            trilha = dono.get(vi)
            if trilha is None:
                trilha = _Trilha(v, agora, aquecendo)
                self._trilhas.append(trilha)
            else:
                trilha.caixa, trilha.ultimo = v, agora
                cx, cy = _centro(v)
                if not trilha.andou and not trilha.estacionado:
                    if abs(cx - trilha.origem[0]) + abs(cy - trilha.origem[1]) >= trilha.limiar:
                        trilha.andou = True
                    elif agora - trilha.primeiro >= QUIETO_S:
                        trilha.estacionado = True  # ficou quieto: daqui em diante não chega
            if trilha.chegando(agora):
                saida.append(v)
        self._trilhas = [
            t
            for t in self._trilhas
            if agora - t.ultimo <= (_PERDE_S if t.chegando(agora) else _PERDE_PARADO_S)
        ]
        return saida


def _uniao(caixas: list[dict]) -> tuple[float, float, float, float]:
    x1 = min(d["x"] for d in caixas)
    y1 = min(d["y"] for d in caixas)
    x2 = max(d["x"] + d["w"] for d in caixas)
    y2 = max(d["y"] + d["h"] for d in caixas)
    return x1, y1, x2, y2


def _recorte(img: np.ndarray, caixas: list[dict]) -> np.ndarray:
    h, w = img.shape[:2]
    x1, y1, x2, y2 = _uniao(caixas)
    # Margem de 35% e no mínimo 1/3 da largura: dá contexto (onde está).
    mx, my = (x2 - x1) * 0.35, (y2 - y1) * 0.35
    cx = (x1 + x2) / 2
    meia = max((x2 - x1) / 2 + mx, 1 / 6)
    a, b = max(0.0, cx - meia), min(1.0, cx + meia)
    c, d = max(0.0, y1 - my), min(1.0, y2 + my)
    return img[int(c * h) : int(d * h), int(a * w) : int(b * w)]


def _pontua(img: np.ndarray, caixas: list[dict]) -> tuple[float, np.ndarray]:
    corte = _recorte(img, caixas)
    cinza = cv2.cvtColor(corte, cv2.COLOR_BGR2GRAY)
    if cinza.shape[1] > 256:  # nitidez numa versão pequena: custo de microssegundos
        cinza = cv2.resize(cinza, (256, int(cinza.shape[0] * 256 / cinza.shape[1])))
    nitidez = float(cv2.Laplacian(cinza, cv2.CV_16S).var())
    area = sum(d["w"] * d["h"] for d in caixas)
    return len(caixas) * 10.0 + area * min(1.0, nitidez / _NITIDO), corte


def _jpeg(corte: np.ndarray) -> str:
    if corte.shape[1] > _LARGURA:
        corte = cv2.resize(corte, (_LARGURA, int(corte.shape[0] * _LARGURA / corte.shape[1])))
    ok, buf = cv2.imencode(".jpg", corte, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""


class Presenca:
    def __init__(self, canal: int, grupo: str = "pessoas", agora: float = 0.0) -> None:
        self._canal = canal
        self._grupo = grupo
        self._classes = GRUPOS[grupo]
        self._parados = Parados(agora) if grupo == "veiculos" else None
        self._hist: deque[bool] = deque(maxlen=3)
        self._dentro = False
        self._visita: str | None = None
        self._inicio = 0.0
        self._ultima = 0.0
        self._saiu_em = -1e9
        self._avisou = False
        self._saida_pendente = False
        self._foto_ate = 0.0
        self._melhor: tuple[float, np.ndarray, dict[str, int]] | None = None
        self._visitas: deque[float] = deque()

    def _evento(self, fase: str, **extra) -> dict:
        return {
            "type": "visita",
            "channel": self._canal,
            "grupo": self._grupo,
            "fase": fase,
            "visita": self._visita,
            "ts": int(self._inicio * 1000),
            **extra,
        }

    def atualiza(self, lista: list[dict], agora: float, img: np.ndarray | None) -> dict | None:
        objetos = [d for d in lista if d["cls"] in self._classes]
        if self._parados is not None:
            objetos = self._parados.novos(objetos, agora)
        self._hist.append(bool(objetos))
        if objetos:
            self._ultima = agora

        if not self._dentro:
            if sum(self._hist) < 2:
                if self._saida_pendente and agora - self._saiu_em > JUNTA_S:
                    self._saida_pendente = False  # não voltou: agora a visita acabou
                    return self._evento("saiu", duracaoS=round(self._ultima - self._inicio))
                return None
            self._dentro = True
            if self._visita and agora - self._saiu_em <= JUNTA_S:
                self._saida_pendente = False
                return None  # voltou logo: mesma visita, sem aviso novo
            self._saida_pendente = False
            while self._visitas and agora - self._visitas[0] > JANELA_S:
                self._visitas.popleft()
            self._visita = f"{self._canal}-{_LETRA[self._grupo]}-{int(agora * 1000)}"
            self._inicio = agora
            self._melhor = None
            self._avisou = False
            if len(self._visitas) >= MAX_VISITAS:
                self._foto_ate = float("inf")  # teto atingido: acompanha, mas não avisa
                return None
            self._visitas.append(agora)
            self._foto_ate = agora + FOTO_S

        if not self._avisou and self._foto_ate != float("inf"):
            if img is not None and objetos:
                pontos, corte = _pontua(img, objetos)
                if self._melhor is None or pontos > self._melhor[0]:
                    contagem: dict[str, int] = {}
                    for d in objetos:
                        contagem[d["cls"]] = contagem.get(d["cls"], 0) + 1
                    self._melhor = (pontos, corte, contagem)
            pronto = agora >= self._foto_ate and self._melhor is not None
            if pronto or agora >= self._inicio + FOTO_MAX_S:
                self._avisou = True
                contagem = self._melhor[2] if self._melhor else {self._classes[0]: 1}
                foto = _jpeg(self._melhor[1]) if self._melhor else ""
                self._melhor = None
                return self._evento("entrou", contagem=contagem, jpeg=foto)

        if agora - self._ultima >= SAI_S:
            self._dentro = False
            self._saiu_em = agora
            self._saida_pendente = self._avisou  # confirma depois de JUNTA_S sem volta
        return None
