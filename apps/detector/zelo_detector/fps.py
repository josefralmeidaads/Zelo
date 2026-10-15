"""Vídeo normal (JPEG) do ao vivo: quadros por segundo e resolução, fixos ou automáticos.

Dois seletores no painel (Ajustes), cada um com "automático" ou valor fixo:
- quadros por segundo: 11 a 15;
- resolução: inteira (como a câmera manda) ou menor (352 px de largura, o tamanho do
  substream do DVR). Só muda câmera cuja imagem é maior que isso — hoje, a da chácara.

O que está em automático desce uma ESCADA quando falta recurso e sobe de volta quando sobra,
um degrau de cada vez. Do que menos se nota para o que mais se nota:
  1. resolução menor                 (a da chácara: 50 KB -> 16 KB por quadro, medido em 12/10)
  2. 13 quadros por segundo
  3. 12 quadros por segundo          (piso: com teto 11 a entrega cai para 10 nos segundos ruins)
  4. JPEG mais comprimido            (qualidade 55: ~22% menos bytes por ~1,5 dB)
Com MUITAS câmeras ao vivo ao mesmo tempo (6 ou mais: a grade 3×3 das 9 câmeras) a resolução
automática já começa na menor: cada câmera ocupa um pedaço pequeno da tela e as três de
640×360 custavam sozinhas 10 Mbps e um quarto do tempo de compressão (medido em 13/10). Com
uma câmera aberta em tela cheia volta a ser a inteira.

Aperto forte (o painel mais bem ligado perde mais da metade dos quadros): desce um degrau a
cada conta (5 s), sem esperar os 10 s — rede de celular não melhora esperando.

Sinais (de microssegundos):
- a rede dos painéis: fração dos quadros JPEG que o painel MAIS BEM ligado não recebeu (vem do
  gateway). Quadro que não chega a ninguém é só CPU gasta;
- CPU da máquina: o JPEG (conversão + compressão) é CPU.
RAM livre e latência da inferência saíram da escada em 15/10: menos quadros no ao vivo não
devolvem memória (os buffers são os mesmos) nem aliviam a GPU (o JPEG é na CPU). Com o app do
Claude aberto esta máquina vive com 450–950 MB livres e a escada descia a 12–13 quadros/s à toa
(visto no registro de 15/10, canais 1 e 2 "sem fluidez"). Quem cuida da RAM é o modelo (auto.py)
e o teto de detecção (teto.py).

Só existe enquanto alguém assiste em JPEG: sem painel não roda nada e tudo volta ao topo. O
ao vivo econômico (H.264) não passa por aqui — é repassado como a câmera manda. A detecção
também não: o ritmo dela (5 por segundo) é outro relógio.
"""

from __future__ import annotations

from .auto import _CpuMaquina

MINIMO = 11
MAXIMO = 15
PISO_AUTO = 12
LARGURA_MENOR = 352
QUALIDADE_ECON = 55
# Aperto por _DESCE_S: desce um degrau. Folga por _SOBE_S: sobe um.
_DESCE_S = 10.0
_SOBE_S = 10.0
_DESCE_FORTE_S = 4.0  # com mais da metade dos quadros perdida: um degrau por conta
_DESCARTE_FORTE = 0.5
MUITAS = 6  # câmeras ao vivo em JPEG a partir das quais o automático usa a resolução menor
# só volta à inteira com duas câmeras a menos que isso (não fica trocando entre 5 e 6)
_APERTO = {"descarte": 0.25, "cpu": 85.0}
_FOLGA = {"descarte": 0.05, "cpu": 70.0}


