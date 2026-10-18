"""Ao vivo econômico de câmera que não manda H.264 (as HEVC: Garagem, Recanto das Flores).

O econômico repassa o H.264 da câmera como veio (~200–250 kbps por câmera do DVR). Câmera em
HEVC não tinha o que repassar e ia aos painéis econômicos em JPEG a 10 quadros/s: medido em
13/10, Garagem 2.560 kbps e Recanto 1.340 kbps — 74% dos 5,2 Mbps do econômico com 7 câmeras, que
por isso não cabia num 4G de 3–4 Mbps (2,9 quadros/s, 1,5 s de atraso).

Aqui o quadro já decodificado é reduzido ao tamanho do ao vivo e codificado em H.264 (libx264,
que vem dentro do PyAV), e sai pelo mesmo caminho do H.264 do DVR (`Canal.on_pacote`): o painel
não muda. Medido nas gravações das duas câmeras (352 de largura, 12 quadros/s, `veryfast`):

    Garagem  JPEG 2.531 kbps -> H.264 ~340 kbps   Recanto  JPEG 1.239 kbps -> H.264 ~170 kbps

com 0,7 ms para reduzir e ~3,3 ms para codificar por quadro (o JPEG custava 2,3 ms mais a
conversão para BGR), mais fidelidade (PSNR 40 × 27 dB contra a mesma imagem reduzida) e todos os
quadros da câmera (12/s) em vez de 10. Só roda com painel econômico assistindo aquela câmera:
parado custa zero.

Quadro-chave a cada `chave_s` (ZELO_ECON_CHAVE_S), forçado pelo relógio (a taxa de quadros da
câmera varia), e na hora quando o gateway avisa que um painel entrou ou que teve de descartar um
pacote desta câmera (`pede_chave`): a imagem abre e se recupera já, sem esperar o próximo.
Medido em 14/10 com as 8 câmeras: com 2 s, o quadro-chave (~60 KB na Garagem) era 74% dos bytes.
"""

from __future__ import annotations

from fractions import Fraction

import av
from av.video.frame import PictureType
from av.video.reformatter import VideoReformatter

CHAVE_S = 2.0
# Um painel que entra pede quadro-chave; vários entrando juntos não viram um por pedido.
CHAVE_MIN_S = 0.5
_X264 = "repeat-headers=1:keyint=600:min-keyint=1:scenecut=0:forced-idr=1"


class Recodificador:
    def __init__(self, largura: int, crf: int, chave_s: float = CHAVE_S, preset: str = "veryfast") -> None:
        self._largura_max = largura
        self._crf = crf
        self._preset = preset
        self._chave_s = chave_s
        self._ctx: av.CodecContext | None = None
        # Um reformatador guardado: `frame.reformat()` monta o conversor a cada chamada
        # (7–11 ms medidos); assim são 0,7 ms.
        self._reduz = VideoReformatter()
        self._origem = (0, 0)
        self.largura = 0
        self.altura = 0
        self._chave_em = -1e9
        self._pedida = False

    def pede_chave(self) -> None:
        self._pedida = True

    def define_preset(self, preset: str) -> bool:
        """Troca o preset do x264 (modo de recursos). Devolve True se mudou; o codificador é
        fechado e o próximo quadro reabre com o preset novo — custa um quadro-chave."""
        if preset == self._preset:
            return False
        self._preset = preset
        self.fecha()
        return True

    def _abre(self, larg: int, alt: int) -> None:
        self.fecha()
        self._origem = (larg, alt)
        self.largura = min(self._largura_max or larg, larg) // 2 * 2
        self.altura = max(2, round(alt * self.largura / larg / 2) * 2)
        ctx = av.CodecContext.create("libx264", "w")
        ctx.width, ctx.height, ctx.pix_fmt = self.largura, self.altura, "yuv420p"
        ctx.time_base = Fraction(1, 1000)
        ctx.framerate = Fraction(15)
        ctx.max_b_frames = 0
        # 1 thread: com várias o x264 fatia o quadro ou atrasa a saída; aqui o quadro é pequeno.
        ctx.thread_count = 1
        ctx.options = {
            "preset": self._preset,
            "tune": "zerolatency",
            "crf": str(self._crf),
            "x264-params": _X264,
        }
        self._ctx = ctx
        self._chave_em = -1e9

    def codifica(self, frame: av.VideoFrame, agora: float) -> list[tuple[bytes, bool]]:
        """Pacotes H.264 (com códigos de início; SPS/PPS junto de cada quadro-chave)."""
        if self._ctx is None or (frame.width, frame.height) != self._origem:
            self._abre(frame.width, frame.height)
        assert self._ctx is not None
        f = self._reduz.reformat(
            frame,
            width=self.largura,
            height=self.altura,
            format="yuv420p",
            interpolation="BILINEAR",
        )
        f.pts = int(agora * 1000)
        chave = agora - self._chave_em >= self._chave_s or (
            self._pedida and agora - self._chave_em >= CHAVE_MIN_S
        )
        if chave:
            self._chave_em = agora
            self._pedida = False
        f.pict_type = PictureType.I if chave else PictureType.NONE
        return [(bytes(p), bool(p.is_keyframe)) for p in self._ctx.encode(f)]

    def fecha(self) -> None:
        self._ctx = None
        self._origem = (0, 0)
