"""Quantas câmeras detectam ao mesmo tempo: 4, 6 ou automático (pedido do usuário, 13/10).

O painel escolhe as câmeras (até 6, na ordem em que foram ligadas) e o modo:
- 4, 5 ou 6: fixo — detectam as primeiras 4 (5, 6) da lista;
- automático: detectam até 6; quando a máquina fica sem folga por 10 s (CPU > 85%,
  inferência média > 120 ms ou RAM livre < 350 MB) as que passam de 4 são PAUSADAS (as
  últimas ligadas), e voltam depois de folga contínua (CPU < 70%, inferência < 80 ms, RAM
  > 500 MB). A espera para voltar começa em 1 min e dobra a cada pausa (até 10 min), para não ficar
  liga-desliga quando 6 câmeras não cabem e 4 cabem; 30 min sem pausa zera a conta.

Câmera pausada fecha o stream de detecção (custo 0); o ao vivo dela continua normal.
Custo do controle: uma conta a cada 5 s na thread da vigia.
"""

from __future__ import annotations

from .auto import _CpuMaquina, ram_livre_mb

MENOR = 4
MAIOR = 6
_APERTO = {"cpu": 85.0, "lat_ms": 120.0, "ram_mb": 350.0}
_FOLGA = {"cpu": 70.0, "lat_ms": 80.0, "ram_mb": 500.0}
_DESCE_S = 10.0
_SOBE_S = 30.0
_SOBE_MAX_S = 600.0
_ESQUECE_S = 1800.0


class Teto:
    def __init__(self) -> None:
        self.modo: str | int = "auto"
        self.ativas = MAIOR
        self._cpu = _CpuMaquina()
        self._aperto_desde: float | None = None
        self._folga_desde: float | None = None
        self._espera_sobe = _SOBE_S
        self._pausou_em = 0.0

    def define(self, modo: object) -> None:
        self.modo = modo if modo in (MENOR, 5, MAIOR) else "auto"
        self.ativas = self.modo if isinstance(self.modo, int) else MAIOR
        self._aperto_desde = self._folga_desde = None
        self._espera_sobe = _SOBE_S

    def passo(self, agora: float, lat_ms: float, escolhidas: int) -> bool:
        """Chamado a cada ~5 s. True = mudou quantas detectam (quem chama aplica)."""
        cpu = self._cpu.amostra()  # sempre: a medida é desde a chamada anterior
        antes = self.ativas
        if self.modo != "auto" or escolhidas <= MENOR:
            # fixo, ou nada a pausar: no automático fica pronto para as 6
            self.ativas = self.modo if isinstance(self.modo, int) else MAIOR
            self._aperto_desde = self._folga_desde = None
            return self.ativas != antes
        if self._pausou_em and agora - self._pausou_em > _ESQUECE_S and self.ativas == MAIOR:
            self._espera_sobe = _SOBE_S
        ram = ram_livre_mb()
        a, f = _APERTO, _FOLGA
        aperto = cpu > a["cpu"] or lat_ms > a["lat_ms"] or ram < a["ram_mb"]
        folga = cpu < f["cpu"] and lat_ms < f["lat_ms"] and ram > f["ram_mb"]
        if aperto and self.ativas > MENOR:
            self._folga_desde = None
            if self._aperto_desde is None:
                self._aperto_desde = agora
            if agora - self._aperto_desde >= _DESCE_S:
                self.ativas, self._aperto_desde, self._pausou_em = MENOR, None, agora
                self._espera_sobe = min(self._espera_sobe * 2, _SOBE_MAX_S)
        elif folga and self.ativas < MAIOR:
            self._aperto_desde = None
            if self._folga_desde is None:
                self._folga_desde = agora
            if agora - self._folga_desde >= self._espera_sobe:
                self.ativas, self._folga_desde = MAIOR, None
        else:
            self._aperto_desde = self._folga_desde = None
        return self.ativas != antes
