"""Avisos por câmera: cada pessoa ou veículo novo vira um aviso na hora; zonas desenhadas.

Usa as caixas que a detecção já produziu: nenhuma inferência nem conexão a mais. O custo é
acompanhar poucas caixas por sobreposição (IoU) e, nas zonas, testar o ponto dos pés num
polígono — microssegundos. A foto (recorte + JPEG) só no instante do aviso.

Avisos (por grupo marcado no painel):
- **Por objeto**: cada pessoa/veículo é uma trilha; avisa quando a trilha se confirma (2 das
  3 primeiras inferências, ~0,4 s) — na hora, com a foto daquele quadro. Quem fica parado
  não repete. Vários novos no mesmo instante = um aviso ("2 pessoas"), todos na foto.
- **Veículo** só conta se andou (estacionado nunca avisa, nem se for tapado e reaparecer);
  quieto por QUIETO_S vira estacionado de vez.
- Saída: quando todos os objetos daquele aviso somem por SAI_S, a mesma notificação é trocada
  em silêncio por "… · ficou X" e **com a melhor foto da visita** (o quadro em que os objetos
  apareceram maiores). O aviso sai na hora, quando o objeto às vezes ainda está longe ou atrás
  da placa (medido no canal 1); a foto boa chega depois, sem apitar de novo.
- Teto só contra tempestade de falsos: MAX_AVISOS por câmera e grupo em JANELA_S (1 a cada
  10 s em média) — pedido do usuário: "passa muita coisa sem ser notificado".

Zonas (invasão e campainha, desenhadas por câmera): pessoa **ou cachorro** cuja caixa **encosta**
no polígono (qualquer parte do corpo, pedido do dono em 16/10; `ZELO_ZONA_TOQUE=0` volta à regra
antiga, só os **pés** = base da caixa) dispara o alerta na entrada — na 1ª inferência com os pés dentro para quem
já vinha sendo seguido, na 2ª (NA_ZONA) para quem aparece já dentro ou toca rente à borda;
parada dentro não repete, saiu e voltou alerta de novo depois de REARMA_S; e a zona descansa
REARMA_S (quem some atrás de algo e volta vira trilha nova: sem o descanso, a campainha repetiria em
menos de um minuto). Quem entra durante o descanso e continua dentro alerta quando ele acaba.
Teto: 1 alerta por zona a cada REARMA_S. Foto **de perto** da pessoa, ampliada e realçada.
(Pés e não centro, e alerta na transição: o mesmo que Frigate e Intel DL Streamer.)
"""

from __future__ import annotations

import base64
from collections import deque

import cv2
import numpy as np

SAI_S = 15.0
MAX_AVISOS = 60
JANELA_S = 600.0
_LARGURA = 640
_ALTURA_PERTO = 480

GRUPOS = {"pessoas": ("PESSOA",), "veiculos": ("CARRO", "MOTO"), "animais": ("CACHORRO",)}
_LETRA = {"pessoas": "p", "veiculos": "v", "animais": "a", "invasao": "i", "campainha": "c"}
# Cachorro (13/10) segue as regras da pessoa (anda, pisca parado, some), com uma diferença:
# parado só avisa se o modelo também estiver seguro — pedra, toco e saco de lixo viram
# "cachorro" fraco e não se mexem. Quem anda avisa como pessoa.
_COMO_PESSOA = ("pessoas", "animais")

