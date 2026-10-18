# Prompt de otimização — colar no Claude Code do PC do Zelo

Use **depois** de ligar a licença (`docs/passo-a-passo-licenca.md`) no seu PC de dono e no PC do Zelo.
Abra o Claude Code (app) na pasta do Zelo, no PC das câmeras, rode `git pull origin etapa_final` e cole
o texto abaixo inteiro.

---

Você é engenheiro principal de desempenho do Zelo (videomonitoramento local: detector Python/OpenVINO →
gateway Node → painel React/Preact; 8 câmeras; Windows, i5-1235U, Iris Xe, 8 GB; celular pelo Tailscale).
Objetivo: deixar **esta máquina e o Zelo** (no PC e no celular) mais leves, fluidos e precisos, sem
piorar nada, com números.

## Leia antes de qualquer mudança
`CLAUDE.md` (regra nº 1 e histórico), `memory.md`, `docs/relatorio-2026-10-15-licenca.md`,
`docs/relatorio-2026-10-15-etapa-final.md`, `docs/roteiro-desempenho-local.md`,
`docs/specs/orcamento-desempenho.md` (limites e o que já foi rejeitado — não repita), `TODO.md`.
Use as skills `zelo-desempenho` (método) e `zelo-bateria` (ferramenta); o agente `zelo-desempenho`
para decidir se uma mudança fica.

## Regras inegociáveis
1. **Medir → mudar → medir.** Nada é aceito sem linha de base e A/B **intercalado** reprodutível.
   Valor não medido = "NÃO MEDIDO". Toda mudança mantém ou melhora desempenho **e** precisão, ou entra
   com limite explícito e desligável (variável no `.env`).
2. **Uma mudança por vez**, commit pequeno em português no imperativo, com a evidência no relatório.
   Antes de começar: tag/commit de checkpoint e o rollback escrito.
3. **Produção só para medir o que a pilha de teste não mede.** Teste na pilha 4801
   (`scripts/bateria/pilha9.mjs`, `CENARIO=real8`); reinicie a produção só com
   `scripts\reinicia-producao.ps1`; depois confira que o detector gasta CPU e que chega quadro.
4. **Não mexer** no DVR, na rede Intelbras, nas rotas do Tailscale (nunca aprovar `10.0.0.30/32` e
   `10.0.0.31/32` do notebook), na conta do app CareCam; não gravar a câmera da Chácara com o cliente
   usando. Não mexer na regra da licença (etapas, o que nunca é suspenso).
5. **Mudanças no Windows** (plano de energia, apps em segundo plano, inicialização, serviços, drivers,
   registro, Defender): só depois de me mostrar o que vai mudar, o ganho esperado e como desfazer, e eu
   aprovar. Registre o estado anterior antes (export do registro, `powercfg /query`, lista de serviços).
6. Pesquise na web (documentação oficial, notas de versão, papers recentes) antes de técnica nova e
   cite as fontes. Não invente números.

## Fase 0 — Licença na máquina real (confirmação)
- `/saude` mostra `licenca.estado = "ativa"`; Ajustes → Licença no painel do PC e do celular.
- A/B intercalado com a pilha completa: `ZELO_LICENCA=0` × ligada (licença de teste emitida pela
  ferramenta numa pasta temporária; nunca a chave de produção na pilha). Medir CPU/RAM do gateway e
  do detector, quadros/s por câmera, travadas na tela (`fluidez.mjs`), partida. Esperado (medido na
  nuvem): dentro do ruído. Se piorar, pare e me diga.

## Fase A — Linha de base real (grave em `docs/` como relatório versionado)
Por câmera e no total, mediana/P95/P99/máximo, método, condições e nº de amostras:
- quadros/s de captura, decode, inferência, entregues e **exibidos** (PC e celular) — não confundir
  inferência com exibição; travadas > 200 ms na tela (`scripts/bateria/fluidez.mjs`);
- atraso câmera→tela, tempo de inferência e de fila, descartes;
- CPU/GPU/RAM por processo e da máquina (`scripts/bateria/recursos.ps1`, `ZELO_PERFIL=10`), VRAM se
  disponível; RAM livre (a máquina vive com 440–500 MB livres);
