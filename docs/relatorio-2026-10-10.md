# Relatório — 10/10/2026

Máquina: i5-1235U, Iris Xe (driver 32.0.101.7092), 8 GB. 4 câmeras, 5 det/s por câmera
(teto mantido), detecção no stream principal (H.265 1280×720), ao vivo no substream.
Medições à noite (3 das 4 câmeras em IR; o canal 2 tem rua iluminada e fica colorido).
Rollback: tag `backup/2026-10-10-antes-26s-farol`.

## Resumo

| mudança | efeito medido |
|---|---|
| **Portão de movimento** (novo, ligado por padrão) | detector **13,3% → 5,5% de CPU** (−59%), GPU do detector **25% → ~0–3%**, máquina 28 → 19,5%; nas gravações pula 42–71% das inferências e **não perdeu nenhum evento** |
| Modo **YOLO26s** (26s em todas as câmeras) | à noite: +5 pts de GPU sobre o híbrido, CPU e RAM praticamente iguais |
| Modo **Auto** | escolhe 26n / híbrido / 26s pela folga (latência, CPU, RAM); custo ~0 |
| **Heurística do farol** (experimental, `ZELO_FAROL=1`) | canal 1: pegou os 3 carros de clarão conhecidos + 4 carros de farol que nenhum modelo via |
| Confiança no overlay ("CARRO 61%") | custo zero (o valor já vinha na mensagem) |
| Teto de 4 detecções em rodízio | ligar a 5ª câmera desliga a ligada há mais tempo |
| Painel: brotli pré-gerado + canvas opaco | JS da 1ª carga 281 → 77 KB (celular); composição mais barata |

## 1. Três modos de modelo (+ Auto)

O seletor do painel agora tem **YOLO26n · Híbrido · YOLO26s · Auto**. A troca vale na hora
(sem reiniciar) e fica salva no gateway.

A/B pela troca de modo, painéis fechados, 5 min cada (antes do portão de movimento):

| modo | detector CPU | detector RAM | GPU detector | inferência (4 ao vivo) |
|---|---|---|---|---|
| 26n | 12,8% | 308 MB | 14% | 13–17 ms |
| Híbrido | 14,7% | 372 MB | 26% | 23–33 ms |
| 26s | 15,1% | 379 MB | 31% | 36–47 ms |

À noite o 26s quase não custa a mais que o híbrido porque 3 câmeras já estão em IR (já usam
o 26s). De dia a diferença é maior (estimativa: GPU ~11% → ~20%, +70 MB), e é de dia que o
26s mais acrescenta (09/10: pessoas pequenas/longe que o 26n perde — 24 eventos em 8 min no
canal 1). Com o portão de movimento, o custo de qualquer modo cai junto (seção 2).

### Auto

`apps/detector/zelo_detector/auto.py`. Sinais baratos (sem WMI, que gasta CPU só de consultar):
latência média da inferência (sobe primeiro quando a GPU aperta), CPU da máquina
(`GetSystemTimes`) e RAM livre (`GlobalMemoryStatusEx`), a cada 15 s.

- **26s → híbrido**: aperto comum por 30 s (latência > 120 ms, CPU > 80% ou RAM livre < 600 MB).
- **híbrido → 26n**: só aperto sério (latência > 170 ms, CPU > 92% ou RAM < 300 MB) — o
  híbrido é o piso que mantém a detecção no IR.
- **sobe para o 26s**: 2 min de folga (latência estimada do 26s < 60 ms, CPU < 60%, RAM > 1,2 GB)
  e 10 min sem ter descido.
- Ideia do RAMS (arXiv 2606.14716): não piora o modelo nos 30 s depois de ver pessoa, a não
  ser com a RAM no fim.

Testado em simulação (subidas, descidas, espera após descer, trava por pessoa) e ao vivo
(troca entre os 4 modos sem erro). Nesta máquina, com a sessão do Claude aberta, a RAM livre
fica em ~550–700 MB, então o Auto fica no híbrido; sem ela (uso normal) deve ir ao 26s.

## 2. Portão de movimento

`apps/detector/zelo_detector/movimento.py`. A cada detecção, uma miniatura 160×90 sai do plano
Y do quadro decodificado (sem converter para BGR) e é comparada com a da última inferência.
Cena parada: mantém as caixas da última inferência e **pula a conversão (8,9 ms de CPU por
quadro, medido) e a inferência**. Mesmo parada, reinfere a cada 2 s.

Detalhes que a medição mostrou:
- miniatura com amostragem 1/4 + média 2×2 custa 0,19 ms (a média completa, 1 ms);
- o plano Y deste DVR é de faixa limitada (16–235): esticado para 0–255 antes dos limiares;
- sem desfoque 3×3, o ruído do IR fazia o portão pular só 1% à noite; com ele, 42%.

Validação offline (gravações de 8 min do DVR, 09/10, 5 det/s, eventos = trechos com a classe):

| vídeo | pulou | pessoa | carro | moto | perdidos |
|---|---|---|---|---|---|
| noite canal 1 (26s) | 42% | 1 | 13 | 0 | 0 |
| noite canal 2 (26s) | 71% | 3 | 21 | 1 | 0 |
| dia canal 1 (26n) | 50% | 15 | 15 | 16 | 0 |
| dia canal 2 (26n) | 63% | 15 | 19 | 14 | 0 |

Ao vivo (A/B com reinício, híbrido, 5 min cada, 01h): detector 13,3% → 5,5% de CPU, 423 →
412 MB, GPU do detector 25% → ~0–3%, máquina 28% → 19,5%. A madrugada tem pouco movimento,
então o ganho de dia/horário comercial será menor (pelas gravações, ~40–60% das inferências).
Conferido: o carro parado do canal 3 continua aparecendo como antes (26% dos quadros).
Desliga com `ZELO_MOVIMENTO=0`.