_MESMO_IOU = 0.3
_PERDE_S = {"pessoas": 8.0, "veiculos": 5.0, "animais": 8.0}  # sumiu por mais que isso: trilha acaba
_PERDE_PARADO_S = 120.0  # veículo estacionado escondido: volta para a mesma trilha
ANDOU = 0.04  # fração do quadro (tremor da caixa de um parado ~1%)
QUIETO_S = 8.0
AQUECE_S = 10.0
ANDOU_AQUECE = 0.12
PARADO_S = 60.0
# Rajada: objeto novo do mesmo grupo logo depois de um aviso entra NAQUELE aviso (sem push
# novo). Medido no canal 1: um carro passando gerava 2–3 trilhas (surge pequeno no fundo,
# cresce rápido, some atrás da placa, sai cortado pela borda) e 2–3 avisos.
RAJADA_S = {"pessoas": 3.0, "veiculos": 5.0, "animais": 5.0}
NA_ZONA = 2  # inferências seguidas com os pés na zona (~0,4 s)
REARMA_S = 60.0
# Alerta de zona mais cedo (12/10). Medido nas gravações: docs/relatorio-2026-10-12-ultra.md.
# - ZONA_NA_HORA: quem JÁ vinha sendo seguido fora da zona (visto em inferência anterior)
#   alerta na 1ª inferência com os pés dentro. A 2ª inferência só protege contra a caixa
#   que nasce do nada dentro da zona (um quadro falso); para a pessoa que veio andando ela
#   era só espera. Quem aparece já dentro continua precisando das NA_ZONA.
# - MARGEM_ZONA: com os pés a menos disso da borda (fração do quadro), a câmera detecta no
#   ritmo rápido por um instante: a inferência que vê o pé cruzar a linha chega em ~66 ms,
#   não em até 200. 0 = desligado.
# - NA_HORA_FOLGA: o alerta na 1ª inferência exige os pés dentro (com o toque: a caixa encolhida
#   disso de cada lado ainda encostando) com essa folga da borda.
#   Rente à borda (o tremor da caixa de quem está parado é ~1% do quadro) vale a regra das
#   NA_ZONA inferências, e a 2ª vem em 66 ms: quem só passa junto da linha não dispara.
ZONA_NA_HORA = True
MARGEM_ZONA = 0.06
NA_HORA_FOLGA = 0.015
# A inferência adiantada pela BORDA (camera.CONFIRMA_S) serve só à zona. A confirmação do
# aviso comum (2 vistas, andar, confiança, PARADA_VISTAS) não a conta: duas vistas a 66 ms uma
# da outra confirmam o que pisca. Medido em 12/10 com elas contando: +2 avisos de "pessoa" em
# 8 min no canal 1, os dois de motorista dentro de carro passando. (A de confirmação de quem
# aparece já dentro da zona conta, como sempre contou.)
# A foto do aviso melhora enquanto a pessoa se aproxima: quando ela ocupa PERTO_FATOR vezes
# mais área que na última foto, o detector manda outra (o gateway só troca o arquivo; nenhum
# push a mais). No máximo PERTO_MAX por visita, com PERTO_S entre uma e outra.
PERTO_FATOR = 1.6
PERTO_MAX = 3
PERTO_S = 0.8
# Dica "aquece": apareceu alguém numa câmera que pode avisar. O gateway abre a conexão com o
# serviço de push enquanto a trilha se confirma (abrir custa ~380 ms na Apple, medido). No
# máximo uma dica por câmera a cada AQUECE_PUSH_S.
AQUECE_PUSH_S = 20.0
# Pessoa que não anda. Falso positivo fixo (telha do canal 4 de dia: o 26n dá 0,35–0,75 no
# mesmo lugar, piscando) virava trilha nova a cada volta e avisava de novo: 15 avisos em 20 min
# em 11/10. Nas gravações, quem anda sai 2% do quadro da origem em 0,2–0,4 s (rua) e o tremor
# de uma caixa parada fica em ~1%. Então:
# - pessoa nova avisa na hora se andou ou se a confiança é alta; parada e fraca espera
#   PARADA_VISTAS inferências (os falsos parados curtos das gravações têm 2–7);
# - parada já avisada que some e volta no mesmo lugar é a mesma trilha por FANTASMA_S (como o
#   veículo estacionado): não avisa nem alerta zona de novo. Se sair andando, é visita nova.
ANDOU_P = 0.02
PARADA_VISTAS = 8  # ~1,6 s a 5 inferências/s
CONF_CERTA = 0.6
FANTASMA_S = 1800.0
_FANTASMA_IOU = 0.5


