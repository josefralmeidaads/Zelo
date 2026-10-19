# Relatório — 08/10/2026

Testes depois da atualização do driver da Iris Xe, correções encontradas no
caminho e escolha do modelo de detecção. Máquina: i5-1235U, Iris Xe, 8 GB.
Configuração de referência: 4 canais, `hibrido` (exibe o substream, detecta no
principal 720p), exibição a 12 fps, **detecção a 5/s por câmera (20 inf/s no total)**.

## Resumo

| Item | Antes | Depois |
|---|---|---|
| Driver Iris Xe | 30.0.101.2079 (Samsung, 2022) | **32.0.101.7092** (Intel, 2026) |
| Inferência isolada (GPU) | 24,8 ms (26n FP32) | **17,3 ms** (26n INT8) |
| Modelo em uso | `yolo26n` FP32 | `yolo26n_int8` de dia + `yolo26s_int8` só nos canais em IR |
| Falsos positivos fixos | placa = CARRO, luminoso = CARRO, bicicleta = MOTO | filtrados (`ZELO_IGNORAR_<canal>`) |
| Caminhonete à noite (canal 3, IR) | nunca detectada (0/15) | **13/15** |
| Senha do DVR | vazava nas mensagens de erro | mascarada (`***`) |
| Painel minimizado | gateway vazava ~1,5 MB/s de RAM | estável (descarta frames) |
| Reinício do detector | — | 10 s até os 4 canais voltarem |

**Desempenho:** de dia o custo é idêntico ao anterior; à noite, só os canais
em IR pagam o modelo maior (+6 pontos de GPU, +2 de CPU, +12 ms, +123 MB).
O teto de 4 câmeras × 5 det/s foi mantido em todos os cenários.

## 1. Driver

O Windows mantinha o driver da Samsung mesmo com o da Intel instalado no
repositório (`pnputil`): o do fabricante tem prioridade por ser específico do
modelo (SUBSYS 144D). Foi preciso escolher o driver Intel manualmente no
Gerenciador de Dispositivos. Ganho: FP32 GPU 24,8 → 19,9 ms.

## 2. Atalhos

`ZELO_SECURY_LEVE(TERMINAL)` → `scripts/start.cmd` → `turbo run start` sobe em
~3 s com cache; `PAINEL_LEVE` abre o Edge `--app`. Fechar a janela do terminal
encerra tudo (sem node/python órfão). Custo da cadeia de partida
(cmd + turbo + pnpm + uv + shims): ~200 MB, sendo ~150 MB de turbo + pnpm.

## 3. INT8

`export --int8` quantiza com NNCF calibrando com frames das **próprias câmeras**
(220: dia + noite), não com o COCO. Exige `nncf` e `scipy<1.16` no extra
`export` (o App Control do Windows bloqueia a DLL do scipy 1.18).

| Bench isolado (GPU / CPU) | FP32 | INT8 |
|---|---|---|
| YOLO26n | 19,1 / 51,4 ms | **17,3 / 34,6 ms** |
| YOLO26s | 33,6 / 148,0 ms | **23,8 / 77,9 ms** |

Qualidade INT8 × FP32 (26n, 160 frames): 136 de 140 caixas iguais, IoU médio
0,978; diferenças só perto do limiar (0,35–0,52).

## 4. Teste de folga de 30 min (26n INT8, painel aberto)

| Critério (BRIEFING fase 6) | Meta | Resultado |
|---|---|---|
| CPU | < 60% | máquina 28% média (p95 51%); detector 11%; gateway 0,3% |
| Fila | nenhuma | atraso detector→painel 2–3 ms (máx. 78 ms); ~11,5 fps |
| Reconexão | automática | detector morto → gateway reinicia, canais em 10 s |
| RAM | < 1,5 GB | detector 575 + gateway 49 + cadeia 200 MB ≈ 0,8 GB; **Edge do painel ~710 MB** |

## 5. Bugs encontrados e corrigidos

- **Senha do DVR em texto puro** nas mensagens de erro de canal (painel e
  logs): erros do FFmpeg citam a URL RTSP inteira. Agora `Config.mascara()`
  troca a senha por `***` em `camera.py` e `export.py`.
- **Vazamento de memória do gateway:** com o painel minimizado o Edge congela a
  página, que para de ler o WebSocket; o gateway enfileirava tudo (29 → 620 MB
  em 15 min). Agora descarta frames de cliente com mais de 1 MB pendente.
  Teste com cliente que não lê: antes 24 → 114 MB em 60 s; depois 27 MB estável.
- **CSV de medição** com vírgula decimal (cultura pt-BR): `scripts/medir.ps1`
  usa cultura invariável.

## 6. Falsos positivos fixos

O modelo erra **com convicção** em objetos fixos (placa "MATERIAIS ELÉTRICOS"
= CARRO com nota até 0,86). Olhar as 80 classes do COCO em vez de 5 não mudou
nada, e subir o limiar mataria veículos reais. Solução: lista de caixas a
ignorar por canal (`ZELO_IGNORAR_<canal>=x,y,w,h;...`), descartando detecção
com IoU ≥ 0,5. Um carro e uma moto reais passando na frente da placa
continuaram detectados.

| Canal | Falso positivo | Caixa (mediana) | Removidos |
|---|---|---|---|
| 1 | luminoso → CARRO | 0.126,0.002,0.113,0.238 | 7 |
| 2 | placa → CARRO | 0.623,0.0,0.376,0.993 | 34 |
| 3 | bicicleta parada → MOTO | 0.677,0.296,0.099,0.088 | 6 |

## 7. Falso negativo noturno e escolha do modelo

À noite (IR) o 26n vê a caminhonete do canal 3 como **"oven" (0,81)**: nota de
veículo 0,00 em FP32 e INT8. Não é calibração nem decodificação; CLAHE não
ajuda. O 26s acerta.

