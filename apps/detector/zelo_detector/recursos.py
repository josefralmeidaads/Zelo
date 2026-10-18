"""Modo de recursos: quem decide as trocas de custo do ao vivo econômico (18/10, pedido do dono).

O econômico recodifica as câmeras HEVC em H.264 e é o maior item de CPU do detector: medido em
18/10 na produção, o detector gasta 163,8 pontos de um núcleo no econômico contra 130,2 no normal.
O preset do x264 é uma troca direta: preset mais rápido gasta menos CPU e manda mais bytes.

O ponto é que **CPU e rede puxam para lados opostos**, e qual deles aperta muda com a hora e com
quem está olhando (o celular no 4G aperta a rede; o notebook no limite de energia aperta a CPU).
Então não há valor fixo certo: o que existe é o gargalo do momento.

    rede apertada, CPU folgada  -> preset mais LENTO  (menos bytes, mais CPU)
    CPU apertada, rede folgada  -> preset mais RÁPIDO (menos CPU, mais bytes)
    as duas apertadas           -> fica onde está: nenhuma troca ajuda. Quem resolve aí é a
                                   escada do vídeo normal (fps.py) e o teto de detecção.
    as duas folgadas            -> volta ao preset de referência

Três modos (o dono escolhe no painel):
    manual      nada muda sozinho: vale o preset que ele pôs, aconteça o que acontecer.
    híbrido     parte do preset dele e só PROTEGE: com aperto sustentado desce para um mais
                rápido e volta ao dele quando sobra folga. Nunca fica mais lento que o escolhido.
    automático  anda nos dois sentidos pela escada inteira, buscando a melhor imagem por byte
                que a máquina aguenta agora.

Sinais: os mesmos que o resto do Zelo já usa, todos de microssegundos — CPU da máquina
(`auto._CpuMaquina`, GetSystemTimes), RAM livre (GlobalMemoryStatusEx) e a fração de quadros que
o painel mais bem ligado não recebeu, que o gateway já manda ao detector (`rede`). Nada de WMI.

Histerese no molde do `auto.py`: desce rápido no aperto e sobe devagar na folga, e nunca troca
duas vezes seguidas sem um tempo mínimo entre elas — trocar o preset reabre o codificador, o que
custa um quadro-chave em cada câmera recodificada.

Parado custa zero: sem painel econômico assistindo câmera recodificada, `decide` devolve None na
primeira comparação.
"""

from __future__ import annotations

import sys
import time

from .auto import _CpuMaquina, ram_livre_mb

# Escada, do que gasta menos rede ao que gasta menos CPU. Só estes três: `faster` e `fast` custam
# mais CPU que o `veryfast` sem ganhar bytes que valham, e `medium` está fora de cogitação numa
# máquina que já recodifica três câmeras.
ESCADA = ("veryfast", "superfast", "ultrafast")
PADRAO = "veryfast"
MODOS = ("manual", "hibrido", "automatico")

_TICK_S = 5.0
# Aperto/folga. Os limites de CPU são os mesmos do Regente do vídeo normal (fps.py), para os dois
# não discordarem sobre o que é "máquina apertada".
_CPU_APERTO = 85.0
_CPU_FOLGA = 70.0
_DESCARTE_APERTO = 0.25
_DESCARTE_FOLGA = 0.05
# RAM não entra na escada: trocar o preset não devolve memória (o codificador é o mesmo). Quem
# cuida da RAM é o modelo (auto.py) e o teto de detecção (teto.py). Entra só como trava: com a
# RAM crítica nada de reabrir codificador, que aloca.
_RAM_CRITICA_MB = 300.0
_DESCE_S = 15.0
_SOBE_S = 60.0
# Trocar reabre o codificador de cada câmera recodificada (um quadro-chave em cada): nunca duas
# trocas mais perto que isto.
_ENTRE_TROCAS_S = 30.0


def limpa_modo(v: str | None) -> str:
    m = (v or "").strip().lower()
    return m if m in MODOS else "hibrido"


def limpa_preset(v: str | None) -> str:
    p = (v or "").strip().lower()
    return p if p in ESCADA else PADRAO