## 3. Heurística do farol (experimental)

`apps/detector/zelo_detector/farol.py`, `ZELO_FAROL=1`. Só em câmera em IR, com Veículos
ligado e quando o modelo não achou veículo. Procura mancha saturada grande que não estava no
fundo aprendido (poste e luminoso entram no fundo em ~20 s) e dura ≥ 0,4 s; vira caixa CARRO
com confiança 30–60% em volta do clarão. Custa ~0,1 ms (usa a miniatura do portão).

Gravação noturna do canal 1 (8,5 min): pegou os 3 carros de clarão conhecidos (20:26:19,
20:27:54, 20:28:43) e mais 4–8 eventos que conferi nas imagens — todos luz de farol de veículo
real; em 1–2 a caixa ficou no trecho de rua iluminado, não no carro. Canal 2 é colorido, a
heurística não roda lá. **Ligada no `.env` para o teste desta noite**; avaliar falsos
positivos nos canais 3 e 4 (lanterna, reflexo) antes de deixar ligada de vez.

## 4. Painel

- Rótulo com confiança: "PESSOA 87%".
- Detecção em rodízio: no teto (4), ligar outra câmera desliga a ligada há mais tempo; a dica
  do botão diz qual sai. O gateway guarda a ordem em que foram ligadas.
- Brotli gerado no build (`vite.config.ts`) e servido pronto pelo gateway: JS 281 → 77 KB,
  CSS 16 → 3,7 KB na primeira carga do celular; zero CPU por requisição.
- Canvas `alpha: false`: o quadro cobre o canvas, o navegador compõe como opaco.

## 5. Pesquisa e próximos passos

- **Conversão e redimensionamento na GPU**: OpenVINO PrePostProcessor aceita entrada
  I420/NV12 com conversão, resize e pad no próprio grafo. Tiraria da CPU os 8,9 ms por
  inferência que sobram (o maior custo de CPU restante do detector).
- **Propriedades do OpenVINO** para A/B via `ZELO_OV_CONFIG` (ex.: `GPU_QUEUE_THROTTLE=LOW`,
  `PERFORMANCE_HINT=THROUGHPUT` — a documentação recomenda hint de throughput com várias
  fontes de vídeo; nesta GPU com 4 requisições, streams bastam). Ainda não medido.
- HLC da câmera 1: pendente (no local).

