"""Gera os ícones do Zelo (escudo verde com o visto) em todos os tamanhos, a partir do desenho
e não de um PNG grande reduzido: em 16 e 32 px a redução do icon-192 borrava o traço.

Desenha num tamanho 8x e reduz com LANCZOS (anti-serrilhado), com a espessura do traço e a folga
proporcionais ao tamanho pedido — em 16 px o traço fica proporcionalmente mais grosso, senão some.

Saídas:
  apps/panel/public/favicon.ico          aba do navegador e app do Edge (16, 32, 48, 64)
  apps/panel/public/icons/favicon-32.png  <link rel="icon"> nítido
  scripts/zelo.ico                        ícone dos atalhos da Área de Trabalho (até 256)

Uso (raiz do projeto):
  apps/detector/.venv/Scripts/python.exe -I scripts/gera-icones.py
"""

from __future__ import annotations

import os
from pathlib import Path

from PIL import Image, ImageDraw

FUNDO = (10, 10, 10, 255)  # #0a0a0a, o theme_color do painel
VERDE = (34, 197, 94, 255)  # #22c55e, o verde do Zelo
SS = 8  # supersampling

RAIZ = Path(__file__).resolve().parent.parent


def _bezier(a, c, b, n=18):
    """Bézier quadrática de `a` a `b` com controle `c`, amostrada em n passos."""
    for i in range(1, n + 1):
        t = i / n
        yield (
            (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t**2 * b[0],
            (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t**2 * b[1],
        )


def _escudo(d: ImageDraw.ImageDraw, lado: int, traco: float, folga: float) -> None:
    """Escudo do Zelo (topo reto com cantos arredondados, ponta embaixo) em coordenadas 0..1.

    O contorno começa e termina no meio da lateral direita: é um trecho reto, onde a emenda do
    traço não aparece (no ápice ou na ponta de baixo ela virava um degrau visível em 48 px).
    """

    def p(x: float, y: float) -> tuple[float, float]:
        return (folga + x * (lado - 2 * folga), folga + y * (lado - 2 * folga))

    r = 0.14  # raio dos cantos de cima
    n: list[tuple[float, float]] = [(1.0, 0.42)]
    n += list(_bezier((1.0, 0.42), (1.0, 0.86), (0.5, 1.0)))  # direita -> ponta de baixo
    n += list(_bezier((0.5, 1.0), (0.0, 0.86), (0.0, 0.42)))  # ponta de baixo -> esquerda
    n += [(0.0, r)]
    n += list(_bezier((0.0, r), (0.0, 0.0), (r, 0.0), 6))  # canto de cima à esquerda
    n += [(1.0 - r, 0.0)]
    n += list(_bezier((1.0 - r, 0.0), (1.0, 0.0), (1.0, r), 6))  # canto de cima à direita
    n += [(1.0, 0.42)]
    d.line([p(x, y) for x, y in n], fill=VERDE, width=max(1, round(traco)), joint="curve")

    # Visto dentro do escudo.
    visto = [p(0.28, 0.46), p(0.44, 0.62), p(0.73, 0.33)]
    d.line(visto, fill=VERDE, width=max(1, round(traco * 1.05)), joint="curve")
    r = traco * 0.52
    for x, y in (visto[0], visto[2]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=VERDE)


def desenha(lado: int) -> Image.Image:
    """Um ícone quadrado de `lado` px. Tamanho pequeno = traço proporcionalmente mais grosso."""
    # Medido a olho nos tamanhos de verdade: em 16 px o traço de 1/12 do lado some na redução.
    traco_rel = 0.115 if lado <= 20 else 0.098 if lado <= 36 else 0.085
    folga_rel = 0.06 if lado <= 20 else 0.09 if lado <= 36 else 0.11
    g = lado * SS
    im = Image.new("RGBA", (g, g), FUNDO)
    d = ImageDraw.Draw(im)
    _escudo(d, g, traco_rel * g, folga_rel * g)
    return im.resize((lado, lado), Image.LANCZOS)


def salva_ico(destino: Path, tamanhos: list[int]) -> None:
    imgs = [desenha(t) for t in tamanhos]
    destino.parent.mkdir(parents=True, exist_ok=True)
    imgs[-1].save(destino, format="ICO", sizes=[(t, t) for t in tamanhos], append_images=imgs[:-1])
    print(f"{destino.relative_to(RAIZ)}: {', '.join(str(t) for t in tamanhos)} px"
          f" ({os.path.getsize(destino)} bytes)")


def main() -> None:
    salva_ico(RAIZ / "apps/panel/public/favicon.ico", [16, 32, 48, 64])
    salva_ico(RAIZ / "scripts/zelo.ico", [16, 32, 48, 64, 128, 256])
    png32 = RAIZ / "apps/panel/public/icons/favicon-32.png"
    desenha(32).save(png32)
    print(f"{png32.relative_to(RAIZ)}: 32 px ({os.path.getsize(png32)} bytes)")


if __name__ == "__main__":
    main()
