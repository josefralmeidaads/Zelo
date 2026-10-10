# Spec: agenda do alarme (armar/desarmar por horário)

Estado: **implementado e aprovado** (branch `feat/cameras-alarme-push`): testado com central
simulada e **pelo usuário com a central real (10/10/2026): funcionou**.

## O que faz
Arma ou desarma a central (ANM 24 Net G2, pelo Cloud Intelbras) sozinho em dias da semana
e horário fixos, **no fuso de Brasília (America/Sao_Paulo)**, mesmo com o painel fechado.

## Painel
No controle de alarme, link **agenda** (mostra o próximo: "· arma seg 18:00"). Abre uma
lista simples: por linha, botão ARMAR/DESARMAR (alterna), hora (`<input type=time>`), dias
D S T Q Q S S, "ativo", remover. "+ armar" (18:00 seg–sex) e "+ desarmar" (08:00 seg–sex)
como atalhos; **Salvar** envia a lista inteira; "descartar" volta à salva. Mostra o último
disparo e o resultado ("ok" ou o motivo).

## Gateway (`apps/gateway/src/agenda.ts`)
- Persistida em `.zelo-estado.json` (`agenda`), validada (máx. 20 itens, hora HH:MM, dias 0–6).
- **Custo zero parado**: um único `setTimeout` até o próximo item (≤ 7 dias), `unref`.
- Dispara pela mesma rotina do botão (`alarme.executar`: desarma antes de armar, anula setor
  aberto e desfaz se não armar). "ok" = a central confirmou o estado pedido.
- Se o timer chega mais de 10 min atrasado (máquina dormindo/desligada), **não executa** e
  registra "perdida": armar/desarmar horas depois pode pegar gente dentro.
- `ZELO_ALARME_SIMULAR=1` troca a central por uma de mentira (testes).

## Testes
`pnpm --filter @zelo/gateway test` (node:test): fuso de Brasília, virada de semana, item
inativo, validação, disparo na hora + reagendamento, disparo atrasado não executa.
Ao vivo (central simulada): item às 14:20 disparou às 14:20:00.007, "armar ok".

## Custo
Parado: 1 timer. Por disparo: a mesma conversa com o Cloud do botão (~300 ms). Nenhum
impacto na rede das câmeras (o Cloud é acessado pela internet deste PC).

## Pendente
- ~~Teste com a central real~~: feito pelo usuário em 10/10, ok.
- Aviso no celular quando a agenda falhar (depende do push, `push-notificacoes.md`).
