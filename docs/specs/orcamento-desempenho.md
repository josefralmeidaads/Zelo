# Orçamento de desempenho do Zelo

Premissa: **ultra leve, ultra performático, ultra preciso.** Toda mudança mantém ou
melhora estes números, ou entra com um limite explícito e desligável. Método: skill
`zelo-desempenho` (linha de base → A/B intercalado → eventos em gravações → decidir).

Máquina: i5-1235U, Iris Xe, 8 GB, Windows 11. 4 câmeras do DVR (+1 clone de teste),
detecção em até 4 câmeras a 5 det/s, ao vivo ~12 fps do substream.

## Linha de base (10/10/2026, 14h, dia, modo 26s, `medicoes/2026-10-10_1400_antes`)

| métrica | parado (painéis fechados) | 4 ao vivo |
|---|---|---|
| CPU do detector | 6,3% | 6,9% |
| RAM do detector | 298 MB | 300 MB |
| CPU / RAM do gateway | 0,1% / 57 MB | 0,1% / 56 MB |
| GPU do detector | 3% | 3% |
| rede do Tailscale (vídeo do site) | 3,45 Mbps | 3,39 Mbps |
| entregue ao painel | — | 6,96 Mbps; 7–12 quadros/s por câmera |
| inferência por câmera | — | 14,6–26,9 ms (canal 1 com zoom) |

A CPU da máquina inteira (20–31%) inclui a sessão do Claude e não serve de critério.

## Limites (não ultrapassar sem decisão explícita do usuário)

| recurso | limite |
|---|---|
| detecção | **4 câmeras × 5 det/s** (teto; 5ª câmera entra em rodízio) |
| detector parado | CPU ≤ 8%, RAM ≤ 320 MB (modo 26s, de dia) |
| detector, cada câmera ao vivo a mais | ≤ +0,3 pt de CPU, ≤ +15 MB |
| gateway | CPU ≤ 0,5%, RAM ≤ 70 MB; **nenhum timer de varredura** (só eventos/timers até o próximo compromisso). Exceções com limite (11–12/10): cão de guarda do detector (1 conferência a cada 15 s no gateway, 1 sinal de vida a cada 5 s do detector); vigia do alarme (1 leitura a cada 10 s com painel visível, 30 s só para o push, **parada sem interessado**, desligável com `ZELO_ALARME_VIGIA_S=0`/`_FUNDO_S=0`) e pulso do WebSocket (1 ping por painel a cada 30 s) |
| painel (Edge enxuto) | sem animação contínua, sem blur; JS inicial ≤ 100 KB (brotli) |
| rede do site (relay) | só o que alguém usa: 1 stream por câmera detectando + substream de quem está ao vivo |
| recurso novo parado | custo ~0 (sem polling, sem conexão aberta, sem thread acordando) |

## Rejeitados (medido; não tentar de novo sem fato novo)

Decode na GPU (d3d12va, d3d11va, dxva2; qsv não abre), swscale numa passada,
`skip_frame` NONREF (DVR só manda quadros-referência), DVR a 15 fps (−0,6 pt só),
26n INT8 640×384 (perde veículos), limiar 0,25 e CLAHE à noite, 10 det/s,
zoom em câmera em IR (falsos positivos), tolerar uma inferência perdida na pessoa fraca
que anda (`estabiliza.FALHAS=1`: sem ganho no canal 4, um episódio a mais no canal 1),
pular o filtro de laço do H.265 (`skip_loop_filter=all`: decode −15%, mas 4–6% das caixas
mudam), mediana da confiança da trilha como limiar de aviso (perde gente andando), calar no
reinício quem já está parado na cena (cala pessoa de verdade), push por HTTP/2 (a Apple
responde 403 BadJwtToken ao mesmo token que aceita por HTTP/1.1).

- **Divisão justa entre câmeras em rede fraca** (12/10, `fluxo.ts`): menos quadros em todos
  os casos (4 câmeras em 1 Mbps: 9,4 → 4,0 q/s), sem diminuir o maior intervalo sem imagem.
  **Alvo de atraso de 500/350 ms no H.264:** paradas de ~2 s em 3 Mbps. **H.264 padrão no
  PC:** Edge +30 MB, CPU dentro do ruído.
- **Baixar a qualidade do JPEG para a rede móvel** (11/10): q40 só tira 35% dos bytes e
  q30, 46%; o H.264 que o DVR já manda é 10 vezes menor e sem recompressão.