Fontes: [OpenVINO — performance hints](https://docs.openvino.ai/2026/openvino-workflow/running-inference/optimize-inference/high-level-performance-hints.html),
[OpenVINO — throughput](https://docs.openvino.ai/2025/openvino-workflow/running-inference/optimize-inference/optimizing-throughput.html),
[RAMS (troca de modelo por recurso)](https://arxiv.org/pdf/2606.14716),
[RAVAS](https://lass.cs.umass.edu/papers/pdf/sec2023-ravas.pdf).

---

# Rodada da manhã (10/10, 07h–09h): pessoa pequena ao longe e entrada retangular

Caso: às 07:18:45 um ciclista passou no fundo da rua do canal 1 sem caixa. Trecho baixado do
DVR (07:17:45–07:19:45). Ele tem ~15×35 px no quadro 1280×720; reduzido para a entrada do
modelo fica com ~7×17 px, no limite do YOLO.

## 6. Zoom guiado por movimento (`zoom.py`, `ZELO_ZOOM_<canal>`)

Uma 2ª inferência num recorte da câmera em resolução nativa (canal 1: 640×360 px do fundo
da rua, `ZELO_ZOOM_1=0.156,0,0.5,0.5`), só quando há movimento **dentro** do recorte —
alternativa barata ao SAHI (fatiar a imagem toda), como recomenda a literatura de recorte
guiado por movimento. As caixas novas entram no quadro; as repetidas (IoU ≥ 0,4) não.

| gravação (canal 1) | pessoa sem zoom | com zoom | conferido |
|---|---|---|---|
| ciclista, 2 min | 24 s com pessoa | 30 s; o ciclista aparece (46%) | real |
| dia, 8 min | 103 s | 114 s, **+14 eventos** | os 14 reais (ciclistas, motociclistas, pedestres ao fundo) |
| noite (IR), 8 min | 13 s | 29 s, +10 eventos | **quase todos falsos** (poste e sombra) |

Por isso o zoom **só roda em câmera colorida**.

## 7. Entrada retangular 640×384 (reexport, `--imgsz 640x384`)

O quadro 16:9 reduzido ocupa 640×360; a entrada quadrada 640×640 inferia 44% de borda
cinza. A cabeça do YOLO26 tem as âncoras fixas no export, então é preciso reexportar
(`python -m zelo_detector.export [--int8] --modelo yolo26n --imgsz 640x384`); o detector lê
o tamanho da entrada do próprio modelo.

Tempo de inferência na GPU, intercalado nos mesmos quadros (mede só a rede):

| modelo | 640×640 | 640×384 |
|---|---|---|
| 26n INT8 | 16,9 ms | 13,7 ms |
| 26n FP32 | 19,4 ms | **14,1 ms** |
| 26s INT8 | 28,6 ms | **20,3 ms** (−29%) |

Fidelidade (1299 quadros, referência = 26n FP32 640×640, 705 caixas): FP32 640×384 = 693
iguais, 12 perdidas, 27 a mais; o **INT8 640×640 que estava em uso** = 679 / 26 / **164 a
mais**; INT8 640×384 = 660 / 45 / 63. O formato retangular é fiel; quem se afasta é a
quantização INT8 do 26n. Por eventos (contra o modelo em uso): o 26n FP32 640×384 ganha
+2 pessoas no dia de cada canal e "perde" 3 segundos de veículo — conferidos: um borrão ao
fundo chamado de CARRO (36%), uma **bicicleta que o INT8 chamava de MOTO** e 1 s de uma moto
real (pega nos segundos vizinhos). O 26s INT8 640×384 ficou praticamente idêntico ao
quadrado (812 iguais, Δconf −0,002).

**Em uso:** dia `ZELO_MODEL=yolo26n_640x384` (FP32), noite
`ZELO_MODEL_NOITE=yolo26s_int8_640x384`, zoom no canal 1. Backup: `.env.backup-2026-10-10`.

## 8. A/B ao vivo (de dia, A/B/A/B, 4 min por fase, com o portão de movimento)

| | atual | novo (retangular + zoom no canal 1) |
|---|---|---|
| CPU do detector | 6,5% / 6,5% | 6,5% / 6,4% |
| RAM do detector | 296 / 294 MB | **243 / 242 MB** |
| GPU do detector | 2–4% | 2–4% |

O zoom saiu de graça: a entrada retangular pagou a inferência extra, e sobraram −52 MB.
(A CPU da máquina variou 15–20% entre fases por processos fora do Zelo.)

## 9. Testado e rejeitado

- **Pular quadros não-referência no decode** (`skip_frame=NONREF`): o DVR manda só
  quadros-referência (IPPP): nenhum ganho. Só keyframes = 0,5 quadro/s, inviável.
- **26n INT8 640×384**: mais rápido, mas perde eventos de carro/moto. O FP32 640×384 é quase
  tão rápido e mais fiel.

Fontes: [ROI-Gated SAHI](https://arxiv.org/pdf/2608.23923),
[SAHI](https://arxiv.org/pdf/2202.06934),
[detecção por ROI de movimento (patente)](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11922669),
[OpenVINO — preprocessing](https://docs.openvino.ai/2023.3/openvino_docs_OV_UG_Preprocessing_Details.html).

---

# Canal 4: pessoa meio escondida pela árvore (10/10, 09h–10h)

Caso: às 09:48:12 uma pessoa parada no portão do canal 4, metade atrás da árvore, sem caixa.
Trecho baixado do DVR (09:47:15–09:49:15) + 8 min de dia do canal 4 (09:30–09:38). Ela não é
pequena (~60×280 px): o problema é **oclusão** (só cabeça, ombro e pernas aparecem).

## 10. O que resolve: o modelo maior, não zoom nem limiar

Detecções (5/s) com a pessoa na área do portão, 469 no trecho:

| modelo | ≥ 35% | ≥ 25% | confiança mediana |
|---|---|---|---|
| 26n 640×384 (dia, em uso) | 3% | 9% | 0,00 |
| 26n + zoom no portão | 23% | 36% | 0,17 |
| **26s INT8 640×384** | **85%** | 89% | **0,66** |
| 26s FP32 640×640 | 63% | 75% | 0,52 |

Por eventos, 26n × 26s nos clipes de dia (8 min cada): canal 4 pessoa 2 → **10 eventos**
(3 s → 58 s com pessoa; os 9 extras conferidos: um homem no corredor atrás do portão que o
26n nunca viu), carro/moto pequenos no fim da rua +3; canal 1 +4 pessoas; canal 2 +4
pessoas. Nenhum falso positivo nas amostras conferidas.

## 11. Custo do 26s de dia e o modelo do dia liberado

A/B/A/B ao vivo (de dia, 4 min por fase, portão + 640×384 + zoom): 26s = +0,7 pt de CPU do
detector, +5 pts de GPU, **+130 MB** — os dois modelos ficavam carregados. Cada modelo ocupa
~110–125 MB (medido). Agora o modelo do dia (`Dia` em `dianoite.py`) é liberado no "26s
sempre" e recarregado (cache, < 0,5 s) se voltar ao híbrido/26n:

| de dia, ao vivo | Híbrido | 26s antes | 26s agora |
|---|---|---|---|
| CPU do detector | 7,6% | 8,1% | **7,3%** |
| RAM do detector | 245 MB | 377 MB | **304 MB** |
| GPU do detector | 6% | 10% | 10% |

**Em uso: modo 26s** (salvo no gateway; volta pelo painel). À noite o custo é o do híbrido
(3 câmeras já ficam em IR com o 26s).

## 12. Zoom: caixas duplicadas corrigidas

No canal 1 o mesmo carro/pessoa aparecia duas vezes (quadro inteiro + zoom com caixas de
tamanhos diferentes, IoU < 0,4). Agora a caixa do zoom é descartada se ≥ 50% dela (pela
caixa menor) coincide com uma da mesma classe no quadro inteiro.

Fontes: [pessoa ocluída com YOLO leve (arXiv 2408.06633)](https://www.arxiv.org/pdf/2408.06633),
[detector de pessoas para CFTV (Sensors 2025)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11768800/),
[Ultralytics — OpenVINO latência x throughput](https://docs.ultralytics.com/pt/guides/optimizing-openvino-latency-vs-throughput-modes).

---

# Meio-dia (10/10, 12h): caixas como MOTO no canal 3 e mais desempenho

## 13. Falso positivo fixo no canal 3

A pilha de caixas vermelhas da loja virava "MOTO" (35–64%). Em 6 min gravados do DVR
(12:10–12:16, 1100 detecções com o 26s), a caixa falsa estava sempre no mesmo lugar
(x 0,79 y 0,69 w 0,21 h 0,31, ~950 vezes). Entrou em `ZELO_IGNORAR_3` (mecanismo já usado
para placa/luminoso, custo zero). Depois: a moto real (x 0,76 y 0,26, 72–89%) segue em
1090/1100 e o carro em 1097/1100; a falsa sumiu. Backup do `.env`: `.env.backup-2026-10-10b`.

Painel: o selo "detecção 4/4 · …" mostrava o modelo da foto antiga (26n) em vez do ao vivo
(26s). Agora usa o ao vivo primeiro e o mesmo formato das câmeras ("26s int8 640x384").

## 14. Desempenho: testado e rejeitado (medido)

- **Converter e reduzir numa passada (swscale `reformat` 640×360)**: 3,9–7,4 ms contra
  3,4 ms do caminho atual (BGR 1280×720 + `cv2.resize`). Os 15–18 ms de "dec" no painel são
  disputa entre as 4 câmeras no mesmo processo, não a conversão.
- **Decode na GPU de novo, outras APIs** (3000 quadros H.265, convertendo 1 a cada 6 como as
  5 det/s; CPU do processo): software 9,9–13,2 s, dxva2 10,3 s, d3d11va 13,3 s, d3d12va
  15,4 s; qsv não abre este stream. A CPU da máquina inteira oscilou muito entre rodadas
  (34 e 51 núcleo·s no software), mas nenhum decodificador de GPU ficou abaixo.

Conclusão: o detector está perto do piso nesta máquina (de dia, modo 26s: ~7% de CPU,
~300 MB). O que sobra é decodificar 4×30 quadros/s de H.265, obrigatório (o DVR só manda
quadros-referência e não serve 3º stream).

---

# Tarde (10/10, 14h–16h): branch `feat/cameras-alarme-push`

Rollback: tag `backup/2026-10-10-antes-cameras-alarme-push`. Specs em `docs/specs/`
(orçamento de desempenho, câmeras, agenda do alarme, push). Método fixado na skill e no
agente `zelo-desempenho`; ferramentas no repositório: `scripts/linha-base.ps1`,
`scripts/ab-env.ps1`, `scripts/ab-modo.ps1`, `scripts/cliente-vivo.mjs`,
`python -m zelo_detector.baixar` e `python -m zelo_detector.avaliar`.

## 15. Linha de base antes de mexer (14h, modo 26s)
Parado: detector 6,3% / 298 MB, gateway 0,1% / 57 MB, GPU 3%, rede 3,45 Mbps. 4 ao vivo:
detector 6,9% / 300 MB, 6,96 Mbps ao painel, 7–12 quadros/s, inferência 14,6–26,9 ms.

## 16. Câmeras nomeadas e 5ª câmera
`ZELO_CAMERA_<n>="<canal do DVR>|<nome>"`. A câmera real "Recanto das Flores" não está no
DVR (4 canais analógicos, nenhuma IP) nem no Tailscale; achar exigiria varrer a rede do site
pelo relay — não feito, fica para segunda no local. Teste com clone do canal 3. Rodízio do
teto: [1,2,3,4] + liga 5 → [2,3,4,5]. A/B intercalado sem/com câmera 5 configurada
(parada): detector 7,6% × 8,0%, 296 × 300 MB, mesma rede e quadros/s — dentro do ruído.
Uma primeira rodada deu "detector parado" nas fases com a câmera 5: era a **rede do site
caindo** (Tailscale em 0 Mbps; o usuário confirmou "a rede voltou"); o `ab-env.ps1` agora
mede quadros/s ao vivo em cada fase para pegar isso.

## 17. Agenda do alarme
Implementada (spec `agenda-alarme.md`): fuso de Brasília, 1 timer até o próximo item, não
executa se a máquina estava parada (> 10 min de atraso). Testes `pnpm --filter @zelo/gateway
test` (3/3) e ao vivo com central **simulada**: item às 14:20 disparou às 14:20:00.007.
A central real não foi tocada (o teste real fica com o usuário, no horário que escolher).

## 18. Canal 1: falso "CARRO" no canto e moto que pisca
Gravação 15:08–15:14 (1703 detecções, 26s). Caixas fixas: "CARRO" alto = carro real
estacionado (fica); "CARRO" no canto inferior direito = estrutura/suporte da placa (1580
vezes, 20–88%) → `ZELO_IGNORAR_1`. Moto estacionada real piscando: passa de 0,20 em 869
detecções e de 0,35 só em 521.

**Histerese** (`estabiliza.py`, `ZELO_HISTERESE=1`, ideia do ByteTrack): objeto novo precisa
de 0,35; o já confirmado (mesma classe, IoU ≥ 0,5 com a inferência anterior) fica até 0,20.
Fixos ignorados saem antes (nunca são "segurados"). Em 6 gravações:

| gravação | piscadas sem → com (fica 0,25) | com fica 0,20 | eventos novos |
|---|---|---|---|
| canal 1, moto (15h) | 197 → 103 | **71** | 0 |
| canal 4 dia | 34 → 22 | **17** | 0 |
| canal 1 noite | 6 → 6 | **4** | 0 |
| canal 1 dia / canal 2 / canal 3 | 33→27 / 29→28 / 3→2 | — | 0 |

Custo: microbenchmark intercalado nos mesmos quadros, CPU por inferência 13,67 → 13,95 ms
(+0,28 ms; ≤ 0,05 pt da máquina a 20 inf/s). O A/B ao vivo ficou dominado pelo ruído da cena
(detector 6,4 × 6,7% no par limpo; a CPU da máquina variou por processos fora do Zelo).

## 19. Painel: câmera sem detecção
No ao vivo, câmera fora do teto mostra Pessoas/Veículos **cinza com cadeado**; tocar mostra
"Só 4 câmeras podem detectar ao mesmo tempo." Sem timer quando parado.

## 20. Push no celular: briefing (TODO)
Ver `docs/specs/push-notificacoes.md`: Web Push do próprio PWA (sem servidor extra; não passa
pela rede das câmeras; iPhone sem imagem na notificação), máquina de estados entrou/saiu com
anti-spam, foto do melhor quadro (várias pessoas = recorte da união), e como medir o custo
real antes de ligar.

---

# Fim da tarde (10/10, 16h): avisos no celular — branch `feat/push`

Regras do usuário: só com o alarme **ARMADO**; painel para escolher as **câmeras que avisam**;
uma visita = um aviso com **foto e horário**; sem excesso da mesma pessoa; ultra leve.
Rollback: `backup/2026-10-10-antes-push`. Spec completa: `docs/specs/push-notificacoes.md`.
Agenda do alarme: **testada pelo usuário com a central real — funcionou.** Teste de 8 câmeras
ao vivo: **pendente, no local**.

## 21. Como ficou
- **Detector** (`avisos.py`): só nas câmeras marcadas; entrou = pessoa em 2 de 3 inferências;
  foto = melhor quadro dos primeiros 2 s (nº de pessoas → área × nitidez), recorte da união das
  caixas (várias pessoas, todas na foto); saiu = 15 s sem pessoa, confirmada após 30 s sem volta
  (**uma saída por visita**: antes eram 8 saídas para 3 avisos); teto 6 avisos/câmera/10 min.
- **Gateway** (`avisos.ts`, `push.ts`): lê a central **só quando há visita** (cache 60 s, sem
  timer) e avisa se ARMADO; Web Push próprio (`node:crypto`, RFC 8291 + VAPID) — **a cifra bate
  byte a byte com o vetor de teste da RFC 8291**; saída troca a mesma notificação em silêncio.
- **Painel/PWA**: "avisos" ao lado de "agenda": ativar neste aparelho, testar, desativar; chips
  grandes com as câmeras (toque salva); orientações para iPhone sem instalar, sem https e
  bloqueado. Tocar no aviso abre a câmera ao vivo com a foto do evento no topo. Pacote do painel
  76,6 → 79,7 KB (brotli, com agenda + avisos).

## 22. Testes e custo
- Unitários: gateway 5/5 (agenda + cifra RFC + JWT VAPID), detector 4/4 (visita simples, sai e
  volta = mesma visita, quadro falso não avisa, teto).
- 8 gravações (dia/noite, 4 canais): 0–22 avisos/h por câmera (rua com loja aberta = 22/h; com
  alarme armado a rua fica vazia); fotos 10–54 KB, nítidas e enquadradas; custo **≤ 0,043 ms por
  inferência** incluindo a foto (a inferência custa ~14 ms).
- **Ponta a ponta** com serviço de push falso local (HTTPS, chaves de um "aparelho" de teste):
  teste chegou e decifrou (209 bytes); pessoa real no canal 1 → "Pessoa em Canal 1 · 2 pessoas ·
  16:25" + foto 42 KB servida pelo gateway → 51 s depois a mesma notificação em silêncio "…
  ficou 4 s". Flags de teste e aparelho falso removidos depois.
- A/B ao vivo intercalado, 4 câmeras avisando × nenhuma: detector 3,2/3,2% × 3,3/2,9%,
  221–224 MB nos dois, gateway igual — **sem custo mensurável**.
- Falta: o usuário ativar no próprio celular (Android Chrome, ou iPhone com o Zelo na Tela de
  Início, pelo https do Tailscale) e conferir um aviso real com o alarme armado.

## 23. Avisos de veículos (pessoas, veículos, ambos ou nenhum)

Mesmo padrão dos avisos de pessoa, por câmera e por grupo. Painel: uma linha por câmera com
**Pessoas** e **Veículos** (ícones, alvos de 36 px; no PC a lista fica em ~450 px de largura).
Texto: "Veículo em Canal 3 · 1 carro, 1 moto · 18:42". Id da visita `<câmera>-<p|v>-<ms>`.
Formato antigo da seleção (lista de câmeras) migra para "pessoas".

**Veículo estacionado não avisa.** Iterações medidas nas 7 gravações (dia/noite, 4 canais):
1. Presença simples: a caminhonete parada da loja ficaria "presente" sempre → nenhum carro
   novo avisaria. Rejeitado no desenho.
2. Trilhas por sobreposição + "parado há 60 s" + aquecimento de 10 s: 12/12 fotos eram veículos
   reais, mas no teste ponta a ponta um carro parado que sumiu atrás de uma Kombi voltou como
   "novo" e entrou na contagem ("3 carros").
3. **Exigir movimento** (o centro andou ≥ 4% do quadro): parado nunca "chega", nem se sumir e
   voltar. Mas um carro passando na frente de parados mudava a caixa deles ("3 carros" de novo).
4. Tratar mudança brusca de tamanho como oclusão: **rejeitado** — à noite o farol muda a caixa
   e escondia carros reais (canal 2: 3 → 1 aviso). Perda de precisão.
5. **Final**: quem ficou quieto 8 s vira estacionado de vez (imune a ser tapado depois); nos
   primeiros 10 s após ligar, quem já estava só conta se andar ≥ 12%. Resultado: canal 2 à
   noite voltou a 3 carros reais; todas as fotos conferidas são veículos em movimento
   (caminhonete da loja, carro parado do canal 1 e van do canal 4 não avisam). Único resto: no
   início de uma gravação (= ligar o sistema com trânsito passando) a contagem pode sobrar.

Avisos/h de veículo (com a loja aberta; com alarme armado é bem menos): canal 1 37/h e canal 2
30/h (rua), loja 20/h (carros na rua vistos pela porta), canal 4 0/h; noite 21/h. Teto de 6 por
câmera e grupo a cada 10 min. Custo dos dois grupos: **≤ 0,19 ms por inferência** (a inferência
custa ~14 ms). Testes: detector 12/12 (inclui estacionado desde o início, tapado e reaparecendo,
tapado por quem passa, carro chegando com outro parado, carro que estaciona, carro passando na
frente); gateway 7/7 (inclui texto "1 carro, 1 moto" e formato do id).
Ponta a ponta (serviço falso + pessoa e carros reais no canal 1/2): "Veículo em Canal 2 · 1
carro" e "Veículo em Canal 1 · 3 carros" com foto. ⚠ Nesse teste, com a flag de teste ligada,
**4 avisos de teste chegaram ao iPhone do usuário** (17:36–17:37), já inscrito; às 17:39 a
inscrição dele saiu (desativado no aparelho ou invalidada) — reativar no iPhone se quiser.
A/B ao vivo intercalado (18h, pessoas + veículos nas 4 câmeras × nenhuma): detector 7,6/8,1%
× 7,8/8,0%, 355–361 MB nos dois, gateway igual — **sem custo mensurável**.

## 24. Noite de 10/10: "Sempre", painel compacto e pessoa no fundo do corredor (canal 4)

- **Sempre por câmera** (avisos): marcado, a câmera avisa também com o alarme desarmado (o
  gateway nem consulta a central); sem ele, só armado. Teste no gateway (8/8). Motivo do
  "não recebo push" do usuário: alarme DESARMADO — por regra; iPhone inscrito e recebendo.
- **Painel compacto** (pedido: "apertado no celular"): botão **ocultar/controles** no topo.
  Ocultos: só logo, Câmera/Todas ao vivo, ARMADO/DESARMADO e conexão; somem seletor de
  modelo, agenda, avisos, chaves e as linhas de métricas/chaves dos quadros. Escolha guardada
  por aparelho; celular começa oculto, PC visível. Custo zero (menos coisa desenhada).
- **Canal 4, pessoa no fundo do corredor à noite** (print 18:40:46): ~40×100 px em IR, o 26s
  dava 0,10–0,44 (quase sempre abaixo de 0,35). Trechos do DVR 18:32–18:38 e 18:39–18:43.
  Zoom no fundo do corredor (x 0,30–0,80, y 0–0,50, 2× maior): pessoa em **285 de 980**
  detecções contra **11** sem zoom; noite: 11 + 5 eventos novos, conferidos — a pessoa real.
  Um falso (caixa enorme no telhado) → zoom descarta objeto > 25% do recorte. De dia: o homem
  do corredor em mais quadros; um pilar de tijolo fixo virou "pessoa" → `ZELO_IGNORAR_4`.
  Zoom em IR é **por câmera** (`ZELO_ZOOM_IR=4`): no canal 1 o zoom à noite via poste.
- A/B do zoom do canal 4 (noite, intercalado): detector 8,5/8,9% × 9,5/8,0% (média igual),
  364–368 MB, GPU 6% nos dois, quadros/s iguais — sem custo mensurável. `.env` anterior em
  `.env.backup-2026-10-10c`.

---

# Noite de 10/10: avisos por objeto e zonas — branch `feat/zonas`

Rollback: `backup/2026-10-10-antes-zonas`. Spec: `docs/specs/zonas.md`.
Linha de base antes de mexer (19:29, noite, Auto, avisos nas 5 câmeras, zoom no canal 4):
parado detector 10,9% / 374 MB, gateway 0,2% / 67 MB, GPU 7%; 4 ao vivo 9,8% / 374 MB.

## 25. Avisos por objeto (na hora, sem repetir parado, teto maior)
- Cada pessoa/veículo é uma trilha; aviso quando se confirma (~0,4 s), com a foto daquele
  quadro; parado não repete; vários no mesmo instante = um aviso. Teto 6 → **60** por câmera e
  grupo a cada 10 min (pedido do usuário).
- Primeira versão **inflava** os avisos (canal 1 de dia: 40–49 de veículo em 8 min). Diagnóstico
  trilha a trilha: o mesmo carro virava 2–3 trilhas — surge pequeno no fundo e cresce rápido,
  some atrás da placa, sai cortado pela borda. Correções medidas:
  1. associação pela posição **prevista** pela velocidade (estilo SORT) + tolerância de tamanho
     4× para veículo; 2. **rajada**: objeto novo do mesmo grupo até 5 s (veículo) / 3 s (pessoa)
     depois de um aviso entra nele (sem push novo). Canal 1 dia: 49 → **22** avisos de veículo
     (os 22 conferidos: veículos diferentes); canal 2: 40 → 29; canal 1 15h: 28 → 16.
- Foto: o aviso sai na hora (às vezes o carro ainda está atrás da placa); na saída a mesma
  notificação é trocada em silêncio pela **melhor foto da visita** (objeto maior/mais perto).
- Testes do detector: 23/23 (inclui carro rápido = 1 aviso, carro atrás da placa = 1 aviso,
  rajada, estacionado tapado, pessoas entrando juntas, teto, melhor foto na saída).

## 26. Zonas de invasão e campainha
- Desenho por pontos na tela da câmera (PC e celular, testado nos dois tamanhos): Invasão
  vermelha, Campainha âmbar, desfazer, Salvar, apagar, cancelar. Desenhadas no próprio canvas.
- Detector: **pés** dentro do polígono por 2 inferências → alerta (Frigate/Intel fazem igual);
  parada dentro não repete; saiu e voltou alerta de novo após 60 s; a zona descansa 60 s.
  Foto de perto. Zonas valem sempre (independem do alarme e dos avisos).
- Gravações, com zonas de teste: invasão no fundo do corredor do canal 4 à noite alertou
  1,0–1,4 s após o início (~0,4 s depois de a pessoa aparecer) e de novo a cada nova entrada;
  campainha na calçada do canal 1 alertou nas passagens pela porta. Custo de avisos + zonas:
  **0,08–0,29 ms por inferência** (a inferência custa ~14 ms).
- Alerta: push "🚨 INVASÃO — Canal 4" / "🔔 Campainha — Canal 1" com foto + painel aberto toca
  **sirene ou campainha** (WebAudio, sem arquivo) e mostra a foto. Som personalizado com o app
  fechado **não existe em web push** (pesquisado): som padrão do aparelho; no Android, vibração
  própria e invasão fica na tela até tocar.
- Testes do gateway: 9/9 (inclui zona alerta mesmo desarmado, push com o tipo, foto salva).

---

# Noite de 10/10, 21h–22h30: zona liga/desliga, testes, teto de avisos e o erro do zoom

Continuação da `feat/zonas` (outra sessão, pelo handoff). Linha de base antes de mexer:
`medicoes/2026-10-10_2105_antes-zona-ligar`.

## 27. Ligar/desligar cada zona e botões de teste
- Barra **Zonas** na tela da câmera: cada zona salva tem uma chave (ligada/desligada) — de dia
  só a campainha, de noite a invasão também, sem apagar o desenho. Desligada aparece
  **tracejada** e o gateway nem a manda ao detector (custo zero). Vale para todos os painéis.
- **testar campainha / testar invasão**: alerta de verdade marcado "TESTE" — push aos
  celulares inscritos com a **foto de agora** recortada na zona (contorno desenhado) + banner
  e sirene/campainha nos painéis abertos. Do toque ao alerta: **17–62 ms**. Sem stream aberto
  (DVR fora do ar) usa a última foto guardada, em 4 s. Toque duplo não repete.
- Testado ponta a ponta com o serviço de push falso local (o aparelho real não recebeu
  nada): zona desliga/liga mantendo os pontos; os dois testes chegam com título, tipo, foto;
  no navegador em PC e em 375 px. Testes: gateway 10/10; detector 26 (avisos) + 10 + 4.

## 28. Erro achado: a caixa do zoom saía no lugar errado (desde 10/10 de manhã)
- `camera._com_zoom` convertia as caixas do zoom para o quadro inteiro **duas vezes** (ao
  guardar e ao juntar). No painel, nos avisos e nas zonas a caixa do zoom saía deslocada e
  com metade do tamanho. As avaliações em gravação não mostravam: os scripts convertiam uma
  vez só. Por isso "nas gravações o zoom acha a pessoa" e ao vivo "a segunda pessoa não
  aparece".
- Peso no canal 4 à noite (`dvr-c4duas`, 21 min): **62% das caixas de pessoa vêm só do zoom**
  (209 de 335); inferências com 2+ pessoas: 0 sem o zoom, 9 com ele no lugar certo.
- Corrigido (uma conversão só) e coberto por `tests/test_zoom.py` (4 testes, sem modelo).
  Falta conferir ao vivo com gente no fundo do corredor.

## 29. Canal 4, pessoa fraca que anda (`ZELO_ANDANDO`)
- Reavaliado com a classe do runtime sobre as detecções guardadas de 12 gravações: canal 4
  de dia +8 caixas (3 episódios, pessoas reais meio escondidas no portão), `c4duas` +2;
  **zero** nas outras 10. Ganho pequeno: o que faltava ao vivo era o erro do zoom (item 28).
- "Tolerar uma inferência perdida" (ideia do handoff): **rejeitado** — canal 4 de dia +3
  caixas, à noite −1, e um episódio a mais no canal 1 à noite. Fica o parâmetro, em 0.
- A/B ao vivo ligado × desligado: item 32 (sem diferença mensurável). Fica **desligado**.

## 30. Teto de avisos com 4 câmeras e 8 zonas (pedido das 21h30)
Pior caso sintético: 4 câmeras, pessoas + veículos marcados, invasão e campainha ligadas em
todas, 6 pessoas e 2 carros atravessando cada câmera sem parar, 30 min simulados.
- **Teto das regras: 104 avisos por minuto** = 48 de pessoa/veículo (60 por câmera e grupo a
  cada 10 min) + 48 trocas silenciosas na saída + 8 alertas de zona (1 por zona por minuto).
- Detector no teto: 0,75 ms por inferência, fotos incluídas = **1,5% de um núcleo** para as 4
  câmeras. Num dia normal (gravações): 0,02–0,11 ms.
- Gateway no teto, ponta a ponta com cifra, VAPID e HTTPS: **2,2% de um núcleo**, entrega em
  17 ms (pior 21 ms). A 600 por minuto (quase 6× o teto): 8%, 17 ms, nenhuma falha.
- Só a CPU do gateway por aviso: 4,7 → **3,6 ms** (token VAPID reaproveitado por 1 h, como o
  RFC 8292 permite; lista de fotos em memória em vez de listar a pasta a cada aviso).
- Limites de fora: FCM aceita 240 por minuto e 5.000 por hora por aparelho; a Apple não
  publica o do web push. O teto do Zelo fica abaixo do FCM.
- Alerta de zona nas gravações: sai **0,2 s** (uma inferência) depois de os pés entrarem.

O teste de carga achou três coisas, corrigidas e medidas:
1. **Fila pelo mesmo caminho**: quem vinha atrás herdava a trilha parada de quem já tinha
   passado e não era avisado (com fila contínua, os avisos de pessoa paravam aos 45 s).
   A associação agora mede a sobreposição com a caixa **prevista** (como o SORT). Nas 12
   gravações: +2 pessoas e +5 veículos avisados, todos conferidos a olho e reais (motoqueiro
   atrás de carro, caminhonete, carro rápido à noite, moto passando pelas estacionadas);
   nenhum aviso a menos nem repetido.
2. **Segunda pessoa durante o descanso da zona** ficava marcada "já alertada" e nunca
   alertava. Agora, se ainda estiver dentro quando os 60 s acabarem, alerta.
3. **Foto de perto**: recorte de pessoa ao longe tem ~100×250 pixels. É ampliado no detector
   (cúbica, até 3×), com máscara de nitidez e JPEG 90: 2–4 ms, só no instante do alerta.
   O limite é a câmera (720p): mais que isso, só trocando a câmera ou o stream.

## 31. Desempenho antes × depois (mesma noite, 3 min por fase)

| | parado | 4 ao vivo |
|---|---|---|
| detector CPU, antes (21h05) | 5,4% | 9,3% |
| detector CPU, depois (21h50) | 4,0% | 6,0% |
| GPU do detector | 3% → 3% | 3% → 3% |
| quadros/s por câmera | — | 11,3–11,6 → 11,2–11,8 |

RAM: depois 343 MB (detector) e 57 MB (gateway), processo recém-iniciado. O "antes" das
21h05 marcava 112 e 23 MB porque o processo antigo estava com a memória recolhida pelo
Windows; a comparação justa é com a medição das 20h14, também recém-iniciada: 376 e 55 MB.
Horários diferentes: serve para dizer que **não piorou**, não que melhorou.

## 32. A/B intercalado: `ZELO_ANDANDO=4` × desligado (22h, 3 min por fase)

| fase | detector CPU | RAM | GPU | máquina |
|---|---|---|---|---|
| 1 desligado | 3,7% | 340 MB | 2% | 16% |
| 2 ligado no canal 4 | 5,4% | 353 MB | 9% | 19% |
| 3 desligado | 5,3% | 353 MB | 10% | 19% |
| 4 ligado no canal 4 | 4,7% | 350 MB | 6% | 17% |

Média: desligado 4,5% / GPU 6%; ligado 5,05% / GPU 7,5%. A diferença entre duas fases
**iguais** (3,7 × 5,3) é maior que a diferença entre ligado e desligado: sem custo mensurável
(o movimento na rua pesa mais que a regra). Rede e quadros/s iguais nas quatro fases.
Decisão: **fica desligado** — não pelo custo, pelo ganho pequeno; reavaliar depois de ver o
canal 4 ao vivo com o zoom corrigido. Medições em `medicoes/2026-10-10_2157_ab-andando`.

## 33. Avisos falsos no canal 4 entre 22h05 e 22h26 (e o que foi feito)
- **O que aconteceu:** 30 avisos "Pessoa em Canal 4" sem ninguém (fotos: beira do telhado,
  quina do muro, cano) e 2 "Pessoa em Canal 3" (canto de baixo, prateleira, 21h40 e 22h25).
  Foram ao celular do usuário, menos o das 21h40: nessa hora o push estava apontado para o
  serviço falso do teste (21h13–21h57) — erro meu, ficou tempo demais.
- **Causa 1, medida:** o zoom do canal 4 em IR vê a beira do telhado como "PESSOA" do tamanho
  do recorte inteiro (0,35–0,80, piscando). Já acontecia (avisos das 19h18 e 19h28, com a
  foto no lugar errado por causa do item 28). A área (22% do recorte) passava por pouco no
  limite de 25%. **Novo limite: caixa do zoom com mais de 80% da altura do recorte sai**
  (`zoom._MAX_ALTURA`). Em 7 gravações tira 24 caixas, todas no telhado do canal 4 à noite
  (conferidas), e mantém as outras 1.549 caixas de pessoa do zoom.
- **Causa 2, provável:** cada reinício da pilha (5 no A/B do item 32, mais os meus) avisa de
  novo o que já está na tela. Sem reinício e sem carga, 150 s de observação do canal 4 com o
  pipeline do runtime: nenhuma caixa de pessoa.
- **Não fechado:** os avisos das 22h24–22h26 têm a foto mais à direita (telhado + cano), fora
  do recorte do zoom, e não se repetiram na observação. Pode ser bicho no telhado ou inseto
  perto do infravermelho. Para pegar na próxima: o log do gateway agora traz a **caixa** de
  cada aviso (`caixa=x,y,w,h`), pronta para o `ZELO_IGNORAR_<canal>`.
- `ZELO_IGNORAR_4` estava em coordenadas do erro do zoom (0,56;0;0,048;0,207); passou para as
  certas (0,52;0;0,096;0,414) no `.env`.
- O rastreio novo (item 30) **não** é a causa: nas 3 gravações do canal 4 à noite dá os
  mesmos 4 avisos de pessoa que o antigo, e um falso parado que pisca dá o mesmo número de
  avisos nos dois (simulado, 3 sementes).

## Como desfazer
- Tudo desta noite: `git checkout backup/2026-10-10-antes-zonas`.
- Só este bloco (21h–22h30): `git revert` do commit "Adiciona liga/desliga de zona…" ou
  voltar para a tag `backup/2026-10-10-zonas-teste-teto`.
- As zonas desenhadas ficam em `.zelo-estado.json` (fora do git) e não são tocadas.