def _iou(a: dict, b: dict) -> float:
    ix = max(0.0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0.0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    i = ix * iy
    return i / (a["w"] * a["h"] + b["w"] * b["h"] - i + 1e-9)


def _centro(d: dict) -> tuple[float, float]:
    return d["x"] + d["w"] / 2, d["y"] + d["h"] / 2


def _nota(t: _Trilha, c: dict, agora: float) -> float:
    """Quanto a caixa parece ser a continuação da trilha (0 = não é)."""
    a = t.caixa
    if t.fantasma(agora):
        # Parada guardada há muito tempo: só volta para ela a caixa que cai no mesmo lugar.
        iou = _iou(a, c)
        return 1.0 + iou if iou >= _FANTASMA_IOU else 0.0
    dt = min(agora - t.ultimo, 2.0)
    dx, dy = t.vel[0] * dt, t.vel[1] * dt  # quanto a trilha deve ter andado desde a última vista
    # Sobreposição com a caixa **prevista**, não com a última vista (como no SORT). Com a última
    # vista, quem vinha atrás pelo mesmo caminho pisava na trilha parada de quem já tinha
    # passado (IoU ~1) e a herdava no lugar da própria (IoU ~0,3 andando): a pessoa nova ficava
    # com o aviso da anterior e não era avisada (medido no teste de carga: de 20 avisos por
    # minuto a zero depois de 45 s de fila contínua).
    ix = max(0.0, min(a["x"] + dx + a["w"], c["x"] + c["w"]) - max(a["x"] + dx, c["x"]))
    iy = max(0.0, min(a["y"] + dy + a["h"], c["y"] + c["h"]) - max(a["y"] + dy, c["y"]))
    inter = ix * iy
    area_a, area_c = a["w"] * a["h"], c["w"] * c["h"]
    iou = inter / (area_a + area_c - inter + 1e-9)
    if iou >= _MESMO_IOU:
        return 1.0 + iou  # sobreposição boa sempre ganha da distância
    if not 0.25 <= area_c / (area_a + 1e-9) <= 4.0:
        return 0.0  # tamanho muito diferente: outro objeto (veículo chegando cresce rápido)
    px, py = a["x"] + a["w"] / 2 + dx, a["y"] + a["h"] / 2 + dy  # onde deveria estar agora
    cx, cy = c["x"] + c["w"] / 2, c["y"] + c["h"] / 2
    raio = max(a["w"], a["h"], c["w"], c["h"]) * (0.8 + 0.5 * dt)
    d = ((cx - px) ** 2 + (cy - py) ** 2) ** 0.5
    return max(0.0, 1.0 - d / raio)


# Borda da imagem. Quem está bem perto da câmera tem a caixa cortada embaixo: os "pés" caem
# em y = 1,0, exatamente na última linha, onde nenhum polígono os contém (o teste de ponto em
# polígono não conta a própria aresta) — e a zona desenhada "até embaixo" para em 0,98–0,99,
# porque ninguém clica na última linha. A pessoa mais perto da câmera era a que não alertava
# (medido em 12/10 no canal 2: alertava ou não conforme o arredondamento da caixa). Então:
# vértice a menos de _ENCOSTA da borda vai para a borda, e os pés nunca passam de _PES_MAX.
_ENCOSTA = 0.025
_PES_MAX = 0.999


def _encosta(p: tuple[float, float]) -> tuple[float, float]:
    x, y = p
    x = 0.0 if x <= _ENCOSTA else 1.0 if x >= 1 - _ENCOSTA else x
    y = 0.0 if y <= _ENCOSTA else 1.0 if y >= 1 - _ENCOSTA else y
    return x, y


def _pes(d: dict) -> tuple[float, float]:
    return d["x"] + d["w"] / 2, min(d["y"] + d["h"], _PES_MAX)


def _perto_da_borda(p: tuple[float, float], poligono: list[tuple[float, float]], m: float) -> bool:
    """O ponto está a menos de `m` de algum lado do polígono? (coordenadas normalizadas)
    Lado que corre pela borda da imagem não conta: ninguém chega por ali."""
    x, y = p
    for i in range(len(poligono)):
        (x1, y1), (x2, y2) = poligono[i], poligono[i - 1]
        if (
            (x1 <= 0 and x2 <= 0)
            or (x1 >= 1 and x2 >= 1)
            or (y1 <= 0 and y2 <= 0)
            or (y1 >= 1 and y2 >= 1)
        ):
            continue
        dx, dy = x2 - x1, y2 - y1
        t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy + 1e-12)
        t = 0.0 if t < 0 else 1.0 if t > 1 else t
        if abs(x - (x1 + t * dx)) <= m and abs(y - (y1 + t * dy)) <= m:
            return True
    return False


def dentro(p: tuple[float, float], poligono: list[tuple[float, float]]) -> bool:
    """Ponto no polígono (raio horizontal); coordenadas normalizadas."""
    x, y = p
    ok = False
    for i in range(len(poligono)):
        (x1, y1), (x2, y2) = poligono[i], poligono[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            ok = not ok
    return ok


def _cruza(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float], d: tuple[float, float]) -> bool:
    """Os segmentos ab e cd se cruzam (ou se tocam)?"""

    def lado(p, q, r) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    d1, d2, d3, d4 = lado(c, d, a), lado(c, d, b), lado(a, b, c), lado(a, b, d)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)):
        return True

    def sobre(p, q, r) -> bool:  # r colinear com pq e dentro do segmento
        return min(p[0], q[0]) <= r[0] <= max(p[0], q[0]) and min(p[1], q[1]) <= r[1] <= max(p[1], q[1])

    return (
        (d1 == 0 and sobre(c, d, a))
        or (d2 == 0 and sobre(c, d, b))
        or (d3 == 0 and sobre(a, b, c))
        or (d4 == 0 and sobre(a, b, d))
    )


def toca(caixa: dict, poligono: list[tuple[float, float]], folga: float = 0.0) -> bool:
    """A caixa (encolhida `folga` de cada lado; negativa = alargada) encosta no polígono?
    Retângulo × polígono: canto da caixa dentro do polígono, vértice do polígono dentro da caixa
    ou lados que se cruzam. A caixa é presa à imagem (o polígono encosta na borda dela: ver
    _encosta) e a de baixo nunca passa de _PES_MAX, como os pés."""
    x0 = max(0.0, caixa["x"] + folga)
    y0 = max(0.0, caixa["y"] + folga)
    x1 = min(1.0, caixa["x"] + caixa["w"] - folga)
    y1 = min(_PES_MAX, caixa["y"] + caixa["h"] - folga)
    if x1 < x0 or y1 < y0:
        return False
    cantos = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    if any(dentro(c, poligono) for c in cantos):
        return True
    if any(x0 <= px <= x1 and y0 <= py <= y1 for px, py in poligono):
        return True
    for i in range(len(poligono)):
        a, b = poligono[i], poligono[i - 1]
        for j in range(4):
            if _cruza(a, b, cantos[j], cantos[j - 1]):
                return True
    return False