- **Segurar o vídeo pelo tempo do quadro mais antigo sem confirmação** e **janela pela
  velocidade de entrega** (11/10, `fluxo.ts`): a primeira deixava 17 s de fila em 1 Mbps; a
  segunda deixava câmeras sem vídeo em rede boa. Ficou a janela ajustada pelo atraso.
- **Pessoa de confiança média só entra com movimento na caixa** (11/10, contra falso fixo
  como o telhado do canal 4): em 14 gravações esconderia 16 pessoas de verdade paradas
  (limiar 10%) ou 5 (limiar 2%, que já deixa o telhado passar). Fica `ZELO_IGNORAR_<canal>`.
- **Contar as inferências adiantadas (borda da zona) no aviso comum** (12/10): duas vistas a
  66 ms confirmam o que pisca — +2 avisos de "pessoa" em 8 min no canal 1, os dois de
  motorista dentro de carro. E **deixá-las mexer na memória da histerese**: −3 avisos de
  veículo em 78. Ficaram sem deixar rastro.
- **Carregar só o 26s quando o modo já começa nele** (12/10): carregar os dois e liberar o
  26n custa 5–6 MB a mais que carregar só o 26s (229–230 contra 223–225 MB): não paga o risco
  de a 1ª inferência esperar a carga.
- **Não decodificar o substream de quem só assiste em H.264** (12/10): 0,65% de um núcleo por
  câmera; mexe na foto de fechar o ao vivo e na entrada de um painel em JPEG. Fica para
  quando houver mais de 8 câmeras.
- **Portão de movimento por lente na Garagem** (13/10, noite, `scripts/bateria/avalia_lentes.py`):
  −21% de inferências de lente (1.854 → 1.456 em 15 min, ~0,44/s, <1% da GPU), mas 3 pessoas reais
  ficaram até 2 s sem caixa (a lente "parada" não via quem estava quieto e passou do limiar).
- **Descer do 26s ao híbrido por RAM** (até 13/10): o híbrido não poupa RAM em relação ao 26s
  (carrega o 26n e mantém o 26s por até 10 min). Só a RAM crítica (< 300 MB) troca, direto ao 26n.
- **Confirmar em 66 ms também o aviso comum** e **acordar no movimento a cada pausa**
  (`ZELO_RAPIDO`, 11/10): o primeiro atrasava o aviso, o segundo somava 23% de inferências no
  canal 4. Ficaram só para pés na zona e cena parada há ~1 s.

## Adotado em 15/10, manhã (detalhes em `docs/relatorio-2026-10-15-zonas-todas.md`)

- Push sempre pronto (`ZELO_PUSH_QUENTE=1`): uma conexão por aparelho de cada serviço, reaberta ao
  fechar. 2 aparelhos: 0 de 16 pushes pagando a abertura (eram 6 a ~420 ms). Custo: uma conexão
  segura a cada ~10 min por aparelho; nenhum timer.
- Medido e não adotado: sonda RTSP de 30/100 ms (a 1ª imagem não muda: 0,5–0,9 s é a rede).

## Adotado em 15/10, madrugada (detalhes em `docs/relatorio-2026-10-14-noite.md`)

- OpenCV com 1 thread (`ZELO_CV_THREADS=1`): pré da inferência 1,82 → 0,65 ms de CPU, ao vivo das
  Xiongmai 2,34 → 1,69 ms (microbenchmark intercalado); processo 121,5 → 98,7% de um núcleo parado.
- Medidor de CPU por etapa (`ZELO_PERFIL`, desligado). Maiores custos: decodificar o 720p do DVR a
  30 q/s e a inferência (~15 ms de CPU por chamada, proporcional ao tempo da GPU: espera do driver).
- Medido e não recomendado: substream do DVR com quadro-chave a cada 4 s (−13% de dados, mesma
  fluidez no 4G médio). Sem ganho: inferência assíncrona e `GPU_HOST_TASK_PRIORITY=LOW`.

## Adotado em 14/10, noite (8 câmeras; detalhes em `docs/relatorio-2026-10-14-oito-cameras.md`)

