# Relatório — 15/10/2026: aviso de local sem câmera

Branch `feat/aviso-local`. Rollback: `backup/2026-10-15-antes-aviso-local`.

**Por quê:** em 15/10, das 07:09 às 09:30, o escritório (PC `desktop-mgictv7`) e a chácara (TV box
`btv-b13`) saíram do Tailscale e todas as câmeras pararam. Só deu para saber abrindo o app.

## O que mudou

Aviso no celular quando um **local inteiro** fica sem câmera por mais de 5 min, e outro quando ele
volta (`apps/gateway/src/locais.ts`, texto e envio em `avisos.ts:local`).

| | Como ficou |
|---|---|
| Locais | `ZELO_LOCAIS="Escritório=1,2,3,4,6,7;Chácara=5,8"` no `.env` (sem a linha: nada muda) |
| Quando é "fora" | o local tem conexão aberta e **nenhuma** está transmitindo (todas em conectando/erro) |
| Queda | aviso depois de `ZELO_LOCAL_FORA_S` (padrão 300 s): *"Escritório sem câmeras · Nenhuma das 6 câmeras responde desde 07:09"* |
| Volta | aviso depois de `ZELO_LOCAL_VOLTA_S` (padrão 60 s) de pé, trocando a mesma notificação (com som): *"Escritório voltou · Câmeras de volta às 09:30 · ficou fora 2 h 21 min (desde 07:09)"* |
| Quedas curtas (Tailscale 5–8 s) | não avisam |
| Volta que pisca (volta e cai antes de 60 s) | não avisa "voltou" nem um segundo "caiu" |
| Uma câmera só fora (ex.: Garagem) | não é o local fora: não avisa |
| Desligar | aba **Avisos** → "Avisar quando Escritório ou Chácara ficar sem câmeras…" (`PerfilAvisos.locais`, padrão ligado) |
| Alarme | vale armado ou desarmado (sem câmera, nenhum outro aviso daquele local sai) |
| `/saude` | novo campo `locais`: estado de cada local (ok/caindo/fora/voltando) e há quanto tempo está fora |

**Limite:** o gateway só sabe de câmera com conexão aberta (detectando ou assistida). Hoje detectam
1, 2, 3, 4, 5 e 6: o escritório é visto por 5 câmeras e a chácara pela 5. Se a câmera 5 deixar de
detectar (teto pausou, detecção desligada no painel) e ninguém assistir à chácara, ela fica
"desconhecida" e não avisa. Uma queda em contagem é zerada nesse caso; um local já "fora" continua
fora até alguma câmera dele transmitir.

## Custo (Regra nº 1)

| | Antes | Depois |
|---|---|---|
| Leituras / conexões novas | — | **nenhuma**: usa as mensagens de fase que o detector já manda |
| Timer parado | — | **nenhum**; um `setTimeout` só enquanto um local está caindo ou voltando |
| CPU por mensagem de fase | — | **1,3 µs** (200 mil mensagens medidas; elas chegam às dezenas por hora) |
| Painel | — | um interruptor a mais na aba Avisos (só aparece com `ZELO_LOCAIS`) |

## Testes

**Unitários** (`apps/gateway/test/locais.test.ts`, relógio de mentira; entram no `pnpm --filter
@zelo/gateway test`: 50 de 50 passam). Inclui o dia 15/10 refeito: fora das 07:09 às 09:30 com a sonda
alternando conectando/erro o tempo todo → **um** aviso por local às 07:14 e **um** de volta, com
"ficou fora 2 h 21 min".

**Ponta a ponta na pilha de teste** (porta 4801, push falso; `scripts/bateria/locais9.mjs`). Prazos
curtos (fora 20 s, volta 5 s). As câmeras 5–9 vêm da câmera RTSP de mentira = o local "Mentira";
1–4 leem gravação = "Arquivos".

| Passo | Esperado | Visto |
|---|---|---|
| Câmeras 5–9 derrubadas por 8 s | nenhum aviso | "caindo" na `/saude`, voltou a "ok", **0 avisos** |
| Derrubadas por 30 s | 1 aviso aos 20 s; 1 de volta ~5 s depois de religar | "Mentira sem câmeras" aos 20 s; "Mentira voltou · ficou fora 33 s" 6 s depois |
| Derrubadas 30 s, voltam 3 s e caem de novo 15 s | 1 aviso de queda; a piscada não avisa; 1 volta no fim | queda aos 20 s; **nada** na piscada (seguiu "fora"); "voltou · ficou fora 50 s" no fim |
| Local "Arquivos" o tempo todo | nada | "ok/online" em todas as leituras, 0 avisos |

A produção (4800) não foi tocada e nenhum push real foi enviado.

## O que falta o usuário fazer / conferir

1. Pôr no `.env` da raiz: `ZELO_LOCAIS=Escritório=1,2,3,4,6,7;Chácara=5,8` e reiniciar com
   `powershell -File scripts\reinicia-producao.ps1`. No registro deve aparecer
   `[local] vigiando Escritório (1,2,3,4,6,7), Chácara (5,8)`.
2. Abrir a aba **Avisos** no celular e ver o interruptor novo (ligado).
3. Na próxima queda real (ou desligando a TV box da chácara por mais de 5 min, se quiser testar):
   conferir que chega "Chácara sem câmeras" e, depois de religar, "Chácara voltou".
4. Se o notebook do Zelo perder a internet, os dois locais "caem" juntos e o aviso de queda não tem
   como sair; o de volta sai quando a internet volta.