class _Trilha:
    __slots__ = (
        "andou",
        "aviso",
        "caixa",
        "certa",
        "espera",
        "estacionado",
        "hits",
        "limiar",
        "na_zona",
        "origem",
        "primeiro",
        "revivida",
        "saiu_zona",
        "todas",
        "ultimo",
        "vel",
        "vistas",
        "zona_alerta",
    )

    def __init__(self, caixa: dict, agora: float, aquecendo: bool, espera: float = 8.0) -> None:
        self.caixa, self.primeiro, self.ultimo = caixa, agora, agora
        self.origem = _centro(caixa)
        self.vel = (0.0, 0.0)  # deslocamento do centro por segundo (para prever onde está)
        self.andou = False
        self.estacionado = False
        self.limiar = ANDOU_AQUECE if aquecendo else ANDOU
        self.hits = 1  # inferências regulares em que foi vista (até 3)
        self.vistas = 1  # inferências regulares em que foi vista (sem teto)
        self.todas = 1  # todas, com as adiantadas (só a zona usa)
        self.certa = caixa["conf"] >= CONF_CERTA
        self.espera = espera  # sumiço normal do grupo; além disso a trilha é "fantasma"
        self.revivida = False  # voltou depois de sumir mais que o normal (parada que pisca)
        self.aviso: str | None = None  # id do aviso que a incluiu
        self.na_zona: dict[str, int] = {}  # zona -> inferências seguidas com os pés nela
        self.zona_alerta: dict[str, float] = {}  # zona -> quando alertou
        self.saiu_zona: set[str] = set()  # saiu da zona depois do alerta (pode alertar de novo)

    def fantasma(self, agora: float) -> bool:
        return agora - self.ultimo > self.espera


class Rastreio:
    """Trilhas de um grupo (pessoas ou veículos) numa câmera."""

    def __init__(self, grupo: str, agora: float) -> None:
        self.grupo = grupo
        self.inicio = agora
        self.trilhas: list[_Trilha] = []
        self.criou = False  # nasceu trilha nesta chamada (quem lê zera)

    def atualiza(self, caixas: list[dict], agora: float, regular: bool = True) -> list[_Trilha]:
        """Associa as caixas às trilhas (única, pela melhor nota); devolve as vistas.

        regular=False (inferência adiantada por causa de uma zona): a trilha anda para a
        posição nova, mas nada do que confirma um aviso comum é contado.

        Nota = sobreposição (IoU) ou, se pouca, proximidade da posição **prevista** pela
        velocidade (estilo SORT). Sem a previsão, um carro rápido (a caixa anda mais que a
        largura entre duas inferências) ou que passa atrás da placa virava trilha nova e
        avisava 2–3 vezes (medido no canal 1). Associação única: um carro passando na frente
        de um estacionado não "rouba" a trilha dele."""
        pares = sorted(
            (
                (_nota(t, c, agora), ti, ci)
                for ti, t in enumerate(self.trilhas)
                for ci, c in enumerate(caixas)
            ),
            reverse=True,
        )
        dono: dict[int, _Trilha] = {}
        usadas: set[int] = set()
        for nota, ti, ci in pares:
            if nota <= 0:
                break
            if ti in usadas or ci in dono:
                continue
            usadas.add(ti)
            dono[ci] = self.trilhas[ti]
        aquecendo = agora - self.inicio < AQUECE_S
        vistas = []
        for ci, c in enumerate(caixas):
            t = dono.get(ci)
            if t is None:
                t = _Trilha(c, agora, aquecendo, _PERDE_S[self.grupo])
                if not regular:
                    t.hits = t.vistas = 0
                    t.certa = False
                self.trilhas.append(t)
                self.criou = True
            else:
                if t.fantasma(agora):
                    # parada que piscou: continua a mesma, medindo o andar a partir daqui
                    t.revivida, t.origem, t.vel = True, _centro(c), (0.0, 0.0)
                dt = max(agora - t.ultimo, 1e-3)
                (ax, ay), (nx, ny) = _centro(t.caixa), _centro(c)
                # média móvel da velocidade: um tranco da caixa não estraga a previsão
                t.vel = (
                    0.5 * t.vel[0] + 0.5 * (nx - ax) / dt,
                    0.5 * t.vel[1] + 0.5 * (ny - ay) / dt,
                )
                t.caixa, t.ultimo = c, agora
                t.todas += 1
                if not regular:
                    vistas.append(t)
                    continue
                t.hits = min(3, t.hits + 1)
                t.vistas += 1
                t.certa = t.certa or c["conf"] >= CONF_CERTA
                if self.grupo in _COMO_PESSOA and not t.andou:
                    cx, cy = _centro(c)
                    if abs(cx - t.origem[0]) + abs(cy - t.origem[1]) >= ANDOU_P:
                        t.andou = True
                        if t.revivida:
                            # a "parada" saiu andando: é gente nova no lugar, avisa e alerta
                            t.aviso = None
                            t.na_zona.clear()
                            t.zona_alerta.clear()
                            t.saiu_zona.clear()
                if self.grupo == "veiculos" and not t.andou and not t.estacionado:
                    cx, cy = _centro(c)
                    if abs(cx - t.origem[0]) + abs(cy - t.origem[1]) >= t.limiar:
                        t.andou = True
                    elif agora - t.primeiro >= QUIETO_S:
                        t.estacionado = True  # ficou quieto: daqui em diante não chega
            vistas.append(t)
        self.trilhas = [t for t in self.trilhas if agora - t.ultimo <= self._guarda(t, agora)]
        return vistas

    def _parado(self, t: _Trilha, agora: float) -> bool:
        return self.grupo == "veiculos" and (t.estacionado or agora - t.primeiro >= PARADO_S)

    def _guarda(self, t: _Trilha, agora: float) -> float:
        """Por quanto tempo a trilha sobrevive sem ser vista."""
        if self._parado(t, agora):
            return _PERDE_PARADO_S
        if self.grupo in _COMO_PESSOA and not t.andou and (t.aviso is not None or t.zona_alerta):
            return FANTASMA_S  # pessoa parada já avisada: se voltar no mesmo lugar, é a mesma
        return _PERDE_S[self.grupo]

    def confirmada(self, t: _Trilha, agora: float) -> bool:
        if t.hits < 2:
            return False
        if self.grupo == "veiculos":
            return t.andou and not t.estacionado and agora - t.primeiro < PARADO_S
        if self.grupo == "animais":
            return t.andou or (t.certa and t.vistas >= PARADA_VISTAS)
        return t.andou or t.certa or t.vistas >= PARADA_VISTAS