- Econômico das câmeras recodificadas (HEVC): quadro-chave a cada 6 s (`ZELO_ECON_CHAVE_S`, era 2) e
  pedido de quadro-chave quando o gateway descarta um pacote (`ZELO_CHAVE_NA_PERDA`, ≤ 1/s por câmera).
  4G de 3 Mbps com 8 câmeras: 11,4 → 13,2 quadros/s, atraso p95 1.002 → 606 ms, 2,1 → 1,8 Mbps.
  CPU, RAM, avisos e as outras redes iguais (A/B intercalado, 2 rodadas).

## Adotado em 14/10, tarde (medido; detalhes em `docs/relatorio-2026-10-14-rodada.md`)

- Ponte do ao vivo (`ZELO_PONTE_S=5`, 0 desliga): abrir canal do DVR que detecta 0,73 → 0,01–0,04 s
  (PC) e 0,84 → 0,12 s (4G econômico), A/B intercalado com 60 ms até o DVR. Custo: 3 ms por quadro,
  ~10 quadros por abertura; em regime igual ao commit (microbenchmark intercalado do `on_frame`).
- Painel: o "longe" de cada conexão não apaga a "perda" lembrada (iPhone com "Normal" à mão reabria
  no JPEG perdendo 78–87% por ~3 s). Custo zero.
- Rejeitado: JPEG com Huffman otimizado (−1,5% a −3,2% de bytes, 2–2,4× o tempo) e progressivo
  (−3% a −6%, 3,5–5,6× o tempo), mesmos pixels.

## Adotado em 13/10, noite (medido; detalhes em `docs/relatorio-2026-10-13-rede-movel.md`)

- Câmera HEVC recodificada em H.264 para o econômico: 5,24 → 1,76 Mbps com 7 câmeras; CPU do
  detector igual no A/B intercalado (117,6 × 116,8% e 88,5 × 88,4% de um núcleo); parado = 0.
- Modo do ao vivo pelo caminho medido (perda em 2,5–5 s, distância ao conectar): no 4G de 3 Mbps
  2,9 → 13,8 quadros/s e atraso 1.790 → 158 ms. Custo: 7 pings por conexão e uma conta por segundo.
- Não feito: HEVC direto ao navegador (WebCodecs do iPhone incerto); JPEG "leve" por painel (o
  H.264 resolve com 10× menos dados).

## Adotado em 11/10 (medido; detalhes em `docs/relatorio-2026-10-11.md`)

| mudança | antes | depois |
|---|---|---|
| YUV → BGR com 1 thread (`camera._bgr`) | 4,2 ms de CPU | 0,8 ms, mesmos pixels |
| `GPU_QUEUE_THROTTLE=LOW` (`model._ov_config`) | 26s: 15,6 ms de CPU por inferência | 6,2 ms, +0,9 ms de latência, mesmas caixas |
| Auto sobe para o 26s com 850 MB livres (era 1200) | de dia ficava no 26n | 26s; CPU igual, GPU parada 0 → 6% |

| painel: canvas em software | Edge, 4 ao vivo: 620–790 MB | 255–261 MB, CPU igual ou menor |
| push por HTTP/1.1 com conexão mantida e aquecida | Apple: 589 ms por aviso espaçado | 195 ms (213 ms no primeiro, com a dica) |

| `ZELO_RAPIDO` (câmera que avisa) | alerta de zona espera até 400 ms | 100–133 ms antes; +0,21% de um núcleo por câmera parada, +1,5% de inferências |
| vigia do alarme (`vigia.ts`) | estado só ao abrir o painel ou clicar | sozinho em até 10 s (painel) / 30 s (push); 244 ms e ≤ 10 ms de CPU por leitura; gateway 0,0–0,2% |
| ao vivo econômico no celular (H.264 do DVR) | ~1.980 kbps por câmera em JPEG | ~194 kbps; 8 câmeras em 3 Mbps: 1,7 q/s e 12,9 s de atraso → 15,7 q/s e 83 ms |
| controle de atraso por painel (`fluxo.ts`) | atraso de 4–19 s em rede lenta; alerta no painel junto | atraso preso em 0,25–0,45 s (JPEG); rede boa: nada descartado |
| reconexão de stream | espera crescia a cada queda (até 15 s) | 0,3 s para quem vinha funcionando |
| abrir o stream do DVR (`ZELO_RTSP_SONDA_MS=200`) | ao vivo 3,1–3,7 s; detecção 1,2–1,35 s | 0,7–0,9 s; 0,7 s |
| entrar no ao vivo H.264 (quadro-chave guardado, fotos depois) | 3 Mbps: 1,6 s até a 1ª imagem | 0,29 s |
| atalho sem turbo (`build-se-mudou.mjs`) | turbo ~1 s para conferir o cache (e bloqueado pelo Windows desde 15h04) | 0,09 s quando nada mudou |