### Qualidade nos frames gravados (contagem bruta, sem filtro)

| | 26n | 26n INT8 | 26s | 26s INT8 | Híbrido* |
|---|---|---|---|---|---|
| Dia: placa = CARRO (canal 2) | 25 | 23 | **0** | **0** | filtrada |
| Dia: bicicleta = MOTO (canal 3) | 5 | 6 | **0** | **0** | filtrada |
| Dia: moto real no canal 1 | 0 | 0 | **2** | **1** | 0 |
| Dia: pessoas | 11 | 11 | 13 | 13 | 11 |
| Noite: caminhonete (canal 3, 15 frames) | 0 | 0 | 8 | **13** | **13** |
| Noite: placa = CARRO (canal 2) | 11 | 11 | 0 | 0 | filtrada |

\* Híbrido = 26n INT8 nos canais coloridos + 26s INT8 nos canais em IR, com `ZELO_IGNORAR`.

### Carga (4 canais × 5 det/s simulados com frames reais, GPU, 90 s cada)

| Cenário | det/s | Latência média | p95 | CPU | GPU média | RAM privada |
|---|---|---|---|---|---|---|
| Dia colorido · 26n INT8 (anterior) | 20,0 | 34,2 ms | 46 ms | 3,9% | 12,0% | 996 MB |
| Dia colorido · **híbrido** | 20,0 | 29,5 ms | 38 ms | 3,6% | 11,9% | **997 MB** |
| Dia · 26s INT8 sempre | 20,0 | 54,3 ms | 80 ms | 5,5% | 24,4% | — |
| Noite · 26n INT8 (anterior) | 20,0 | 28,5 ms | 38 ms | 3,4% | 12,5% | 732 MB |
| Noite · **híbrido** (2 canais em IR) | 20,0 | 40,4 ms | 57 ms | 5,4% | 18,3% | 855 MB |
| Noite · 26s INT8 sempre | 20,0 | 53,5 ms | 79 ms | 5,2% | 23,7% | — |

Diferenças de ±5 ms entre rodadas iguais são ruído. A RAM só é comparável
dentro do mesmo período (o simulador carrega os frames em memória).

### Prós e contras

**26n INT8 sempre (anterior)**
- \+ menor custo: ~12% de GPU, ~33 ms, menor RAM.
- − não vê veículo em IR de perto (caminhonete vira "forno").
- − depende do filtro de caixas para placa/bicicleta; perdeu uma moto real.

**26s INT8 sempre**
- \+ melhor detecção: sem os falsos positivos fixos, vê a caminhonete à noite,
  pega a moto que o 26n perdeu, mais pessoas.
- − ~2× GPU (24%) e latência (54 ms, p95 80) o dia inteiro: **perde desempenho**.

**Híbrido 26n de dia / 26s nos canais em IR (escolhido)**
- \+ de dia é idêntico ao anterior (modelo da noite nem é carregado).
- \+ à noite resolve o falso negativo (0 → 13/15).
- \+ decide por canal pela imagem (crominância), não pelo relógio: canal com rua
  iluminada fica no 26n; área sombreada entra em IR antes.
- − à noite, nos canais em IR: +6 pontos de GPU, +2 de CPU, +12 ms, +123 MB.
- − troca de modelo custa ~0,2 s uma vez (carga com cache de compilação).
- − de dia segue dependendo do filtro de caixas para placa/bicicleta.

## 8. Como funciona o híbrido

- `ZELO_MODEL_NOITE=yolo26s_int8` no `.env` liga; vazio/comentado desliga.
- `dianoite.Seletor` (um por canal) mede a crominância da imagem a cada 5 s:
  < 2,0 entra em IR, > 3,0 volta (medido: IR 0,07–1,07, colorido 5,1–11,9).
- `dianoite.SobDemanda` carrega o modelo da noite no 1º canal em IR e o libera
  após 10 min sem nenhum canal em IR.
- `Model` usa `CACHE_DIR` (`models/cache`): compilar o 26s na GPU cai de
  ~1,4 s para ~0,14 s; também acelera todo reinício do detector.
- A legenda de cada câmera mostra o modelo ativo (`26n int8` / `26s int8`), e o
  cabeçalho mostra os dois (`ChannelStats.model` no `@zelo/protocol`).

## 9. Rollback

- **Só configuração** (mais simples): no `.env`, comentar `ZELO_MODEL_NOITE`
  volta ao 26n INT8 puro; `ZELO_MODEL=yolo26n` volta ao FP32; apagar as linhas
  `ZELO_IGNORAR_*` desliga o filtro. Cópia do `.env` deste dia:
  `.env.backup-2026-10-08` (fora do git).
- **Código:** a tag `backup/2026-10-08-antes-hibrido` marca o estado anterior ao
  híbrido (já com INT8, filtro de caixas e as correções).
  `git checkout backup/2026-10-08-antes-hibrido` para testar,
  ou `git revert <commit>` para desfazer só o híbrido mantendo o resto.
  A tag `backup/2026-10-08-inicio` marca o início do dia (antes de tudo).

## 10. Pendências

- **RAM do painel no Edge (~710 MB)**, mais que o detector: investigar.
- **Reconexão RTSP após queda real de rede** ainda não observada até o fim (o
  roteador do site caiu duas vezes à noite, 18:17 e ~20:10, com a pilha parada).
- **Teste ao vivo do híbrido com o DVR**: validado em carga simulada e na
  partida da pilha; falta uma noite real (troca dia→noite→dia por canal).
- Marcar a caixa a ignorar clicando no painel, em vez de editar o `.env`.
- Fine-tune com frames das câmeras (dia + noite) se ainda faltar detecção.