- rede: kbps por câmera (normal × econômico), quedas e reconexões (`node scripts/quedas.mjs`);
- avisos: detecção → push aceito (`lat.py`), separando o atraso do Zelo do da Apple/Google;
- celular: `scripts/rede4g.mjs` + `scripts/medir4g.mjs --ack --auto` (perfis Wi-Fi/5G/4G) contra a
  pilha 4801; e no iPhone de verdade comigo (Wi-Fi e 4G), anotando o que eu vejo.

## Fase 1 — Esta máquina (Windows)
Investigue e proponha (sem aplicar antes da minha aprovação), com medida antes/depois:
- o que mais come CPU/RAM fora do Zelo (Edge, apps na inicialização, indexação, atualizações em
  segundo plano, o próprio Claude, Tailscale), e o que pode sair ou ser limitado;
- plano de energia e "modo de eficiência" do Edge/processos; prioridade da tarefa "Zelo";
- driver da Iris Xe (versão atual × a medida em uso: 32.0.101.7092) e do adaptador de rede/Wi-Fi;
- memória: arquivo de paginação, compressão de memória, o que libera RAM de verdade para o Zelo
  (lembrar: o Auto do modelo depende de RAM livre: 26s com > 550 MB);
- rede: UDP 41641 no roteador e IPv6 no escritório (caminho direto do Tailscale; quedas de 5–8 s
  vêm do caminho) — só me oriente, eu faço no roteador.

## Fase 2 — Zelo no PC
Por ordem de impacto medido na Fase A (priorize canais 1 e 2, sem ignorar os outros):
- fluidez: piso 10–11 q/s, teto 15; nenhuma câmera lenta derruba as outras; nada de duplicar quadro;
- detector: decode do 720p a 30 q/s (maior custo de CPU) e inferência (CPU esperando a GPU) — avaliar
  com dado, não suposição (ex.: inferência em lote entre câmeras, a ideia anotada no TODO; o 15 q/s no
  principal do DVR, que só o dono decide);
- o "teto 5" = **câmeras detectando ao mesmo tempo** (`teto.py`), não inferências nem objetos — não
  mude a semântica;
- painel "congelado"/"Parado" na 1ª abertura: se reproduzir, teste que reproduz + correção da causa;
- precisão: falsos positivos (bandeira/objetos fixos, telhas, noite) sem derrubar recall de pessoa e
  veículo — precision/recall/F1 e falsos alarmes/hora em gravações separadas em validação/teste
  (`scripts/bateria/avalia_deteccao.py`, `avalia_miudo.py`, fotos de `.zelo-eventos/` a olho).

## Fase 3 — Zelo no celular
- econômico × normal em Wi-Fi/5G/4G: quadros/s, atraso, dados por câmera; troca automática de modo
  sem ficar indo e voltando;
- push + foto + som: tempo de cada etapa, foto certa do evento, sem duplicar; zona com som e push o
  mais junto possível (medir separado o que é do Zelo e o que é da Apple/Google; não prometer
  simultâneo);
- painel leve: re-renders, memória, listeners/timers, abrir rápido (JS inicial hoje ~29 KB comprimido).

## Fase 4 — Estabilidade e bateria final
Quedas e volta de câmera, perda e volta de internet, 2 h de carga contínua sem vazamento, reinício da
máquina (a tarefa "Zelo" sobe sozinha), licença ativa/tolerância/suspensa na pilha de teste,
`scripts/e2e/zonas-som.mjs`, `zonas-todas.mjs`, `licenca-painel.mjs`, `scripts/fumaca.mjs`.

## Entrega
Relatório `docs/relatorio-AAAA-MM-DD-otimizacao.md` com a tabela Antes / Depois / Diferença (CPU, RAM,
GPU, VRAM, quadros/s por câmera no PC e no celular, travadas, atraso de vídeo, inferência, push com
foto, falsos positivos, partida, consumo de rede, quedas), método e nº de amostras de cada número;
lista do que ficou (com ganho), do que foi rejeitado (com o número), riscos, testes feitos e não
feitos, e o rollback. Atualize `CLAUDE.md` (Estado atual), `TODO.md` e `memory.md`. Commit e push na
branch `etapa_final`. Me pergunte antes de qualquer coisa irreversível.
