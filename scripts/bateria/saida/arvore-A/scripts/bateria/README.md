# Bateria de medidas do Zelo — o que usar para medir o quê

Tudo aqui roda contra a **pilha de teste** (porta 4801, `pilha9.mjs`: gateway + detector isolados, câmeras lendo
gravações ou RTSP de mentira, push falso, central falsa, licença desligada), **nunca a produção** — salvo onde
diz "produção (só lê)". Testes pesados **só à noite** (de dia derrubam a produção: limite de energia do notebook).
Antes de rodar: `powershell -File scripts/bateria/mata9.ps1` (derruba só a pilha de teste) e conferir que nenhuma
outra bateria está rodando (no Windows, parar uma tarefa em segundo plano não mata o `bash` filho: matar pelo PID).
Saídas em `scripts/bateria/saida/` (fora do git).

## Subir e derrubar

| para | use |
|---|---|
| pilha de teste com as 8 câmeras do cliente | `CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto node scripts/bateria/pilha9.mjs` (recusa com < 400 MB livres) |
| DVR por RTSP de mentira com atraso | `DVR_RTSP=1 RTSP_ATRASO_MS=60` na pilha |
| outro build do painel na pilha | `ZELO_PAINEL_DIR=<pasta>` |
| licença de teste na pilha | `PILHA_LICENCA_URL/_INSTALACAO/_CHAVE` (nunca a de produção) |
| derrubar só a pilha | `mata9.ps1` (`-Rede` derruba também a rede 4G de mentira) |
| gateway sozinho, sem câmera nem GPU | `detector-falso.mjs` (`ZELO_DETECTOR_CMD`) + `gateway-carga.mjs` |

## Medir

| o quê | ferramenta |
|---|---|
| **linha de base da produção** (só lê) | `node scripts/bateria/base-producao.mjs` (parado/normal/econômico intercalados) |
| fluidez do ao vivo por câmera (q/s, travadas, compasso) | `fluidez.mjs` (+ `fluidez-tabela.mjs`); repassar chegadas: `compasso-replay.mjs` |
| CPU/RAM do detector e gateway de uma pilha | `cpu-proc.ps1`, `recursos.ps1`; por etapa do detector: `ZELO_PERFIL=<s>` + `ab-cpu.sh`/`cpu_fases.py` |
| CPU/RAM do navegador inteiro com o painel | `node scripts/e2e/painel-cpu.mjs --painel <pasta>` (todos os processos do Edge) |
| abrir uma câmera ao vivo | `abrir.mjs`; 1ª abertura no PC: `scripts/e2e/abertura-pc.mjs` |
| celular em 4G/5G | `node scripts/rede4g.mjs 4801` + `node scripts/medir4g.mjs <rótulo> --ack [--auto|--h264] --cams=8 --portas=4907,4905,4901,4906,4902` (entra como aparelho de fora; `--local` = como o PC) |
| quedas e volta de câmera | `quedas9.mjs`, `ab-quedas.sh`; produção (só lê): `node scripts/quedas.mjs` |
| atraso dos avisos (push) | linhas `LAT` do `push-falso.mjs` + `lat.py`; push quente: `ab-push-quente.mjs` |
| aviso de local sem câmera | `locais9.mjs` |
| licença | `licenca-ponta.mjs`, `ab-licenca.mjs` (gateway só), `ab-licenca-pilha.mjs` (pilha) |
| DVR a 15 × 30 q/s | `ab-dvr15.mjs --a30 <pasta> --a15 <pasta> [--vivo]` (gravações recodificadas) |
| lote 2 na Garagem | `bench_lote.py` |
| ritmo da detecção e idade da caixa na produção, km/h estimado de veículo e pessoa (só assiste) | `node scripts/bateria/ritmo-producao.mjs [s] [canais]` |
| custo real do ritmo rápido (CPU, GPU, RAM livre; `DET=` outras câmeras detectando) | `A="…" B="…" bash scripts/bateria/ab-ritmo.sh [s] [ABBA]` |
| maior ritmo rápido dos canais 1 e 2 (caixa por faixa de velocidade + custo) | `bash scripts/bateria/caixa-teto.sh` |

## Precisão (gravações, com o `Canal` do runtime e o relógio do vídeo)

| o quê | ferramenta |
|---|---|
| detecção 26s × 26n + recortes para conferir a olho | `avalia_deteccao.py` |
| regra de forma / carro miúdo / portão por lente | `avalia_forma.py`, `avalia_miudo.py`, `avalia_lentes.py` |
| caixa atrasada no ao vivo (perdeu o enquadramento por faixa de velocidade, fantasmas) | `avalia_caixa_canal.py --verdade cache.pkl` (variantes: `caixa-variantes.sh`, `caixa-zoom.sh`, `caixa-suave.sh`) |
| principal × substream do mesmo canal | `grava_dois_streams.py` + `avalia_dois_streams.py` |
| quadros aos pares (ACK do RTSP) | `ack_rtsp.py` |
| regras de aviso/zona: código do commit × novo | ver a memória "comparar regras de aviso" (`git archive` do commit numa pasta + o mesmo simulador nos dois lados) |

## Ponta a ponta (Playwright + Edge, contra a pilha)

`scripts/e2e/zonas-som.mjs` (som no toque), `zonas-todas.mjs` (8 câmeras × zonas + estresse de 3 aparelhos;
conta o som da reserva `<audio>` e segue a regra de juntar/esperar do painel), `licenca-painel.mjs`,
`abertura-pc.mjs`. Fumaça antes de reiniciar a produção: `scripts/fumaca.mjs` (o `reinicia-producao.ps1` já roda).

## Baterias prontas

| bateria | o que faz |
|---|---|
| `noite.sh [etapas]` | a de 16/10: som A/B, DVR 30×15, lote, caixa, celular, e2e, 2 h de carga, fumaça (`HORA_INICIO`, `PAINEL_A`) |
| `rodada14.sh`, `bateria9.sh`, `final.sh` | baterias completas de 14/10 e 13/10 (abrir, PC/5G/4G, avisos; 9 câmeras dia/noite) |
| `ab-*.sh` | A/B intercalados de cada rodada (o cabeçalho de cada um diz A, B e como era) |
| `tabela9.py`, `tabela14.py` | resumo lado a lado |

## Antigos (mexem na PRODUÇÃO — preferir a pilha)

`scripts/linha-base.ps1`, `scripts/ab-env.ps1`, `scripts/ab-modo.ps1`, `scripts/ab-avisos.ps1`, `ab-prioridade.mjs`:
reiniciam ou trocam o modo da produção. Use só com o dono avisado e fora do horário de uso.

## Regras que custaram caro

- Todo medidor novo é validado contra um caso conhecido (um lado que deve passar e um que deve falhar).
- Medir o processo inteiro (o navegador todo, não só a página; o detector, não a máquina).
- Comparar só intercalado (A·B·B·A), nunca horários diferentes.
- Medidor tem de confirmar os quadros (`recebi`), senão vê buracos que o painel não tem.