def _recorte(img: np.ndarray, caixas: list[dict], margem: float, minimo: float) -> np.ndarray:
    h, w = img.shape[:2]
    x1 = min(d["x"] for d in caixas)
    y1 = min(d["y"] for d in caixas)
    x2 = max(d["x"] + d["w"] for d in caixas)
    y2 = max(d["y"] + d["h"] for d in caixas)
    mx, my = (x2 - x1) * margem, (y2 - y1) * margem
    cx = (x1 + x2) / 2
    meia = max((x2 - x1) / 2 + mx, minimo / 2)
    a, b = max(0.0, cx - meia), min(1.0, cx + meia)
    c, d = max(0.0, y1 - my), min(1.0, y2 + my)
    return img[int(c * h) : int(d * h), int(a * w) : int(b * w)]


def _jpeg(corte: np.ndarray, qualidade: int = 82) -> str:
    if corte.size == 0:
        return ""
    if corte.shape[1] > _LARGURA:
        corte = cv2.resize(corte, (_LARGURA, int(corte.shape[0] * _LARGURA / corte.shape[1])))
    ok, buf = cv2.imencode(".jpg", corte, [cv2.IMWRITE_JPEG_QUALITY, qualidade])
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""


def _jpeg_perto(corte: np.ndarray) -> str:
    """Foto de perto do alerta de zona, nítida: a pessoa ao longe é um recorte de ~100×250
    pixels do 720p, que o celular ampliava borrado. Amplia aqui com interpolação cúbica (até
    3×, alvo _ALTURA_PERTO), realça as bordas (máscara de nitidez) e comprime menos. Roda só
    no instante do alerta (2–4 ms, medido)."""
    if corte.size == 0:
        return ""
    h, w = corte.shape[:2]
    f = min(3.0, _ALTURA_PERTO / h)
    if f > 1.05:
        corte = cv2.resize(corte, (round(w * f), round(h * f)), interpolation=cv2.INTER_CUBIC)
    borrada = cv2.GaussianBlur(corte, (0, 0), 1.2)
    return _jpeg(cv2.addWeighted(corte, 1.5, borrada, -0.5, 0), 90)


_COR_ZONA = {"invasao": (68, 68, 239), "campainha": (11, 158, 245)}  # BGR, as do painel


