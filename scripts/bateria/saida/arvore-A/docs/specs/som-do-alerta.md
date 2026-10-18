# Spec: som do alerta de zona no painel (PC, iPhone, Android)

Vigente desde 16/10/2026 (`docs/relatorio-2026-10-16-otimizacao.md`). Como funciona por dentro: skill
`zelo-som-celular`.

## Tem de acontecer
| situação | comportamento |
|---|---|
| painel aberto e à frente, alerta de zona | toca o som da zona (invasão = sirene 3 s, campainha = 2,7 s) e mostra o alerta |
| painel em 2º plano, toque no push de zona | o painel vem à frente **sem recarregar** e toca sozinho |
| painel fechado, toque no push de zona | abre com o alerta (evento de até 2 min); o som sai no 1º toque na tela (regra do Safari/Chrome) |
| "testar campainha/invasão" | toca no próprio toque, uma vez, e manda o push de teste |
| o mesmo som já tocando | junta-se a ele (não recomeça nem dobra) |
| o outro som tocando | espera ele acabar e toca em seguida (volume cheio nos dois) |
| WebAudio "running e mudo" (iPhone) | toca pelo elemento `<audio>` liberado no 1º toque da sessão |
| painel visível e o som confirmado | o push de zona sai mudo (o som do painel basta); senão, com o som do aparelho |

## Não pode acontecer
- Som dobrado do mesmo alerta; um som abaixando o outro; recarregar o painel ao tocar no push.
- Botão "tocar som" (tirado a pedido do usuário).

## Como verificar
`pnpm --filter panel test` (som, service worker); `scripts/e2e/zonas-som.mjs` e `zonas-todas.mjs` na pilha 4801;
no aparelho do usuário, um push por vez (skill `zelo-som-celular`). Diagnóstico: linhas `[som]` no
`logs/servico.log`.

## Limite conhecido
Com o app **fechado** não há som antes do 1º toque: só um app nativo com som próprio na notificação resolveria
(decisão do dono).
