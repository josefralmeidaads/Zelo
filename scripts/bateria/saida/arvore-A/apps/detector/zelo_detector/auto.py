"""Modo automático do modelo: escolhe 26n / híbrido / 26s pela folga da máquina.

Sinais (todos baratos — chamadas do Windows de microssegundos, nada de WMI, que
gasta CPU só de consultar):
- latência média da inferência: com a GPU disputada pelas 4 câmeras é ela que
  sobe primeiro; o orçamento de cada câmera é 200 ms (5 det/s);
- CPU da máquina (GetSystemTimes) e RAM livre (GlobalMemoryStatusEx).

Histerese longa: desce rápido (30 s de aperto) e só sobe para o 26s depois de
2 min de folga e 10 min sem ter descido, para não ficar carregando/descarregando modelo.
Vale a ideia do RAMS (arXiv 2606.14716): não piora o modelo logo depois de ver
pessoa, a não ser que a RAM esteja no fim.
"""

from __future__ import annotations

import ctypes
import sys
import threading
import time
from ctypes import wintypes

ORDEM = ("n", "hibrido", "s")
_TICK_S = 15.0
# Aperto: qualquer um sustentado por _DESCE_S faz descer um degrau. 26s -> híbrido
# com aperto comum; híbrido -> 26n só com aperto sério, porque o híbrido é o piso que
# mantém a detecção no IR (o 26n perde carro e pessoa em IR, medido em 08–09/10).
_APERTO = {"s": (120.0, 80.0), "hibrido": (170.0, 92.0)}  # lat ms, CPU %
# RAM: só a crítica troca o modelo, e direto para o 26n (13/10, noite). O híbrido não poupa RAM
# em relação ao 26s: de dia ele carrega o 26n e mantém o 26s por até 10 min (_LIBERA_S); de noite
# fica com os dois. A descida 26s -> híbrido por RAM (era abaixo de 450 MB) gastava ~120 MB a mais
# justo quando faltava memória e trocava o modelo que vê mais gente pelo que vê menos. O 26n
# sozinho é o único modo que devolve memória (o 26s sai na hora: ~59 MB).
_RAM_CRITICA_MB = 300.0
# Partida no 26s: carregar o modelo custa ~125 MB por um instante; com 450 livres fica acima da crítica.
RAM_PARTIDA_MB = 450.0
_DESCE_S = 30.0
# Folga: todos juntos por _SOBE_S fazem subir um degrau.
_LAT_FOLGA_MS = 60.0
_CPU_FOLGA = 60.0
# RAM livre para subir. Era 1200: nesta máquina (8 GB, ~1 GB livre com o painel aberto) o
# Auto nunca saía do híbrido e de dia ficava no 26n, que vê a telha do canal 4 como pessoa
# (0,75) e perde gente meio escondida. Subir para o 26s custa +59 MB (medido em 10/10) e a
# descida é abaixo de 600: 850 deixa 250 MB de histerese.
# 13/10: com 7 câmeras a máquina vive com 700–750 MB livres e o Auto ficava no 26n de dia; nas
# gravações da Recanto das Flores o 26s viu pessoa em 243 quadros contra 150 do 26n (+62%,
# conferido a olho: pessoas de verdade). Os 59 MB do 26s cabem: sobe com 700 e desce abaixo
# de 450 (os mesmos 250 MB de histerese).
# 13/10, noite: a máquina vive com 440–500 MB livres (app do Claude aberto) e a descida por RAM
# agora é só abaixo de 300 (crítica, direto ao 26n): sobe com 550, a mesma histerese de 250 MB.
_RAM_FOLGA_MB = 550.0
_SOBE_S = 120.0
_ESPERA_APOS_DESCER_S = 600.0
_PESSOA_TRAVA_S = 30.0
# Sem medida do 26s ainda (dia inteiro no híbrido): estimativa medida em 09/10 (17,6/11,1 ms).
_FATOR_26S = 1.6


