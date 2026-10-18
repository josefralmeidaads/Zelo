# Spec: caixa (overlay) no ao vivo

Vigente desde 16/10/2026 (`docs/relatorio-2026-10-16-otimizacao.md`). Detalhes e medidor: skill `zelo-caixa`.

## Tem de acontecer
- A caixa de quem anda acompanha o objeto até o quadro exibido: o detector manda velocidade (`vx`, `vy`, fração
  do quadro por segundo) e o instante do quadro inferido (`bts`); o painel desloca a caixa por v × (ts − bts),
  no máximo 0,4 s.
- Objeto parado não ganha velocidade (a caixa fica onde a inferência a pôs).
- Nos canais de `ZELO_DETECT_RAPIDO` (em uso: 1 e 2), com veículo andando, a detecção sobe a 10/s por 1 s depois
  do último veículo em movimento; com inferência média > 60 ms, não sobe.
- O texto da caixa (classe e confiança) é desenhado no navegador, nítido em qualquer tamanho.

## Não pode acontecer
- Velocidade de casamento errado (> 2 quadros/s) mover a caixa.
- A velocidade entrar nas regras de aviso ou de zona (ela só move o desenho).

## Números de referência (gravações de 16/10, canais 1 e 2, 40 ms de atraso)
Caixa que perde o veículo (IoU < 0,5 com veículo andando): 45% / 35% antes → 13% / 15% com a caixa que anda →
7,8% / 7,1% com o ritmo rápido. Medir de novo com `scripts/bateria/avalia_caixa_canal.py` antes de mudar.

## Desligar
`ZELO_CAIXA_ANDA=0` (caixa parada como antes); tirar `ZELO_DETECT_RAPIDO` do `.env` (5/s fixo).
