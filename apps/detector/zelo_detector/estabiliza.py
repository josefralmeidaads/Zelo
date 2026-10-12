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

    def filtra(self, dets: list[Detection], lembra: bool = True) -> list[Detection]:
        """dets inferidas com limiar FICA; devolve as que ficam na tela.

        lembra=False (inferência a mais, fora do ritmo regular): usa a memória sem trocá-la.
        Um objeto fraco só continua na tela se aparecer em TODA inferência seguida; cada
        inferência a mais era uma chance a mais de ele falhar uma vez e sumir (medido em
        12/10: −3 avisos de veículo em 78 com as adiantadas mexendo na memória)."""
        fica = [
            d
            for d in dets
            if d.conf >= ENTRA or any(a.cls == d.cls and _iou(a, d) >= MESMO for a in self._antes)
        ]
        if lembra:
            self._antes = fica
        return fica

    def reinicia(self) -> None:
        self._antes = []


# Pessoa fraca que anda (canal 4: a segunda pessoa no fundo do corredor sai com 0,15–0,30).
# Baixar ENTRA para todos traria falsos parados (planta, telhado, placa); exigir que a caixa
# fraca persista e ANDE separa gente de textura. Ideia do ByteTrack/BoT-SORT (detecção de baixa
# confiança vale com contexto temporal). Medido nas gravações: ver docs/relatorio-2026-10-10.md.
PISO = 0.15
SEGUIDAS = 3  # inferências em que foi vista (~0,6 s a 5/s)
# Inferências perdidas toleradas entre duas vistas (a pessoa ao fundo cai abaixo do PISO num
# quadro e volta no seguinte). Medido em 12 gravações: com 1, o canal 4 ganha +3 caixas de
# dia e perde 1 à noite, e aparece um episódio a mais no canal 1 à noite — sem ganho: fica 0.
FALHAS = 0
ANDA = 0.02  # deslocamento do centro desde a 1ª vista (soma |dx|+|dy|, fração do quadro)
_DENTRO = 0.5


def _dentro(a: Detection, b: Detection) -> float:
    """Fração de a dentro de b."""
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    return ix * iy / (a.w * a.h + 1e-9)


class _Cand:
    __slots__ = ("d", "vistas", "perdas", "x0", "y0", "aceita")

    def __init__(self, d: Detection) -> None:
        self.d = d
        self.vistas = 1
        self.perdas = 0  # inferências seguidas sem ser vista
        self.x0 = d.x + d.w / 2
        self.y0 = d.y + d.h / 2
        self.aceita = False


class Andando:
    """Por câmera: PESSOA abaixo de ENTRA vira caixa quando persiste e anda."""

    def __init__(self, falhas: int = FALHAS) -> None:
        self._falhas = falhas
        self._cands: list[_Cand] = []

    def filtra(self, fracas: list[Detection], na_tela: list[Detection]) -> list[Detection]:
        """fracas: PISO ≤ conf < ENTRA (qualquer classe); devolve as pessoas aceitas agora."""
        livres = [
            d
            for d in fracas
            if d.cls == "PESSOA"
            and not any(_dentro(d, b) > _DENTRO or _dentro(b, d) > _DENTRO for b in na_tela)
        ]
        antes = self._cands
        novos: list[_Cand] = []
        for d in livres:
            k = max(antes, key=lambda c: _iou(c.d, d), default=None)
            if k is not None and _iou(k.d, d) >= 0.3:
                antes.remove(k)
                k.d = d
                k.vistas += 1
                k.perdas = 0
                novos.append(k)
            else:
                novos.append(_Cand(d))
        vistos = len(novos)
        for c in antes:  # não vista agora: espera um pouco antes de esquecer
            c.perdas += 1
            if c.perdas <= self._falhas:
                novos.append(c)
        self._cands = novos
        aceitas = []
        for c in novos[:vistos]:
            cx, cy = c.d.x + c.d.w / 2, c.d.y + c.d.h / 2
            if not c.aceita and c.vistas >= SEGUIDAS and abs(cx - c.x0) + abs(cy - c.y0) >= ANDA:
                c.aceita = True
            if c.aceita:
                aceitas.append(c.d)
        return aceitas

    def reinicia(self) -> None:
        self._cands = []