def foto_teste(img: np.ndarray, zona: str, pontos: list[tuple[float, float]]) -> str:
    """Foto do botão de teste: a área da zona, com o contorno dela (sem zona: o quadro todo).

    Só roda quando alguém aperta o botão; desenha numa cópia (o quadro pode estar em uso)."""
    if len(pontos) < 3:
        return _jpeg(img)
    h, w = img.shape[:2]
    img = img.copy()
    pts = np.array([[int(x * w), int(y * h)] for x, y in pontos], dtype=np.int32)
    cv2.polylines(img, [pts], True, _COR_ZONA.get(zona, (255, 255, 255)), max(2, h // 240))
    xs, ys = [p[0] for p in pontos], [p[1] for p in pontos]
    caixa = {"x": min(xs), "y": min(ys), "w": max(xs) - min(xs), "h": max(ys) - min(ys)}
    return _jpeg(_recorte(img, [caixa], 0.3, 1 / 3))


class AvisosCamera:
    """Tudo de avisos de uma câmera: grupos marcados e zonas desenhadas."""

    def __init__(
        self, canal: int, zona_cedo: bool = True, foto_perto: int | None = None, toque: bool = True
    ) -> None:
        self._canal = canal
        # Zona por toque (qualquer parte da caixa encostando) ou só pelos pés: ZELO_ZONA_TOQUE.
        self._toque = toque
        # Chaves do .env (ZELO_ZONA_CEDO, ZELO_FOTO_PERTO); os valores são os deste módulo.
        self._na_hora = ZONA_NA_HORA and zona_cedo
        self._margem = MARGEM_ZONA if zona_cedo else 0.0
        self._perto_max = PERTO_MAX if foto_perto is None else foto_perto
        self.grupos: set[str] = set()
        self.zonas: dict[str, list[tuple[float, float]]] = {}
        self._rastreio: dict[str, Rastreio] = {}
        self._avisos: dict[str, deque[float]] = {}
        # aviso -> (grupo, início, trilhas) para a saída silenciosa
        self._abertos: dict[str, tuple[str, float, list[_Trilha]]] = {}
        # aviso -> (área dos objetos, quadro, caixas) do melhor momento da visita. Guarda só a
        # referência do quadro (o decodificador entrega um novo a cada inferência).
        self._melhor: dict[str, tuple[float, np.ndarray, list[dict], float]] = {}
        # aviso -> (área da última foto mandada, quando, quantas "de perto" já foram)
        self._fotos: dict[str, tuple[float, float, int]] = {}
        self._zona_ultima: dict[str, float] = {}  # zona -> último alerta
        # Intervalo mínimo entre avisos da mesma câmera e grupo (perfil escolhido no painel);
        # 0 = só a rajada de sempre (RAJADA_S).
        self.intervalo = 0.0
        self._aqueceu = -1e9

    @property
    def ativo(self) -> bool:
        return bool(self.grupos or self.zonas)

    def define(
        self,
        grupos: set[str],
        zonas: dict[str, list[tuple[float, float]]],
        agora: float,
        intervalo: float | None = None,
    ) -> None:
        if intervalo is not None:
            self.intervalo = max(0.0, float(intervalo))
        self.grupos = set(grupos)
        self.zonas = {k: [_encosta(p) for p in v] for k, v in zonas.items() if len(v) >= 3}
        precisa = self.grupos | (set(_COMO_PESSOA) if self.zonas else set())
        for g in precisa - set(self._rastreio):
            self._rastreio[g] = Rastreio(g, agora)
        for g in set(self._rastreio) - precisa:
            del self._rastreio[g]

    def atualiza(
        self, lista: list[dict], agora: float, img: np.ndarray | None, adiantada: bool = False
    ) -> list[dict]:
        """adiantada: inferência fora do ritmo regular porque alguém está com os pés junto da
        borda de uma zona. Só a zona a usa: o rastreio de veículos nem a vê e o de pessoas não
        conta nada dela para o aviso comum, que continua saindo como se ela não existisse."""
        eventos: list[dict] = []
        for g, r in self._rastreio.items():
            if adiantada and g not in _COMO_PESSOA:
                continue
            vistas = r.atualiza([d for d in lista if d["cls"] in GRUPOS[g]], agora, not adiantada)
            if r.criou:
                r.criou = False
                if agora - self._aqueceu >= AQUECE_PUSH_S:
                    self._aqueceu = agora
                    eventos.append({"type": "aquece", "channel": self._canal})
            if g in _COMO_PESSOA and self.zonas:
                eventos.extend(self._zonas(vistas, agora, img, g))
            if g in self.grupos and not adiantada:
                ev = self._novos(g, r, vistas, agora, img)
                if ev:
                    eventos.append(ev)
        if img is not None and self._abertos:
            eventos.extend(self._guarda_melhor(agora, img))
        eventos.extend(self._saidas(agora))
        return eventos

    def apressa(self, agora: float) -> bool:
        """Vale a pena a próxima inferência vir logo? Sim quando falta só ela para um alerta
        de zona sair (pés na zona pela 1ª vez) ou quando alguém ainda não alertado está com
        os pés junto da borda de uma zona."""
        if self.pendente(agora):
            return True
        if self._margem <= 0 or not self.zonas:
            return False
        for t in self._trilhas_zona():
            if t.ultimo != agora:
                continue
            for zona, poligono in self.zonas.items():
                if (
                    zona not in t.zona_alerta
                    and not t.na_zona.get(zona)
                    # zona descansando não alerta agora: correr não adianta nada (em rua
                    # movimentada ela descansa quase o tempo todo; com esta condição as
                    # inferências a mais caíram de +6,5% para +2,7%, medido em 12/10)
                    and agora - self._zona_ultima.get(zona, -1e9) >= REARMA_S
                    and self._junto(t.caixa, poligono, self._margem)
                ):
                    return True
        return False

    def _trilhas_zona(self) -> list[_Trilha]:
        """Trilhas que as zonas olham: pessoas e cachorros."""
        return [t for g in _COMO_PESSOA if (r := self._rastreio.get(g)) for t in r.trilhas]

    def _na_zona(self, caixa: dict, poligono: list[tuple[float, float]]) -> bool:
        return toca(caixa, poligono) if self._toque else dentro(_pes(caixa), poligono)

    def _rente(self, caixa: dict, poligono: list[tuple[float, float]], folga: float) -> bool:
        """Na zona só de raspão (a menos de `folga` da borda): vale a confirmação."""
        if self._toque:
            return not toca(caixa, poligono, folga)
        return _perto_da_borda(_pes(caixa), poligono, folga)

    def _junto(self, caixa: dict, poligono: list[tuple[float, float]], m: float) -> bool:
        """Ainda fora, mas a menos de `m` da zona (a câmera detecta no ritmo rápido)."""
        if self._toque:
            return not toca(caixa, poligono) and toca(caixa, poligono, -m)
        return _perto_da_borda(_pes(caixa), poligono, m)

    def confirmar(self, agora: float) -> bool:
        """Alguém foi visto agora pela 1ª vez com os pés dentro de uma zona (tenha o alerta
        saído já ou não)? A inferência seguinte vem logo e conta como regular: é a
        confirmação de sempre. Ficou mesmo quando o alerta já saiu na hora para o aviso comum e os veículos
        verem as mesmas inferências de antes (com ela, os avisos das gravações ficaram iguais:
        140 de pessoa e 255 de veículo dos dois lados, medido em 12/10)."""
        if not self.zonas:
            return False
        return any(
            t.ultimo == agora
            and any(
                n == 1 and t.zona_alerta.get(z, agora) == agora for z, n in t.na_zona.items()
            )
            for t in self._trilhas_zona()
        )

    def pendente(self, agora: float) -> bool:
        """Alguém acabou de pôr os pés numa zona e só falta a próxima inferência para o alerta
        sair? Quem chama pode adiantar essa inferência. Só zona: o aviso comum de pessoa ou
        veículo espera a trilha andar, e adiantar a 2ª inferência o atrasava (medido)."""
        if not self.zonas:
            return False
        return any(
            t.ultimo == agora
            and any(n == NA_ZONA - 1 and z not in t.zona_alerta for z, n in t.na_zona.items())
            for t in self._trilhas_zona()
        )

    def _guarda_melhor(self, agora: float, img: np.ndarray) -> list[dict]:
        eventos = []
        for visita, (g, inicio, trilhas) in self._abertos.items():
            vistas = [t.caixa for t in trilhas if t.ultimo == agora]
            if not vistas:
                continue
            area = sum(c["w"] * c["h"] for c in vistas)
            if area > self._melhor.get(visita, (0.0,))[0]:
                self._melhor[visita] = (area, img, [dict(c) for c in vistas], agora)
            # Pessoa chegando mais perto: a foto guardada do aviso é trocada já (quem tocar
            # na notificação vê a de perto), sem esperar a saída e sem push a mais.
            ultima, quando, n = self._fotos.get(visita, (0.0, inicio, 0))
            if (
                g == "pessoas"
                and agora > inicio
                and n < self._perto_max
                and ultima > 0
                and area >= ultima * PERTO_FATOR
                and agora - quando >= PERTO_S
            ):
                self._fotos[visita] = (area, agora, n + 1)
                foto = self._foto(g, img, vistas)
                eventos.append(
                    self._evento("visita", visita, inicio, grupo=g, fase="perto", jpeg=foto)
                )
        return eventos

    def _novos(
        self, g: str, r: Rastreio, vistas: list[_Trilha], agora: float, img: np.ndarray | None
    ) -> dict | None:
        novas = [t for t in vistas if t.aviso is None and r.confirmada(t, agora)]
        if not novas or img is None:
            return None  # sem quadro novo (cena parada) não há objeto novo de verdade
        fila = self._avisos.setdefault(g, deque())
        while fila and agora - fila[0] > JANELA_S:
            fila.popleft()
        if fila and agora - fila[-1] < RAJADA_S[g]:
            # rajada: junta ao último aviso deste grupo (o mesmo objeto em outra trilha, ou
            # o carro de trás) — a saída silenciosa passa a esperar estes também
            ultimo = next((v for v, (gg, _, _) in reversed(self._abertos.items()) if gg == g), None)
            for t in novas:
                t.aviso = ultimo or "rajada"
            if ultimo:
                self._abertos[ultimo][2].extend(novas)
            return None
        if fila and agora - fila[-1] < self.intervalo:
            # Perfil com intervalo mínimo: quem chega enquanto a visita anterior ainda está
            # na câmera entra nela (a saída espera por todos). Sem visita aberta, fica para
            # depois: se ainda estiver na câmera quando o intervalo acabar, avisa então.
            ultimo = next((v for v, (gg, _, _) in reversed(self._abertos.items()) if gg == g), None)
            if ultimo:
                for t in novas:
                    t.aviso = ultimo
                self._abertos[ultimo][2].extend(novas)
            return None
        visita = f"{self._canal}-{_LETRA[g]}-{int(agora * 1000)}"
        for t in novas:
            t.aviso = visita  # mesmo no teto: não avisa depois "atrasado"
        if len(fila) >= MAX_AVISOS:
            return None
        fila.append(agora)
        self._abertos[visita] = (g, agora, novas)
        contagem: dict[str, int] = {}
        for t in novas:
            # caminhão e carreta são CARRO por dentro; no texto do aviso vale o tipo
            nome = t.caixa.get("sub") or t.caixa["cls"]
            contagem[nome] = contagem.get(nome, 0) + 1
        foto = self._foto(g, img, [t.caixa for t in novas])
        self._fotos[visita] = (sum(t.caixa["w"] * t.caixa["h"] for t in novas), agora, 0)
        # As caixas vão junto só para o log do gateway: aviso falso num ponto fixo (telhado,
        # prateleira) vira ZELO_IGNORAR_<canal> copiando daqui, sem caçar a caixa ao vivo.
        caixas = [[t.caixa[k] for k in ("x", "y", "w", "h")] for t in novas]
        return self._evento(
            "visita",
            visita,
            agora,
            grupo=g,
            fase="entrou",
            contagem=contagem,
            caixas=caixas,
            jpeg=foto,
        )

    @staticmethod
    def _foto(g: str, img: np.ndarray, caixas: list[dict]) -> str:
        """Foto do aviso. Pessoa: de perto e nítida (recorte justo, ampliado e realçado, como a
        da zona); veículo: com o entorno, que é o que diz de onde ele vem."""
        if g in _COMO_PESSOA:
            return _jpeg_perto(_recorte(img, caixas, 0.25, 0.0))
        return _jpeg(_recorte(img, caixas, 0.35, 1 / 3))

    def _zonas(
        self, vistas: list[_Trilha], agora: float, img: np.ndarray | None, g: str = "pessoas"
    ) -> list[dict]:
        eventos = []
        for t in vistas:
            for zona, poligono in self.zonas.items():
                if not self._na_zona(t.caixa, poligono):
                    t.na_zona[zona] = 0
                    if zona in t.zona_alerta:
                        t.saiu_zona.add(zona)
                    continue
                t.na_zona[zona] = t.na_zona.get(zona, 0) + 1
                # quem já vinha sendo seguido alerta na 1ª inferência dentro (longe da
                # borda); quem nasce dentro ou toca rente à linha, na 2ª
                precisa = (
                    1
                    if self._na_hora
                    and t.todas > t.na_zona[zona]
                    and not self._rente(t.caixa, poligono, NA_HORA_FOLGA)
                    else NA_ZONA
                )
                if t.na_zona[zona] < precisa or img is None:
                    continue
                if zona in t.zona_alerta and not (
                    zona in t.saiu_zona and agora - t.zona_alerta[zona] >= REARMA_S
                ):
                    continue  # parada dentro não repete; saiu e voltou só depois de REARMA_S
                if agora - self._zona_ultima.get(zona, -1e9) < REARMA_S:
                    # Zona descansando. Quem entrou agora NÃO fica marcado: se ainda estiver
                    # dentro quando o descanso acabar, alerta (antes ficava marcado e nunca
                    # alertava — 2ª pessoa que entra 30 s depois da 1ª e fica na loja).
                    continue
                t.saiu_zona.discard(zona)
                t.zona_alerta[zona] = agora  # esta pessoa não alerta de novo nesta zona
                self._zona_ultima[zona] = agora
                visita = f"{self._canal}-{_LETRA[zona]}-{int(agora * 1000)}"
                # De perto: só a pessoa, margem pequena (o contexto é a própria zona).
                foto = _jpeg_perto(_recorte(img, [t.caixa], 0.15, 0.0))
                quem = {"objeto": "cachorro"} if g == "animais" else {}
                eventos.append(self._evento("zona", visita, agora, zona=zona, jpeg=foto, **quem))
        return eventos

    def _saidas(self, agora: float) -> list[dict]:
        eventos = []
        for visita, (g, inicio, trilhas) in list(self._abertos.items()):
            if all(agora - t.ultimo >= SAI_S for t in trilhas):
                del self._abertos[visita]
                self._fotos.pop(visita, None)
                fim = max(t.ultimo for t in trilhas)
                melhor = self._melhor.pop(visita, None)
                # Só manda foto nova se a melhor não for a do próprio aviso (instante inicial).
                foto = self._foto(g, melhor[1], melhor[2]) if melhor and melhor[3] > inicio else ""
                eventos.append(
                    self._evento(
                        "visita",
                        visita,
                        inicio,
                        grupo=g,
                        fase="saiu",
                        duracaoS=round(fim - inicio),
                        jpeg=foto,
                    )
                )
        return eventos

    def _evento(self, tipo: str, visita: str, ts: float, **extra) -> dict:
        return {
            "type": tipo,
            "channel": self._canal,
            "visita": visita,
            "ts": int(ts * 1000),
            **extra,
        }
