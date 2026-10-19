# Relatório — 15/10/2026 (manhã): zona do canal 4 sem alerta e som do alerta no iPhone

Branch `feat/zonas-som`. Rollback: `backup/2026-10-15-antes-zonas-som`.

## 1. Zona de invasão do canal 4 não alertava

**Causa (registro da produção e estado do gateway):** a zona estava **desligada**. Em 14/10 ela foi
ligada e desligada várias vezes, às vezes **no mesmo segundo** (21:14:58 "ligada" e "desligada"): o
interruptor tinha 20×36 px (o mínimo de toque é 44), colado no botão da zona, e um toque duplo no
iPhone virava duas trocas. A palavra "desligada" ao lado era pequena e cinza, e na aba **Avisos** a
opção "Zonas" aparecia ligada (é outra chave), parecendo que a zona avisava.

**Correções:**
- Interruptor ignora um segundo toque em 0,7 s e tem área de toque de 44×44 px (sem cobrir o botão
  ao lado) — vale para todos os interruptores do painel.
- Zona desligada aparece em vermelho: "desligada: não alerta".
- A aba Avisos mostra "Zona de invasão desligada: não alerta" na câmera, com botão **ligar**.
- Na produção a invasão do canal 4 foi religada (06:44). Continuam desligadas, como estavam: invasão
  e campainha do canal 3, invasão do canal 5 e campainha do canal 6.

## 2. Teste de campainha/invasão no celular só tocava o "plim" da notificação

**Causa:** com o painel aberto, o alerta vai ao painel (sirene) e ao push ao mesmo tempo. No iPhone o
som da notificação e a troca da chave de silencioso **interrompem o áudio da página**, que pode ficar
preso em "interrupted" (`resume()` sozinho não desfaz: WebKit
[217606](https://bugs.webkit.org/show_bug.cgi?id=217606),
[276016](https://bugs.webkit.org/show_bug.cgi?id=276016),
[283419](https://bugs.webkit.org/show_bug.cgi?id=283419)). E o som do botão "testar" só saía quando o
alerta voltava do servidor, fora do toque.

**Correções (`apps/panel/src/lib/som.ts`, `public/sw.js`):**
- O botão "testar" toca o som **no próprio toque** (`tocaTeste`); o alerta de teste que volta não repete.
- Áudio "interrompido": `suspend()` + `resume()` a cada toque e ao voltar o app; se ainda não ligar,
  é **recriado** no toque seguinte. A categoria de mídia ("playback") é reafirmada a cada toque.
- Com o painel **visível**, o push de zona chega **sem som do sistema** (`silent`): quem toca é a
  sirene/campainha do painel, sem uma cortar a outra. Painel fechado: som e vibração do aparelho.

## 3. Teste ponta a ponta (Playwright + Edge, `scripts/e2e/zonas-som.mjs`)

Celular (tela de iPhone, toque) e PC, contra a pilha de teste com as 8 câmeras:

| | Como estava | Como ficou |
|---|---|---|
| Toque duplo no interruptor | **2 trocas** (liga e desliga) | 1 troca |
| Zona desligada visível na aba Avisos | não | sim, com "ligar" |
| Testar campainha: som | 387–755 ms, depois do servidor | 417–471 ms (1º som da sessão), no toque |
| Testar invasão: som | 112–207 ms | **48–102 ms** |
| Teste toca uma vez só | sim | sim |
| Push do teste sai | sim | sim |
| Alerta de verdade (gravações): som e banner sem toque | sim | sim |
| Resultado | 19 de 22 (3 falhas: toque duplo) | **28 de 28** |

Testes de unidade: painel 19 (som, interrompido, recriar, teste no toque; service worker mudo com o
painel visível), gateway 42, detector todos.

O comportamento do iPhone (chave de silencioso, som da notificação) não existe no navegador de teste:
falta conferir no aparelho (§5).

## 4. Medido e sem ganho

- JPEG do ao vivo direto do YUV: 0,94 ms × 0,83 ms do caminho atual (BGR + JPEG) — não muda.

## 5. O que fica com o usuário

1. **No iPhone:** abrir o app, tocar uma vez na tela, trocar a chave de silencioso, tocar em "testar
   campainha" e "testar invasão" — a campainha/sirene deve sair do painel, e a notificação sem "plim".
2. Com o app fechado: o alerta chega com o som padrão do iPhone (a web não deixa outro som).
3. Conferir as zonas que continuam desligadas (canais 3, 5 e 6) na aba Avisos, que agora mostra cada uma.
4. A zona do canal 4 é pequena (só o pé do portão): quem passa pelo caminho só alerta se os pés
   entrarem nela. Se quiser pegar o caminho todo, redesenhar maior.

## 6. Como desfazer

`git switch -c volta backup/2026-10-15-antes-zonas-som` e `powershell -File scripts\reinicia-producao.ps1`.
