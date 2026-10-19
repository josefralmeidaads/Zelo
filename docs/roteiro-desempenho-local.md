# Roteiro de otimização depois do licenciamento (Claude Code no PC do Zelo)

A rodada de 15/10 à noite (licença) foi feita **num contêiner na nuvem**, sem o DVR, as câmeras, o
Tailscale, a GPU, os modelos nem o celular. O que precisa da máquina de verdade ficou para ser feito
**no PC do Zelo, com o Claude Code aberto na pasta do repositório** (branch `etapa_final`).

Antes de começar: `git pull origin etapa_final`, `pnpm install`, `pnpm build` e conferir que a produção
está de pé (`/saude`). Nunca medir na produção o que a pilha de teste (porta 4801) consegue medir.

## Ordem

1. **Antes:** ligar (ou não) a licença na produção (`tools/licenca-admin/README.md`). As medidas abaixo
   valem com ela como ficar em uso, para a comparação refletir a produção.
2. Linha de base real com as 8 câmeras (item 1 da lista abaixo), gravada num relatório.
3. Fase 11 na máquina real (item 4), confirmando o que foi medido na nuvem.
4. Só então as otimizações (fases 2–9), uma de cada vez, com A/B.

## Texto para colar no Claude Code do PC

> Leia CLAUDE.md, docs/relatorio-2026-10-15-licenca.md e docs/roteiro-desempenho-local.md. Use as skills
> zelo-desempenho (método) e zelo-bateria (ferramenta). Branch etapa_final. Tarefa: fases 2–9 do pedido de
> 15/10 (desempenho por câmera, vídeo, celular, painel congelado, falsos positivos, push+foto+som,
> estabilidade, CPU/GPU/RAM). Para cada uma: linha de base, causa com evidência, menor mudança, A/B
> intercalado, manter só com ganho líquido, teste de regressão. Valor não medido = NÃO MEDIDO.
> Comece pela Fase 11 na máquina real: licença ligada × desligada (item 4 abaixo); a licença já foi
> implementada e medida no gateway (docs/relatorio-2026-10-15-licenca.md). Não mexer no DVR nem na
> rede Intelbras; não gravar a câmera da Chácara enquanto o cliente usa. Não mexer na regra da licença
> (etapas, o que nunca é suspenso) sem pedir.

## Ordem sugerida (e a ferramenta que já existe)

1. **Linha de base real** (Fase A): `scripts/linha-base.ps1`; `node scripts/bateria/fluidez.mjs` (8
   câmeras, normal e econômico, travadas na tela); `ZELO_PERFIL=10` (CPU por etapa do detector);
   `scripts/bateria/recursos.ps1` (CPU/RAM/GPU por processo); `node scripts/quedas.mjs` (quedas).
   Gravar em `medicoes/` e o resumo num relatório versionado.
2. **Canais 1 e 2 e o piso de 10–11 q/s**: `fluidez.mjs` câmera a câmera; o "teto 5" é o **número de
   câmeras detectando ao mesmo tempo** (`teto.py`, `TetoModo`), não inferências/s nem objetos.
3. **Celular**: `scripts/rede4g.mjs` + `scripts/medir4g.mjs --ack --auto` contra a pilha 4801
   (perfis 4G/5G); conferir no iPhone de verdade (pendente desde 13/10).
4. **Licença na máquina real (Fase 11)**: `node scripts/bateria/ab-licenca.mjs --rodadas 6` mede o
   gateway sozinho; na pilha completa, `scripts/bateria/ab-env.ps1` com `ZELO_LICENCA=0` × `1` (licença
   ativa de teste emitida pela ferramenta numa pasta temporária, `ZELO_LICENCA_CHAVE` da chave de teste).
   Esperado (medido na nuvem): diferença dentro do ruído; uma consulta custa 1–3 ms de CPU. Conferir
   também que nada muda no detector (a licença não roda nele) e na abertura do painel (+0,4 KB).
5. **Falsos positivos**: `scripts/bateria/avalia_deteccao.py`, `avalia_miudo.py`, fotos de
   `.zelo-eventos/` conferidas a olho; precision/recall exigem rótulos — separar gravações em
   treino/validação/teste antes de ajustar limiar.
6. **Push + foto + som**: `scripts/e2e/zonas-som.mjs`, `zonas-todas.mjs`, `ab-push.sh`, `lat.py`
   (atraso dentro do Zelo separado do atraso da Apple/Google).
7. **Estabilidade**: `scripts/bateria/ab-quedas.sh`, `quedas9.mjs`; registro em `logs/servico.log`.

## Ligar a licença na produção (quando quiser)

Ver `tools/licenca-admin/README.md`. Resumo: `zl chaves criar` → backup → repositório do GitHub Pages →
`zl config …` → `zl chaves gravar-no-gateway` → commit + `scripts\reinicia-producao.ps1` → `zl cliente
novo`, `zl instalacao nova` → linhas no `.env` → `zl emitir`, `zl publicar --git`. Depois de reiniciar,
conferir em `/saude` o campo `licenca` e, no painel, Ajustes → Licença.
