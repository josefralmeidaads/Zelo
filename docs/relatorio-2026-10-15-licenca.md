# Relatório — licença mensal (15/10/2026, noite)

Branch `etapa_final`. Partida e rollback: commit `0cc8bb1` (a tag `backup/2026-10-15-antes-licenca` que
já existia no GitHub é de outra sessão e aponta para `300c48e`; não foi mexida; o envio de tag novo foi
recusado neste ambiente). Política: `docs/licenciamento.md`. Ferramenta do dono:
`tools/licenca-admin/README.md`. Linha de base: `docs/baseline-2026-10-15-licenca.md`. Próximo passo
(otimização, no PC do Zelo): `docs/roteiro-desempenho-local.md`.

## Onde foi feito e o que isso limita

Num **contêiner Linux na nuvem** (4 núcleos, sem GPU), não no PC do Zelo. Não havia DVR, câmeras,
Tailscale, modelos, gravações, celular, central de alarme nem Windows. Tudo o que depende disso está
como **NÃO MEDIDO** abaixo e virou roteiro para o Claude Code no PC (decisão do usuário: "a parte de
desempenho deixe para eu fazer no Claude Code"). A licença roda só no gateway (Node), e o gateway foi
medido aqui sozinho, com um detector falso que fala o mesmo protocolo (`scripts/bateria/detector-falso.mjs`,
`ZELO_DETECTOR_CMD`).

## O que foi entregue

| Parte | Onde |
|---|---|
| Licença assinada Ed25519 (`node:crypto`), conferida 100% local, formato versionado | `apps/gateway/src/licenca.ts` |
| Estados ativa · próxima (7 d) · tolerância · suspensa · renovada · sem licença · validação indisponível | idem; `LicencaMsg` no protocolo |
| **Suspensão por etapas** (pedido do usuário): dia 8 ao vivo no celular; dia 16 avisos de pessoa/veículo + fotos/histórico no celular; dia 31 ajustes | `ETAPAS_PADRAO`, assinadas em cada licença |
| Nunca suspenso (garantido no código): vídeo no PC, detecção, zonas com push e foto, alarme, local sem câmera, painel de regularização, dados | `SUSPENSIVEIS` fechado; exceções: câmera com alerta de zona volta ao celular por 10 min; foto de zona sempre abre; ligar zona e alarme passam pelos ajustes bloqueados |
| Consulta: 30 s após subir, 24 h, 60 s com renovação pendente, ETag, recuo exponencial com sorteio, "verificar agora" (1/10 s); troca atômica e gravação assíncrona; anti-repetição de licença velha; relógio que volta não ressuscita licença | `Licenca` |
| Aviso comercial: no máx. 1/dia, 9h–20h, só na tolerância/suspensão, aos aparelhos já inscritos | `#avisoDoDia` |
| Auditoria sem segredos (endereço mascarado) | `.zelo-licenca/auditoria.log` |
| Painel: faixa (fora do "ativa"), seção Licença em Ajustes (suspenso agora, próxima etapa, "Já paguei: verificar agora"), aviso no ao vivo do celular e nas abas de ajustes | `LicencaPainel.tsx` (sob demanda), `App.tsx` |
| Ferramenta do dono: chave com senha (PKCS#8 AES-256) + DPAPI no Windows, fora do repositório; cliente pseudônimo; instalação com id opaco de 144 bits; pagamento; emitir; renovar (exige pagamento); revogar; etapas por cliente; publicar (GitHub Pages, `--git`); vencimentos; histórico; conferir | `tools/licenca-admin/zelo-licenca.ts` (+ `.cmd`) |
| Medidores reaproveitáveis | `gateway-carga.mjs`, `ab-licenca.mjs`, `licenca-ponta.mjs`, `e2e/licenca-painel.mjs`, `test/licenca-custo.ts` |

## Testes

| Teste | Resultado |
|---|---|
| Unitários da licença (`test/licenca.test.ts`): válida, vencida, assinatura de outra chave, adulterada (dados e assinatura), corrompida/vazia/grande, outra instalação, outro computador (duplicação), campos fora do limite, estados por data, sem internet (+3 d), lista fechada, revogada, sem licença, reinício offline, hospedagem fora (404/500/HTML/assinada por outra chave), cache adulterado, renovação em operação, licença velha servida depois, relógio para trás, relógio adiantado corrigido, aviso diário, consultas simultâneas, HTTP real com ETag e servidor desligado, custo, etapas (4) | **29/29** |
| Gateway inteiro (`pnpm --filter @zelo/gateway test`) | **80/80** (eram 50; +29 licença, +1 avisos suspensos) |
| Painel (`pnpm --filter panel test`) | 26/26 (sem mudança) |
| Detector (15 arquivos) | 15/15 (código não mudou) |
| Ponta a ponta (`scripts/bateria/licenca-ponta.mjs`: ferramenta do dono → "Pages" de mentira → gateway buildado → painel local e "de fora") | **22/22**, rodado 3× depois da última mudança |
| Painel buildado no Chromium (`scripts/e2e/licenca-painel.mjs`: PC e "celular" por outro nome de host) | **7/7** |

O que o ponta a ponta confere: suspensa → PC vê as 8 câmeras e o celular não; mensagem com contato;
`/saude`; 20 dias de atraso = ao vivo + avisos + fotos (foto de pessoa 403 no celular e 200 no PC, foto
de invasão 200 no celular); 35 dias = ajustes recusados com o estado devolvido e o PC ainda com vídeo;
renovação publicada reconhecida **sozinha em 52,7 / 65,5 / 67,3 s** (alvo ~1 min = 60 s ± 20%); revogação
por "verificar agora" em **20–21 ms**; alerta de invasão libera só aquela câmera no celular; hospedagem
fora do ar mantém o estado e o vídeo local; endereço da licença fora do registro e da auditoria; pasta
publicada sem chave nem cadastro.

## Fase 11 — licença ligada × desligada (gateway, A/B intercalado)

Método: `scripts/bateria/ab-licenca.mjs`, ordem girando a cada rodada, 30 s por medida após 5 s de
aquecimento, 8 câmeras × 15 quadros/s, um painel. "Pendente" = licença em tolerância consultando a cada
**15 s** (4× mais que a produção, para exagerar). Dados: `docs/dados/2026-10-15-ab-licenca-*.jsonl`.

Bateria final (depois da gravação assíncrona), 8 rodadas por lado, ~29.000 quadros por lado:

| Métrica (mediana das rodadas) | Desligada | Ligada, ativa | Ligada, pendente (15 s) |
|---|---|---|---|
| CPU do gateway (% de um núcleo) | 2,37 (2,30–2,43) | 2,47 (2,33–2,50) | 2,60 (2,47–2,73) |
| RSS (MB) mediana / máx. | 99,1 / 110,3 | 96,0 / 100,4 | 92,8 / 100,2 |
| Partida até `/saude` (ms) | 207 | 222 | 222 |
| Partida até o 1º quadro (ms) | 283 | 291 | 294 |
| Quadros/s, pior câmera | 15,06 | 15,06 | 15,09 |
| Atraso p50 / p95 / p99 (ms) | 1 / 2 / 3 | 1 / 2 / 3 | 1 / 2 / 3 |
| Atraso máximo (8 rodadas) | 5–38 | 8–32 | 6–12 |
| Consultas HTTP por medida | 0 | 1 (na partida) | 3 |

Leitura honesta:
- **Ativa** (o estado de quase todo o mês): +0,10 ponto nesta bateria, +0,13 na anterior e +0,05 na
  bateria que isolou a causa, que também mostrou "ligada sem consultar" = 2,39 × desligada 2,35. As
  faixas se sobrepõem: dentro do ruído entre rodadas (~0,2–0,3 ponto).
- **Pendente**: +0,2 ponto de um núcleo de forma consistente (≈ 2 ms de CPU por segundo), consultando a
  cada 15 s. Uma consulta isolada custa **1,1–1,3 ms de CPU (304)** e **2,2–2,6 ms (licença baixada e
  conferida)** (`test/licenca-custo.ts`, n = 200 × 3), o que explica só ~0,02 ponto. O resto não foi
  explicado (hipótese não testada: o cliente HTTP do Node, undici, mantendo conexão e timers). Aceito com
  limite explícito: só vale nos dias de renovação pendente, a produção consulta 4× menos, e o valor
  absoluto é ~0,2% de um núcleo.
- **Regressão achada e corrigida**: com a gravação síncrona do `estado.json` a cada consulta, o lado
  pendente teve 2 picos de atraso de quadro em 12 rodadas (86 e 233 ms). Mudança: gravação assíncrona em
  fila e sem reenviar a mensagem a todos os painéis só porque a "última verificação" mudou. Depois: 0 em
  8 rodadas (máx. 12 ms).
- Painel: carregamento inicial **28.466 → 28.914 B comprimidos (+448 B, +1,6%)**. A seção da licença
  (1,5 KB) só baixa quando há algo a mostrar.
- Detector, push, inferência: a licença não roda neles (nenhum import, nenhuma chamada no caminho deles).
  `permite()` custa ~6 ns por chamada.

## Antes × depois (pedido de entrega)

| Métrica | Antes (`0cc8bb1`) | Depois (licença ligada) | Diferença |
|---|---|---|---|
| CPU (gateway, carga sintética) | 2,37% de um núcleo | 2,47% (ativa) / 2,60% (pendente 15 s) | ruído / +0,2 ponto nos dias pendentes |
| RAM (gateway) | 99 MB | 93–96 MB | dentro do ruído |
| GPU | NÃO MEDIDO (sem GPU aqui; a licença não usa GPU) | NÃO MEDIDO | — |
| VRAM | NÃO MEDIDO | NÃO MEDIDO | — |
| FPS por câmera (entregue pelo gateway) | 15,06 | 15,06–15,09 | 0 |
| FPS no celular | NÃO MEDIDO | NÃO MEDIDO | — |
| Latência de vídeo (gateway, p50/p95/p99) | 1 / 2 / 3 ms | 1 / 2 / 3 ms | 0 |
| Inferência | NÃO MEDIDO (detector não mudou) | NÃO MEDIDO | — |
| Push com foto | NÃO MEDIDO (push não mudou; avisos ganham 1 `permite()`) | NÃO MEDIDO | — |
| Falsos positivos | NÃO MEDIDO (detecção não mudou) | NÃO MEDIDO | — |
| Tempo de inicialização (gateway até `/saude` / 1º quadro) | 207 / 283 ms | 222 / 291 ms | +15 / +8 ms (ruído: faixa 194–318) |
| Consumo de rede (licença) | 0 | 1 consulta/24 h (~1 KB; 304 vazio se igual); 1/min nos dias pendentes | — |
| Congelamentos (atraso máx. de quadro no gateway) | 5–38 ms | 6–32 ms | 0 (após a correção) |
| JS inicial do painel | 28.466 B | 28.914 B | +448 B |

## Bugs corrigidos nesta rodada (com teste)

1. Data da validade no painel no fuso do aparelho (mostrava 16/11 com a mensagem dizendo 15/11):
   fuso de Brasília em tudo; checagem no `e2e/licenca-painel.mjs`.
2. Picos de atraso de quadro durante consulta (gravação síncrona): gravação assíncrona; medido acima.
3. Teste que trocava o último caractere da assinatura (o último caractere do base64 só carrega 2 bits:
   às vezes não mudava nada): troca o do meio.
4. A/B que travava o próprio servidor de licenças de teste (`execFileSync`): execução assíncrona;
   a 1ª bateria, inválida, foi descartada (não está nos dados).

## Limitações e riscos restantes

- Quem tem administrador no PC pode desligar (`ZELO_LICENCA=0`, apagar `.zelo-licenca`, editar o código):
  o computador fica em comodato com conta sem administrador (`docs/cobranca.md`).
- Cópia do `.env` em outro PC vale nos dois, a menos que a instalação use `--maquina`.
- `avisos_objeto` e `fotos_remotas` aparecem na apresentação ao cliente como parte do serviço: **exigem
  cláusula no contrato** antes de usar as etapas padrão.
- GitHub Pages é grátis sem garantia de disponibilidade; fora do ar não suspende ninguém.
- Não testado aqui: DPAPI no Windows (a ferramenta confere ida e volta e cai para só senha), `publicar
  --git` contra o GitHub de verdade, painel no iPhone, a pilha completa com câmeras.

## Testes não executados

Tudo o que precisa do PC do Zelo: fases 2–9 (desempenho por câmera, celular, painel congelado, detecção,
push + foto + som, estabilidade, CPU/GPU/RAM da máquina) e a Fase 11 com a pilha completa. Roteiro:
`docs/roteiro-desempenho-local.md`.

## Estado do licenciamento

Pronto e **desligado** até o dono: (1) `zl chaves criar` + backup; (2) repositório do GitHub Pages;
(3) `zl chaves gravar-no-gateway`, build e `scripts\reinicia-producao.ps1`; (4) `zl instalacao nova` → duas
linhas no `.env` do cliente; (5) `zl emitir` + `zl publicar --git`. Sem a chave pública no código ou sem
as linhas no `.env`, nada muda para o cliente.

## Como desfazer

- Numa instalação: tirar `ZELO_LICENCA_URL`/`ZELO_LICENCA_INSTALACAO` do `.env` (ou `ZELO_LICENCA=0`) e
  reiniciar.
- No código: voltar ao commit `0cc8bb1` (`git revert 0cc8bb1..HEAD` ou `git checkout 0cc8bb1 -- .`),
  build e `scripts\reinicia-producao.ps1`.