class Recursos:
    """Decide o preset do econômico; quem chama aplica nos recodificadores."""

    def __init__(self, modo: str = "hibrido", preset: str = PADRAO) -> None:
        self.modo = limpa_modo(modo)
        self.escolha = limpa_preset(preset)  # o que o dono pôs
        self.preset = self.escolha  # o que vale agora
        self.motivo = "escolha do dono"
        self._cpu = _CpuMaquina()
        self._descarte = 0.0
        self._prox = time.monotonic() + _TICK_S
        self._aperto_desde: float | None = None
        self._folga_desde: float | None = None
        self._trocou_em = -1e9

    # ── entradas ──────────────────────────────────────────────────────────────────────────
    def rede(self, descarte: float | None) -> None:
        """Fração dos quadros que o painel mais bem ligado não recebeu (vem do gateway)."""
        if descarte is not None and 0.0 <= descarte <= 1.0:
            self._descarte = float(descarte)

    def define(self, modo: str | None = None, preset: str | None = None) -> None:
        """Escolha do dono pelo painel. Mudar qualquer uma recomeça do ponto escolhido."""
        if modo is not None:
            self.modo = limpa_modo(modo)
        if preset is not None:
            self.escolha = limpa_preset(preset)
        self.preset = self.escolha
        self.motivo = "escolha do dono"
        self._aperto_desde = self._folga_desde = None
        self._trocou_em = time.monotonic()

    # ── decisão ───────────────────────────────────────────────────────────────────────────
    def decide(self, recodificando: bool) -> str | None:
        """Preset novo, ou None para manter. `recodificando` = há câmera HEVC indo a painel
        econômico agora; sem isso não há o que ajustar e nada roda."""
        if self.modo == "manual" or not recodificando:
            return None
        agora = time.monotonic()
        if agora < self._prox:
            return None
        self._prox = agora + _TICK_S

        cpu = self._cpu.amostra()
        ram = ram_livre_mb()
        i = ESCADA.index(self.preset)
        # Teto do híbrido: nunca mais lento (mais caro em CPU) que o que o dono escolheu.
        piso = ESCADA.index(self.escolha) if self.modo == "hibrido" else 0

        cpu_aperta = cpu > _CPU_APERTO
        rede_aperta = self._descarte > _DESCARTE_APERTO
        cpu_folga = cpu < _CPU_FOLGA
        rede_folga = self._descarte < _DESCARTE_FOLGA

        # mais rápido: alivia CPU, gasta rede. Só quando a rede não é o gargalo.
        quer_rapido = cpu_aperta and not rede_aperta and i + 1 < len(ESCADA)
        # mais lento: economiza bytes, custa CPU. Só quando a CPU não é o gargalo.
        quer_lento = rede_aperta and cpu_folga and i - 1 >= piso
        # nenhum aperto: volta ao ponto de referência (o do dono no híbrido, o topo no automático)
        alvo_calmo = ESCADA.index(self.escolha) if self.modo == "hibrido" else piso
        quer_voltar = cpu_folga and rede_folga and i != alvo_calmo

        if quer_rapido:
            self._folga_desde = None
            return self._espera(agora, _DESCE_S, ESCADA[i + 1], f"CPU {cpu:.0f}%", ram)
        if quer_lento:
            self._folga_desde = None
            return self._espera(agora, _DESCE_S, ESCADA[i - 1], f"rede perdendo {self._descarte:.0%}", ram)
        self._aperto_desde = None
        if quer_voltar:
            passo = 1 if alvo_calmo > i else -1
            return self._espera(agora, _SOBE_S, ESCADA[i + passo], "máquina folgada", ram, folga=True)
        self._folga_desde = None
        return None

    def _espera(self, agora: float, quanto: float, para: str, porque: str, ram: float, folga: bool = False) -> str | None:
        """Só troca depois de `quanto` segundos seguidos querendo a mesma coisa."""
        campo = "_folga_desde" if folga else "_aperto_desde"
        desde = getattr(self, campo) or agora
        setattr(self, campo, desde)
        if agora - desde < quanto or agora - self._trocou_em < _ENTRE_TROCAS_S:
            return None
        if ram < _RAM_CRITICA_MB:
            return None  # reabrir codificador aloca: não com a RAM no fim
        setattr(self, campo, None)
        self._trocou_em = agora
        de, self.preset, self.motivo = self.preset, para, porque
        print(f"[detector] recursos: preset {de} -> {para} ({porque}, RAM livre {ram:.0f} MB)", file=sys.stderr)
        return para

    def estado(self) -> dict[str, str]:
        return {"modo": self.modo, "preset": self.preset, "escolha": self.escolha, "motivo": self.motivo}
