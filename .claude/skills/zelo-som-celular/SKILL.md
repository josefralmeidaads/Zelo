---
name: zelo-som-celular
description: Som do alerta de zona (sirene/campainha) e push no iPhone e no Android — como funciona, por que fica mudo e como testar com o usuário. Use quando o relato for "não tocou", "tocou 2 vezes", "um som abaixa o outro", "só toca depois de fechar e abrir", ou ao mexer em apps/panel/src/lib/som.ts, AlertaBanner.tsx, public/sw.js ou no push.
---

# Som do alerta no celular

Código: `apps/panel/src/lib/som.ts` (sons, destravar, reserva, fila), `components/AlertaBanner.tsx` (alerta na
tela; sem botão "tocar som"), `public/sw.js` (push e toque no push), `App.tsx` (listeners `touchend`/`click`/
`keydown`; evento de zona de até 2 min vira o alerta ao abrir pelo push). Testes: `apps/panel/test/som.test.ts`,
`sw.test.ts`. Ponta a ponta: `scripts/e2e/zonas-som.mjs`, `zonas-todas.mjs` (pilha 4801).

## Regras do navegador (não se contornam na web)
- **Ativação do usuário** só em `touchend`/`click`/`keydown` (o `pointerdown` do toque não dá). Clique
  programático (`.click()`) não conta.
- **Página recém-aberta não toca antes de um toque** (app FECHADO → o 1º som sai no 1º toque). Só app nativo
  tocaria sozinho.
- iPhone: WebKit 283419 — depois de outro áudio (o som da notificação) o WebAudio fica `running` e **mudo**;
  276016 — recriar o contexto ao voltar à frente; 276687 — `currentTime` para. Por isso o painel confere se o
  relógio do áudio andou 400 ms depois de tocar.
- Um `<audio>` que já tocou dentro de um toque pode tocar depois sem toque: é a **reserva** (WAV gerado no
  painel, um elemento por som).

## Comportamento vigente (16/10)
- Contexto suspeito (relógio parado, saiu da frente, push com som) → toca pela reserva; o próximo toque recria.
- Mesmo som já tocando → junta (não toca por cima). O outro som → espera acabar (+150 ms): "um depois do outro".
- Toque no push não recarrega o painel (`sw.js` manda `abrir` à janela aberta).
- Push de zona sai mudo só se o painel confirmar que tocou.

## Diagnóstico
O painel manda `diagSom` ao gateway: linhas `[som] <aparelho>: …` no `logs/servico.log` (até 30/min por
conexão). Procure: "RELÓGIO PARADO", "tocou pelo elemento de áudio", "espera o outro som acabar",
"elemento de áudio recusou".

## Teste com o usuário (obrigatório para mudança de som)
1. Pausar as zonas reais (anotar quais estavam ligadas) — senão chegam alertas de verdade no meio.
2. **Um push por vez** (script de disparo de teste de zona na pilha ou o botão "testar"); esperar o usuário
   dizer se saiu som; só então o próximo. Casos: app aberto, em 2º plano, fechado; campainha, invasão, as duas.
3. Religar as zonas exatamente como estavam e conferir no `/saude`/painel.
