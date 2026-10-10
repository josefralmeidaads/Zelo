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
