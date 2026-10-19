# Relatório — 13/10/2026 (tarde): operação segura e painel leve

Branch `feat/operacao`. Rollback: `backup/2026-10-13-antes-operacao`. Plano e pesquisa:
`docs/pesquisa-2026-10-13-infra.md`. Decisão do usuário: otimizar nesta máquina, com 8 GB, só o
que traz ganho de desempenho, leveza ou estabilidade.

## 1. Painel em Preact

O código do painel continua escrito em React; no build, `react`/`react-dom` viram o `preact/compat`
(alias no `vite.config.ts` — tirar as linhas volta ao React).

| | Início do dia | Depois de Ajustes/Avisos sob demanda | Com Preact |
|---|---|---|---|
| JavaScript inicial | 343 KB | 305 KB | **104 KB** |
| Comprimido (o que o celular baixa) | 92,8 KB | 83,2 KB | **32,2 KB (−65%)** |

Conferido no navegador em tamanho de celular, na pilha de teste: as 7 câmeras ao vivo no normal
(11–15 quadros/s) e no econômico (H.264 decodificado no navegador a 15, HEVC a 10), abas Câmeras,
Alarme, Avisos e Ajustes, seletor do teto, interruptores com ida e volta ao servidor; nenhum erro
no console. Testes do painel: 10/10.

## 2. Produção que não cai sozinha nem sobe quebrada

- **Teste de fumaça** (`scripts/fumaca.mjs`): sobe a pilha de teste com as 7 câmeras, confere
  vídeo normal e econômico, teto e erros. Provado que reprova um build quebrado (detector sem
  modelo: "FUMACA FALHOU").
- **`scripts/reinicia-producao.ps1`**: build → teste → reinício → conferência. Teste falhou = a
  produção nem é tocada.
- **Tarefa do Windows "Zelo"**: sobe ao entrar no Windows. A opção "reiniciar se falhar" da tarefa
  **não funcionou** (gateway derrubado de propósito não voltou em 3 min — a produção ficou ~3,5 min
  fora nesse teste); o religamento ficou no próprio `scripts/servico.cmd`: **derrubado, voltou
  sozinho em 11 s**, com um gateway só.
- **`GET /saude`**: detector vivo, fase de cada conexão de câmera, teto, painéis, aparelhos do push,
  memória do gateway (58 MB). Custo zero quando ninguém consulta.
- **Backup diário** de `.zelo-estado.json` (zonas, avisos, ajustes) e `caixas.json` em
  `.zelo-backup/AAAA-MM-DD/`, 14 dias.
- **"Parado" atrasado corrigido**: a conexão antiga de uma câmera avisava "parado" depois de a nova
  já transmitir, e a câmera aparecia parada no painel e na saúde sem estar.

## 3. 4G e 5G com as 7 câmeras (econômico, 3 rodadas)

| Rede | Quadros/s (média) | Atraso mediano | Dados |
|---|---|---|---|
| 4G bom 8 Mbps | 13,9–14,4 | 52 / 53 / 317 ms | 5,3–5,6 Mbps |
| 5G 50 Mbps | 13,9–14,2 | 28–29 ms | 5,4–5,6 Mbps |

Canais do DVR em 15; Garagem e Recanto em 10 no econômico (escolhido: com 11 o atraso subiu).
A bateria anterior tinha dado 0,5–0,9 s no 4G bom; nesta, a maior parte ficou em ~50 ms.

## 4. Não feito (decidido)

- OpenVINO × outra biblioteca nesta Iris Xe: sem ganho esperado (o ONNX Runtime usaria o próprio
  OpenVINO por baixo ou o DirectML, mais lento). Fica para máquina com NVIDIA/AMD.
- Detector em vários processos e lote entre câmeras: nesta máquina falta RAM, não CPU; ficam para
  escala em outra máquina (anotado no TODO).
- Configuração num arquivo só: organização, não desempenho — depois.

## 5. Depende do usuário

- TV box da chácara (fora do ar desde ~12h32; o app da câmera funciona porque vai pela nuvem do
  fabricante, o Zelo vai pela TV box).
- WDR no canal 3; Garagem e Recanto a 15 quadros/s (e H.264, se o firmware deixar).