## Adotado em 12/10, manhã (medido; detalhes em `docs/relatorio-2026-10-12-ultra.md`)

| mudança | antes | depois |
|---|---|---|
| alerta de zona na 1ª inferência com os pés dentro + ritmo rápido na borda (`ZELO_ZONA_CEDO`) | 2 inferências dentro; quem cruzava depressa ou estava colado na câmera podia não alertar | nenhum alerta perdido em 3 desenhos de zona, 44 → 49 alertas (os 5 a mais são gente de verdade), os mesmos 67–285 ms antes em média; avisos comuns iguais (140 e 255); **+0,3% a +2,6% de inferências**, zero com a cena sem ninguém junto de zona |
| foto de perto (`ZELO_FOTO_PERTO`, até 3 por visita) | a foto do aviso era a do 1º instante até a pessoa sair | trocada enquanto ela se aproxima; 2–4 ms por foto, nenhum push a mais |
| criação de InferRequest sem ninguém inferindo (`model._Passagem`) | detector travava em 4 de 25 partidas no modo 26s (Python inteiro congelado) | 0 em 80 partidas e 120 trocas de modelo; 1,2 µs por inferência |

Limites desta rodada: no máximo 8 inferências a mais por aproximação (`camera.RAJADA_MAX`),
só para zona que pode alertar (zona descansando não acelera); 1 confirmação a cada 0,4 s por
câmera (como antes); 3 fotos de perto por visita com 0,8 s entre elas.

Ao vivo, com a cena parada, os dois primeiros não aparecem (o portão de movimento quase não
infere); valem quando há movimento. Teste de carga com vídeo de verdade:
`ZELO_ARQUIVO_<n>` + `ZELO_DADOS` sobem uma segunda pilha sem tocar na de produção.

## Avisos e zonas no teto (10/10, noite)

104 avisos por minuto é o máximo que as regras deixam passar com 4 câmeras e 8 zonas. Nesse
ritmo: detector +1,5% de um núcleo, gateway 2,2% de um núcleo. Num dia normal: 0,02–0,11 ms
por inferência. Detalhes: `docs/specs/zonas.md`.

## Adotado em 15/10, tarde (etapa final; detalhes em `docs/relatorio-2026-10-15-etapa-final.md`)

| mudança | antes | depois |
|---|---|---|
| compasso do ao vivo (pts, `lib/compasso.ts`) | quadros pintados aos pares: canal 1 p5/p95 7/127 ms; 17–21 travadas em 30 s com 8 ao vivo | 59/71 ms; 0–6 travadas; espera mediana 18–82 ms (DVR, Chácara), até 180 ms (Xiongmai), teto 250 ms |
| inferência em thread própria (`ZELO_DETECCAO_A_PARTE`) | Garagem econômico 3,8–4,5 q/s; 50–119 travadas na chegada (pilha, 8 câmeras) | 12,2 q/s; 1–3 travadas; GPU 28 → 20%; avisos iguais |
| escada do vídeo sem RAM/latência | 12–13 q/s com RAM livre < 350 MB (comum com o app do Claude aberto) | só CPU > 85% ou perda > 25% descem |
| carro miúdo (`ZELO_MIUDO`) | objeto do canal 2 = CARRO 30–53% | some (79 caixas em 22 gravações, 0 veículo de verdade) |

Rejeitados (medidos em 15/10): ACK a cada segmento no socket RTSP (colados 15–22% → 11%, p90 igual);
JPEG com Huffman otimizado nas fotos dos avisos (−14% de bytes por +4 ms no caminho do alerta).
Rejeitado (15/10, 17h, replay de 6 min nos mesmos dados): folga maior no compasso (janela 10 s/99%, memória de
solavanco por câmera, teto 300–450 ms): travadas 16 → 12–14 em 6 min com +30 a +56 ms de espera mediana. As
pausas que sobram são quadros atrasados 250–800 ms no caminho câmera → internet do local (Chácara: metade).


## Rejeitado em 16/10 (PC do Zelo; detalhes em `docs/relatorio-2026-10-16-otimizacao.md`)

