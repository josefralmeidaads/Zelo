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
# Previsão da caixa lembrada (ZELO_HISTERESE_ANDA): um salto grande no relógio (câmera reaberta,
# pausa do teto) não vale como "andou" — a caixa iria parar do outro lado do quadro.
PREVE_MAX_S = 1.0
# Velocidade acima da qual a conta é ruído (atravessaria o quadro em menos de 0,3 s): não prevê.
PREVE_V_MAX = 3.0


def _iou(a: Detection, b: Detection) -> float:
    ix = max(0.0, min(a.x + a.w, b.x + b.w) - max(a.x, b.x))
    iy = max(0.0, min(a.y + a.h, b.y + b.h) - max(a.y, b.y))
    i = ix * iy
    return i / (a.w * a.h + b.w * b.h - i + 1e-9)


def _anda(d: Detection, dx: float, dy: float) -> Detection:
    """A mesma caixa deslocada. Só para comparar: nada deste objeto sai do detector."""
    return Detection(d.cls, d.conf, d.x + dx, d.y + dy, d.w, d.h, d.sub)


class Histerese:
    """Por câmera: lembra o que estava na tela na inferência anterior.

    `prevê` (ZELO_HISTERESE_ANDA, 18/10): antes de comparar, a caixa lembrada é andada pela
    velocidade que ela vinha tendo. Sem isso, a conta é "IoU ≥ 0,5 com o lugar ANTIGO": um
    veículo que anda meia caixa entre duas inferências já não casa, a detecção fraca dele é
    descartada e a caixa some e volta — o "pulando / se perdendo" dos canais 1 e 2 à noite,
    onde a confiança fica justamente na faixa fraca (0,20–0,35). Custo: duas somas por caixa.

    `fica` (ZELO_HISTERESE_FICA) e `falhas` (ZELO_HISTERESE_FALHAS), medidos em 18/10 no canal 2:
    o caminhão encostado na câmera (baú chapado, cortado pela borda, no IR) é visto como CARRO com
    confiança MEDIANA de 0,495, mas despenca para 0,08–0,12 em 170 dos 448 quadros e some de todo
    em 71. Com `fica` 0,20 e nenhuma falha tolerada, a memória é jogada fora no primeiro quadro
    ruim e a caixa pisca. `falhas` é o "max_age" dos rastreadores (SORT/ByteTrack): o objeto já
    CONFIRMADO (passou de ENTRA) continua na tela por algumas inferências sem ser visto.

    Risco de `falhas`: a caixa continua sem objeto embaixo ("fantasma") — por isso vale só para
    VEÍCULO, nunca para pessoa ou cachorro, que são quem dispara zona. Os dois padrões são os de
    hoje (0,20 e 0 falhas): só mudam se a medida nas gravações mandar.
    """

    def __init__(self, preve: bool = False, fica: float = FICA, falhas: int = 0) -> None:
        self._antes: list[Detection] = []
        self._vel: list[tuple[float, float]] = []  # fração do quadro por segundo, por caixa de _antes
        self._idade: list[int] = []  # inferências seguidas sem ver esta caixa
        self._t = 0.0
        self._preve = preve
        self._fica = fica
        self._falhas = max(0, falhas)

    def filtra(self, dets: list[Detection], lembra: bool = True, agora: float = 0.0) -> list[Detection]:
        """dets inferidas com limiar FICA; devolve as que ficam na tela.

        lembra=False (inferência a mais, fora do ritmo regular): usa a memória sem trocá-la.
        Um objeto fraco só continua na tela se aparecer em TODA inferência seguida; cada
        inferência a mais era uma chance a mais de ele falhar uma vez e sumir (medido em
        12/10: −3 avisos de veículo em 78 com as adiantadas mexendo na memória)."""
        dt = agora - self._t if (self._preve and self._t and agora) else 0.0
        if dt > 0 and dt <= PREVE_MAX_S:
            antes = [_anda(a, vx * dt, vy * dt) for a, (vx, vy) in zip(self._antes, self._vel)]
        else:
            antes = self._antes
        fica: list[Detection] = []
        usados: set[int] = set()
        for d in dets:
            if d.conf < self._fica:
                continue
            par = next(
                (i for i, a in enumerate(antes) if a.cls == d.cls and _iou(a, d) >= MESMO), None
            )
            if d.conf >= ENTRA or par is not None:
                fica.append(d)
                if par is not None:
                    usados.add(par)
        idades = [0] * len(fica)
        if self._falhas:
            # Veículo confirmado que sumiu desta inferência: continua na tela por até `falhas`
            # inferências, com a última caixa conhecida. Pessoa e cachorro nunca (zona).
            for i, a in enumerate(antes):
                if i in usados or a.cls not in ("CARRO", "MOTO"):
                    continue
                idade = (self._idade[i] if i < len(self._idade) else 0) + 1
                if idade <= self._falhas:
                    fica.append(a)
                    idades.append(idade)
        if lembra:
            if self._preve:
                self._vel = self._velocidades(fica, antes, dt)
                self._t = agora
            self._antes = fica
            self._idade = idades
        return fica

    def _velocidades(
        self, fica: list[Detection], antes: list[Detection], dt: float
    ) -> list[tuple[float, float]]:
        """Velocidade de cada caixa que fica, pela do mesmo objeto na inferência anterior.

        O par NÃO pode ser por IoU: é justamente o veículo rápido, que não sobrepõe a caixa de
        200 ms antes, quem precisa da velocidade — com IoU ela nunca se estabeleceria. Vale o
        centro mais perto da mesma classe, desde que ele tenha andado menos que o próprio
        tamanho da caixa (critério de rastreador: além disso são objetos diferentes).

        `antes` já vem previsto, então `d − a` é só a CORREÇÃO: soma-se à velocidade anterior.
        Sem par, sem tempo medido ou com velocidade absurda, velocidade zero — caixa nova não é
        empurrada para lugar nenhum."""
        if dt <= 0:
            return [(0.0, 0.0)] * len(fica)
        out: list[tuple[float, float]] = []
        for d in fica:
            cx, cy = d.x + d.w / 2, d.y + d.h / 2
            limite = max(d.w, d.h)
            melhor = -1
            melhor_dist = limite
            for i, a in enumerate(antes):
                if a.cls != d.cls:
                    continue
                dist = ((cx - a.x - a.w / 2) ** 2 + (cy - a.y - a.h / 2) ** 2) ** 0.5
                if dist <= melhor_dist:
                    melhor, melhor_dist = i, dist
            if melhor < 0:
                out.append((0.0, 0.0))
                continue
            a = antes[melhor]
            vx0, vy0 = self._vel[melhor] if melhor < len(self._vel) else (0.0, 0.0)
            vx = vx0 + (d.x - a.x) / dt
            vy = vy0 + (d.y - a.y) / dt
            out.append((vx, vy) if (vx * vx + vy * vy) ** 0.5 <= PREVE_V_MAX else (0.0, 0.0))
        return out

    def reinicia(self) -> None:
        self._antes = []
        self._vel = []
        self._idade = []
        self._t = 0.0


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
