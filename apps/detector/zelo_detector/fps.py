"""Quadros por segundo do ao vivo normal (JPEG): fixo (11 a 15) ou automático.

No automático o teto começa no máximo e desce quando gerar quadro é esforço jogado fora ou
quando a máquina está sem folga; volta a subir, devagar, quando a folga volta. Sinais (os
mesmos do modo automático do modelo, todos de microssegundos):
- a rede dos painéis: o gateway diz que fração dos quadros JPEG ele está descartando porque o
  painel não dá conta (4G, por exemplo). Quadro que não chega a ninguém é só CPU gasta;
- CPU da máquina, RAM livre e latência da inferência (a GPU disputada aparece nela).

Só existe enquanto alguém assiste em JPEG: sem painel não roda nada. O ao vivo econômico
(H.264) não passa por aqui — ele é repassado no ritmo da câmera. A detecção também não: o
ritmo dela (5 por segundo) é outro relógio.
"""

from __future__ import annotations

from .auto import _CpuMaquina, ram_livre_mb

MINIMO = 11
MAXIMO = 15
# Piso do automático: com teto 11 a entrega fica em 10–11 nos segundos ruins (medido em 12/10);
# o pedido é nunca menos de 11, então o automático para em 12. Quem escolhe 11 à mão tem 11.
MINIMO_AUTO = 12
# Aperto por _DESCE_S: desce 2 de uma vez (sair logo do aperto). Folga por _SOBE_S: sobe 1
# (de 12 a 15 em 30 s; com 30 s por degrau, quem abria o painel no computador depois de um
# celular em 4G ficava 2 min abaixo do máximo).
_DESCE_S = 10.0
_SOBE_S = 10.0
_APERTO = {"descarte": 0.25, "cpu": 85.0, "ram_mb": 350.0, "lat_ms": 120.0}
# Último recurso para rede que não leva o vídeo normal: já no piso e os painéis ainda perdendo
# quadros por _ECON_S -> o JPEG sai mais comprimido (QUALIDADE_ECON; medido em 12/10 com
# quadros reais: de 70 para 55 são ~22% menos bytes por ~1,5 dB). Só volta à qualidade normal
# depois de _ECON_SAI_S no teto máximo sem perda nenhuma: não fica indo e voltando.
QUALIDADE_ECON = 55
_ECON_S = 10.0
_ECON_SAI_S = 60.0
_FOLGA = {"descarte": 0.05, "cpu": 70.0, "ram_mb": 500.0, "lat_ms": 80.0}


class Regente:
    """Decide o teto do ao vivo; quem chama aplica nas câmeras."""

    def __init__(self, teto_env: int) -> None:
        # O .env continua sendo o limite de cima (ZELO_DISPLAY_FPS); abaixo de 11 vale ele.
        self.maximo = max(1, min(MAXIMO, teto_env)) if teto_env > 0 else MAXIMO
        self.minimo = min(MINIMO, self.maximo)
        self.piso_auto = min(MINIMO_AUTO, self.maximo)
        self.modo: str | int = "auto"
        self.atual = self.maximo
        self.descarte = 0.0  # fração de quadros JPEG que os painéis não receberam (do gateway)
        self._cpu = _CpuMaquina()
        self._aperto_desde: float | None = None
        self._folga_desde: float | None = None
        self.economia = False  # JPEG mais comprimido (rede que não leva nem o piso)
        self._econ_desde: float | None = None
        self._boa_desde: float | None = None

    def define(self, modo: object) -> int:
        """Escolha do painel: "auto" ou um número. Devolve o teto que passa a valer."""
        if isinstance(modo, (int, float)) and not isinstance(modo, bool):
            self.modo = max(self.minimo, min(self.maximo, int(modo)))
            self.atual = self.modo
        else:
            self.modo = "auto"
            self.atual = self.maximo
        self._aperto_desde = self._folga_desde = None
        self.economia = False
        self._econ_desde = self._boa_desde = None
        return self.atual

    def rede(self, descarte: object) -> None:
        if isinstance(descarte, (int, float)):
            self.descarte = max(0.0, min(1.0, float(descarte)))

    def passo(self, agora: float, assistindo: bool, lat_ms: float) -> int | None:
        """Chamado a cada ~5 s. Novo teto, ou None para manter."""
        cpu = self._cpu.amostra()  # sempre: a medida é desde a chamada anterior
        if self.modo != "auto" or not assistindo:
            self._aperto_desde = self._folga_desde = None
            self.economia = False
            self._econ_desde = self._boa_desde = None
            if self.modo == "auto" and not assistindo and self.atual != self.maximo:
                self.atual = self.maximo  # quem abrir o painel depois começa do máximo
                return self.atual
            return None
        ram = ram_livre_mb()
        a, f = _APERTO, _FOLGA
        # qualidade do JPEG: entra no piso com a rede ainda perdendo; sai no teto sem perda
        if self.atual <= self.piso_auto and self.descarte > a["descarte"]:
            if self._econ_desde is None:
                self._econ_desde = agora
            elif agora - self._econ_desde >= _ECON_S:
                self.economia = True
        else:
            self._econ_desde = None
        if self.economia and self.atual >= self.maximo and self.descarte < f["descarte"]:
            if self._boa_desde is None:
                self._boa_desde = agora
            elif agora - self._boa_desde >= _ECON_SAI_S:
                self.economia = False
                self._boa_desde = None
        else:
            self._boa_desde = None
        aperto = self.descarte > a["descarte"] or cpu > a["cpu"] or ram < a["ram_mb"] or lat_ms > a["lat_ms"]
        folga = self.descarte < f["descarte"] and cpu < f["cpu"] and ram > f["ram_mb"] and lat_ms < f["lat_ms"]
        if aperto:
            self._folga_desde = None
            if self._aperto_desde is None:
                self._aperto_desde = agora
            if agora - self._aperto_desde >= _DESCE_S and self.atual > self.piso_auto:
                self._aperto_desde = agora
                self.atual = max(self.piso_auto, self.atual - 2)
                return self.atual
            return None
        self._aperto_desde = None
        if folga and self.atual < self.maximo:
            if self._folga_desde is None:
                self._folga_desde = agora
            if agora - self._folga_desde >= _SOBE_S:
                self._folga_desde = agora
                self.atual += 1
                return self.atual
        else:
            self._folga_desde = None
        return None