class Regente:
    """Decide quadros por segundo, resolução e compressão; quem chama aplica nas câmeras."""

    def __init__(self, teto_env: int, muitas: int = MUITAS) -> None:
        # ZELO_VIVO_MUITAS: câmeras ao vivo a partir das quais o automático usa a resolução
        # menor (0 = nunca: só a escada decide, como era até 12/10)
        self._muitas_de = muitas
        # O .env continua sendo o limite de cima (ZELO_DISPLAY_FPS); abaixo de 11 vale ele.
        self.maximo = max(1, min(MAXIMO, teto_env)) if teto_env > 0 else MAXIMO
        self.minimo = min(MINIMO, self.maximo)
        self.modo: str | int = "auto"  # quadros por segundo: "auto" ou fixo
        self.res: str = "auto"  # resolução: "auto" | "inteira" | "menor"
        self.nivel = 0  # degraus descidos
        self.descarte = 0.0  # fração de quadros JPEG que os painéis não receberam (do gateway)
        self.muitas = False  # 6+ câmeras ao vivo: o automático já usa a resolução menor
        self._cpu = _CpuMaquina()
        self._aperto_desde: float | None = None
        self._folga_desde: float | None = None

    # ── escolhas do painel ────────────────────────────────────────────
    def define(self, modo: object = None, res: object = None) -> None:
        """Escolhas do painel; None = não mexe naquela. Qualquer troca volta ao topo."""
        if modo is not None:
            if isinstance(modo, (int, float)) and not isinstance(modo, bool):
                self.modo = max(self.minimo, min(self.maximo, int(modo)))
            else:
                self.modo = "auto"
        if res is not None:
            self.res = res if res in ("inteira", "menor") else "auto"
        self.nivel = 0
        self._aperto_desde = self._folga_desde = None

    def rede(self, descarte: object) -> None:
        if isinstance(descarte, (int, float)) and not isinstance(descarte, bool):
            self.descarte = max(0.0, min(1.0, float(descarte)))

    # ── a escada ──────────────────────────────────────────────────────
    def _tetos(self) -> list[int]:
        """Tetos de quadros do automático, do topo ao piso (15, 13, 12 com o máximo em 15)."""
        return [self.maximo] + [v for v in (13, PISO_AUTO) if v < self.maximo]

    def _degraus(self) -> list[str]:
        d: list[str] = []
        if self.res == "auto":
            d.append("res")
        if self.modo == "auto":
            d += ["fps"] * (len(self._tetos()) - 1)
        if d:
            d.append("q")  # só quem deixou algo em automático aceita a compressão maior
        return d

    def _desceu(self, que: str) -> int:
        return self._degraus()[: self.nivel].count(que)

    @property
    def atual(self) -> int:
        """Teto de quadros por segundo em vigor."""
        return int(self.modo) if self.modo != "auto" else self._tetos()[self._desceu("fps")]

    @property
    def menor(self) -> bool:
        """Resolução menor em vigor?"""
        return self.res == "menor" or (self.res == "auto" and (self.muitas or self._desceu("res") > 0))

    @property
    def economia(self) -> bool:
        """JPEG mais comprimido em vigor?"""
        return self._desceu("q") > 0

    def estado(self) -> tuple[int, bool, bool]:
        return (self.atual, self.menor, self.economia)

    def passo(self, agora: float, assistindo: bool | int, lat_ms: float) -> bool:
        """Chamado a cada ~5 s. assistindo: quantas câmeras estão ao vivo em JPEG (ou só
        sim/não). True = o estado mudou (quem chama aplica)."""
        cpu = self._cpu.amostra()  # sempre: a medida é desde a chamada anterior
        antes = self.estado()
        degraus = self._degraus()
        vendo = int(assistindo)
        m = self._muitas_de
        self.muitas = m > 0 and (vendo >= m or (self.muitas and vendo > max(1, m - 2)))
        if not assistindo or not degraus:
            # ninguém vendo (ou tudo fixo): nada a decidir; quem abrir depois começa do topo
            self.nivel = 0
            self._aperto_desde = self._folga_desde = None
            return self.estado() != antes
        a, f = _APERTO, _FOLGA
        aperto = self.descarte > a["descarte"] or cpu > a["cpu"]
        folga = self.descarte < f["descarte"] and cpu < f["cpu"]
        if aperto:
            self._folga_desde = None
            if self._aperto_desde is None:
                self._aperto_desde = agora
            espera = _DESCE_FORTE_S if self.descarte > _DESCARTE_FORTE else _DESCE_S
            if agora - self._aperto_desde >= espera and self.nivel < len(degraus):
                self._aperto_desde = agora
                self.nivel += 1
        elif folga and self.nivel > 0:
            self._aperto_desde = None
            if self._folga_desde is None:
                self._folga_desde = agora
            if agora - self._folga_desde >= _SOBE_S:
                self._folga_desde = agora
                self.nivel -= 1
        else:
            self._aperto_desde = self._folga_desde = None
        return self.estado() != antes