class _Mem(ctypes.Structure):
    _fields_ = [
        ("dwLength", wintypes.DWORD),
        ("dwMemoryLoad", wintypes.DWORD),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def ram_livre_mb() -> float:
    if sys.platform != "win32":
        return float("inf")
    m = _Mem()
    m.dwLength = ctypes.sizeof(_Mem)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullAvailPhys / 1e6


class _CpuMaquina:
    """% de CPU da máquina inteira desde a amostra anterior."""

    def __init__(self) -> None:
        self._ant = self._tempos()

    @staticmethod
    def _tempos() -> tuple[int, int] | None:
        if sys.platform != "win32":
            return None
        ocioso, kernel, usuario = (wintypes.FILETIME() for _ in range(3))
        ctypes.windll.kernel32.GetSystemTimes(
            ctypes.byref(ocioso), ctypes.byref(kernel), ctypes.byref(usuario)
        )

        def v(f: wintypes.FILETIME) -> int:
            return (f.dwHighDateTime << 32) | f.dwLowDateTime

        # kernel já inclui o ocioso
        return v(ocioso), v(kernel) + v(usuario)

    def amostra(self) -> float:
        atual = self._tempos()
        if atual is None or self._ant is None:
            return 0.0
        d_ocioso, d_total = atual[0] - self._ant[0], atual[1] - self._ant[1]
        self._ant = atual
        return 100.0 * (1 - d_ocioso / d_total) if d_total > 0 else 0.0


class Auto:
    """Decide o modo efetivo; quem chama aplica (SobDemanda)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cpu = _CpuMaquina()
        self._prox = time.monotonic() + _TICK_S
        self._soma: dict[str, float] = {}
        self._qtd: dict[str, int] = {}
        self._media: dict[str, float] = {}  # latência média por modelo (média móvel)
        self._aperto_desde: float | None = None
        self._folga_desde: float | None = None
        self._desceu_em = -1e9
        self._pessoa_em = -1e9

    def registra(self, modelo: str, ms: float, viu_pessoa: bool) -> None:
        with self._lock:
            self._soma[modelo] = self._soma.get(modelo, 0.0) + ms
            self._qtd[modelo] = self._qtd.get(modelo, 0) + 1
            if viu_pessoa:
                self._pessoa_em = time.monotonic()

    def decide(self, atual: str, dia: str, noite: str) -> str | None:
        """Novo modo efetivo, ou None para manter. Barato fora do tick (1 comparação)."""
        agora = time.monotonic()
        if agora < self._prox:
            return None
        with self._lock:
            self._prox = agora + _TICK_S
            for m, q in self._qtd.items():
                if q:
                    nova = self._soma[m] / q
                    ant = self._media.get(m)
                    self._media[m] = nova if ant is None else 0.5 * ant + 0.5 * nova
            soma, qtd = sum(self._soma.values()), sum(self._qtd.values())
            self._soma.clear()
            self._qtd.clear()
            pessoa_recente = agora - self._pessoa_em < _PESSOA_TRAVA_S
        lat = soma / qtd if qtd else 0.0
        cpu = self._cpu.amostra()
        ram = ram_livre_mb()
        i = ORDEM.index(atual)

        lim = _APERTO.get(atual)
        critica = lim is not None and ram < _RAM_CRITICA_MB
        aperto = critica or (lim is not None and (lat > lim[0] or cpu > lim[1]))
        if aperto and (not pessoa_recente or critica):
            self._folga_desde = None
            self._aperto_desde = self._aperto_desde or agora
            if agora - self._aperto_desde >= _DESCE_S:
                self._aperto_desde = None
                self._desceu_em = agora
                return self._troca(atual, "n" if critica else ORDEM[i - 1], lat, cpu, ram)
            return None
        self._aperto_desde = None

        if atual == "n":
            # Volta ao piso (híbrido) assim que o aperto sério passa e fica 2 min fora.
            lim = _APERTO["hibrido"]
            folga = lat < lim[0] * 0.7 and cpu < lim[1] - 15 and ram > _RAM_CRITICA_MB * 2
        else:
            # Latência estimada no 26s: a medida se já rodou; senão 26n × fator.
            lat_n = self._media.get(dia, lat)
            lat_s = self._media.get(noite, lat_n * _FATOR_26S)
            folga = (
                i + 1 < len(ORDEM)
                and lat_s < _LAT_FOLGA_MS
                and cpu < _CPU_FOLGA
                and ram > _RAM_FOLGA_MB
                and agora - self._desceu_em >= _ESPERA_APOS_DESCER_S
            )
        folga = folga and qtd > 0
        if not folga:
            self._folga_desde = None
            return None
        self._folga_desde = self._folga_desde or agora
        if agora - self._folga_desde >= _SOBE_S:
            self._folga_desde = None
            return self._troca(atual, ORDEM[i + 1], lat, cpu, ram)
        return None

    @staticmethod
    def _troca(de: str, para: str, lat: float, cpu: float, ram: float) -> str:
        print(
            f"[detector] auto: {de} -> {para} (inferência {lat:.0f} ms, CPU {cpu:.0f}%, "
            f"RAM livre {ram:.0f} MB)",
            file=sys.stderr,
        )
        return para