- **JPEG do ao vivo pelo `ImageDecoder` (WebCodecs) em vez de `Blob` + `createImageBitmap`:** a página
  gasta menos (294 → 193 ms/s), mas o Edge inteiro gasta o mesmo (119,5 × 123,6% de um núcleo) e a RAM
  privada dele sobe de ~297 para 639–1.269 MB (8 câmeras × 15 q/s, 5 rodadas intercaladas,
  `painel-cpu.mjs --painel`). O trabalho só muda de processo. Medir sempre a CPU de todos os processos
  do navegador, não só as métricas da página.
- **Lote 2 na Garagem (as duas lentes numa inferência):** saídas idênticas e CPU por par 11,9 → 6,9 ms, mas
  RAM +306 MB (a máquina vive com 450–850 MB livres). Rever só com mais RAM.

## Adotado em 16/10 (PC do Zelo; detalhes em `docs/relatorio-2026-10-16-otimizacao.md`)

| mudança | antes | depois | custo / limite |
|---|---|---|---|
| caixa que anda (`ZELO_CAIXA_ANDA`, vx/vy + `bts`, painel anda até 0,4 s) | caixa perde o veículo (IoU < 0,5) canal 1 45%, canal 2 35% | 13% / 15% | ~0; velocidade > 2 quadros/s descartada |
| 10 det/s com veículo andando (`ZELO_DETECT_RAPIDO=1,2`) | 13% / 15% | 7,8% / 7,1% | +50–62% de inferências só nessas câmeras; trava com inferência média > 60 ms |
| Windows: OneDrive, Bixby, Copilot, Edge/Firefox fora do boot | Explorer 16–22% de um núcleo | 0,3% | ~24% de um núcleo e ~150 MB livres fora do Zelo |

Medido e pendente de decisão do dono: **DVR a 15 q/s** (detector −23 pontos de um núcleo com as câmeras
fechadas, −28 com 8 ao vivo; zona rápida 66 → 133 ms). Testes pesados só à noite: de dia derrubam a
produção (limite de energia do notebook).

## Medido em 17/10 (ritmo rápido; detalhes em `docs/relatorio-2026-10-17-inferencia-caixa.md`)

- **10/s nos canais 1 e 2 custam +6,6 pontos de um núcleo** (pilha, trânsito de dia): não é crítico. Fica.
- Rejeitados para a caixa (cada um corta inferência e a caixa perde mais o veículo): 8/s e 7/s; acelerar só
  a partir de 0,2 quadro/s; ritmo proporcional à velocidade; zoom do canal 1 no ritmo normal
  (`ZELO_ZOOM_HZ=5`: −15%, perdida 10,8 → 12,2%; avisos e zonas iguais); velocidade suavizada da caixa
  (`ZELO_VEL_SUAVE`: piora sempre). Linha quase reta: ~1,5 ponto de caixa perdida a cada −15% de inferências.

## Medido em 17/10 (entrega ao cliente; detalhes em `docs/relatorio-2026-10-17-entrega-cliente.md`)

- **10 det/s com veículo andando nos canais 1 e 2 é o TETO** (`caixa-teto.sh`, 7 ritmos × 2 canais nas
  gravações de 16/10, verdade em cache, 40 ms de atraso). Caixa que perde o veículo, total: canal 1
  16,6% (5/s) → 10,8% (10/s) → 10,9% (12/s) → 11,0% (15/s); canal 2 13,5% → 8,0% → 7,6% → 9,3%.
  **Rejeitados: 12/s** (+12% de inferências e a faixa RÁPIDA piora: canal 1 18,5 → 24,1%, canal 2
  6,2 → 13,8%) **e 15/s** (+28% de inferências e pior no total nos dois canais).
- **Escolha de ritmo por câmera no painel (Automático · 5 · 6 · 7 · 8 · 10): não implementada.** Acima
  de 10 nada passa, e abaixo de 10 toda medida (esta e a de 17/10 de madrugada) piora a caixa — ~1,5
  ponto de caixa perdida a cada −15% de inferências. Mexer no caminho quente do detector na véspera
  da entrega não se paga.
- **Rejeitada: janela de espera de 150 ms para ordenar o som pela hora de criação do alerta.** Atrasava
  o alerta de zona (os 100–133 ms ganhos em 12/10) e quebrou 3 testes dos caminhos do som do iPhone de
  16/10 (1º toque e volta à frente deixavam de tocar na hora). Ficou só a fila ordenada pela hora de
  criação, que não atrasa nada: pelo WebSocket o gateway já manda os alertas em ordem.
