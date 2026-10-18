# Relatório — 14/10/2026 (tarde): abrir câmera na hora, iPhone no 4G e bateria completa

Branch `feat/rodada-14`. Rollback: `backup/2026-10-14-antes-rodada-14`.

Pedido do usuário: desempenho, leveza e precisão; menos atraso ao abrir as câmeras e no ao vivo;
estabilidade; CPU/GPU/RAM; fluidez em Wi-Fi, cabo, 4G e 5G; push imediato junto do alerta sonoro,
com a foto otimizada. Método: linha de base → pesquisa → mudança só com A/B intercalado sem perda.

## 1. Bateria nova: `scripts/bateria/rodada14.sh`

As baterias anteriores não mediam **o tempo para abrir uma câmera**: os canais do DVR eram lidos do
arquivo (abrem em ~0 ms). Agora:

- `scripts/rtsp-teste.py` aceita `RTSP_ATRASO_MS` (ida e volta de cada pedido RTSP, como o Tailscale
  até o escritório) e `pilha9.mjs` aceita `DVR_RTSP=1` (canais 1–4 por RTSP, principal + substream,
  como o DVR). Com 60 ms o canal do DVR abre em ~0,72 s — o mesmo que a produção (0,7–0,9 s).
- `scripts/bateria/abrir.mjs`: do pedido "assistir" ao 1º quadro mostrável (JPEG, ou H.264 a partir
  do quadro-chave), por câmera fria e em "Todas ao vivo"; confirma os quadros como o painel.
- `rodada14.sh`: 7 câmeras reais (gravações de 13/10), abrir no PC e no 4G (econômico), ao vivo
  normal em PC/5G/4G bom, econômico em PC/4G bom/4G médio, o celular com "Normal" à mão na rede
  estreita (cede ao econômico), CPU/GPU/RAM e atraso dos avisos (push falso). `tabela14.py` resume,
  `lat.py` separa o atraso por tipo de aviso (a troca silenciosa da saída mede a duração da visita,
  não atraso — antes ela entrava na conta e dava "p95 = 25 s").

## 2. Linha de base (código de 13/10, 6 câmeras detectando)

| Medida | Valor |
|---|---|
| Abrir canal do DVR (PC / 4G econômico) | **0,73 s / 0,82 s** |
| Abrir câmera de um stream que já detecta (PC / 4G) | 0,08 s / 0,16 s |
| Ao vivo normal sem limite: quadros/s por câmera, pior segundo, atraso | 19,6; 11; 2 ms |
| Ao vivo normal 5G 50 Mbps | 18,3; 11; 32 ms |
| Econômico 4G bom / 4G médio: quadros/s, atraso mediana/p95 | 16,5, 47/57 ms / 16,3, 86/463 ms |
| "Normal" à mão na rede estreita (5 Mbps): passou ao econômico em | 2,8 s |
| Avisos do evento ao push (aviso / campainha / invasão), mediana | 46 / 58 / 46 ms |
| Detector: RAM, GPU | 178–189 MB, 13–19% |
| Reconexão depois de queda de câmera (4, 7 e 12 s fora) | 434–467 ms, todas voltam |

## 3. O que mudou

### 3.1 Ponte do ao vivo (`camera.Canal._emite_ponte`, `ZELO_PONTE_S`, padrão 5; 0 desliga)

Ao abrir o ao vivo de um canal do DVR, o substream leva ~0,7 s para chegar pelo Tailscale (aperto
de mão RTSP + sonda), mas o stream de detecção daquela câmera **já está aberto e decodificado**. Até
o 1º quadro do substream (no máximo 5 s), o painel recebe o quadro da detecção reduzido ao tamanho
do substream (352×240: o cartão não muda de proporção; conferido a olho, mesma moldura e até mais
nítido). O painel econômico (4G) também o recebe, até o 1º quadro-chave H.264 dele (o gateway
repassa só nesse intervalo: `fluxo.aguardaChave`). Vale para as câmeras do DVR que detectam (hoje
1–4); câmeras de um stream só já abriam na hora.

**A/B intercalado** (sem ponte, com, sem, com; mesma pilha, DVR a 60 ms; canais 1–3 detectando):

| Abrir o ao vivo | Sem ponte | Com ponte |
|---|---|---|
| Canal do DVR que detecta, PC, uma câmera | 0,71–0,95 s | **0,01–0,04 s** (*) |
| Canal do DVR que detecta, PC, "Todas ao vivo" | 0,73 s | **0,03 s** |
| Canal do DVR que detecta, 4G econômico, uma câmera | 0,87 s | **0,12 s** |
| Canal do DVR que detecta, 4G econômico, "Todas ao vivo" | 0,84 s | **0,12 s** |
| Canal 4 (sem detectar: controle) PC / 4G | 0,72 / 0,81 s | 0,72 / 0,80 s |
| Câmeras de um stream (5–7) PC / 4G | 0,55 / 0,63 s | 0,55 / 0,64 s |

(*) Uma abertura em quatro do canal 2 ficou em 0,71 s nas duas pilhas com ponte: a gravação dele
tem pausas de 0,6–0,9 s (o RTSP de mentira as reproduz) e, sem quadro da detecção naquele instante,
a câmera abre como antes — nunca pior. Reproduzido e confirmado com depuração; no DVR ao vivo o
stream é contínuo.

| Em regime (média de 2 rodadas) | Sem ponte | Com ponte |
|---|---|---|
| Normal sem limite: quadros/s, pior s, atraso | 18,4; 8; 2,5 ms | 17,3; 12; 2,5 ms |
| Normal 5G: quadros/s, atraso | 17,9; 29,5 ms | 16,8; 29 ms |
| Econômico 4G bom: quadros/s, atraso mediana/p95 | 16,7; 49/58 ms | 16,4; 49/58,5 ms |
| Econômico 4G médio: quadros/s, s abaixo de 11, atraso p95 | 16,4; 27,5; 597 ms | 16,4; 17; 565 ms |
| "Normal" à mão na rede estreita: passou ao econômico | 2,9 s | 2,8 s |
| Avisos: mediana / p95 (n) | 35 / 75 ms (416) | 34 / 73 ms (406) |
| Campainha / invasão: mediana (n) | 39 (35) / 42 (39) ms | 39 (35) / 38 (38) ms |
| Detector: RAM / GPU | 316–327 MB / 8–11% | 314–324 MB / 7–11% |

> Nota (14/10, noite): os quadros/s absolutos desta tabela e da §2 estão inflados por um erro do
> medidor (`medir4g.mjs` contava quadros durante a medida da CPU), corrigido em
> `docs/relatorio-2026-10-14-oito-cameras.md`. A comparação sem × com ponte vale (mesmo erro dos dois lados).

A CPU do detector no A/B ao vivo oscilou demais entre rodadas iguais (sem ponte: 52–81% de um
núcleo; a 2ª rodada com ponte teve tudo mais alto, inclusive a inferência, sinal de máquina mais
ocupada). Pelo método, isolado com **microbenchmark intercalado nos mesmos quadros** (`on_frame` do
commit × do novo, 300 pares substream+principal, 3 vezes cada): 0,52–0,83 × 0,57–0,63 ms por par —
igual. A ponte só trabalha na abertura: **3 ms por quadro, ~10 quadros por câmera aberta**.

Precisão: o caminho da detecção não muda (a ponte vem depois dela e só lê o quadro); as contagens de
avisos e alertas de zona do A/B são as mesmas dentro do ruído (416 × 406, 35 × 35, 39 × 38).

### 3.2 iPhone no 4G reabria no JPEG (`panel/src/lib/video.ts: proximaRede`)

Achado no registro da produção (14/10, 14:36–14:37): com "Normal" escolhido à mão, a cada volta ao
app o iPhone abria no JPEG, perdia **78–87% do vídeo por ~3 s** e só então cedia ao econômico. Causa:
o gateway diz "longe" a cada conexão nova (antes de qualquer vídeo) e esse recado **apagava a
"perda" lembrada** da abertura anterior — e "Normal" à mão só cede à perda. Agora "longe" não apaga
uma perda já medida; só "perto" (rede local) a desfaz. Custo zero; teste de unidade com o caso do
registro (`apps/panel/test/video.test.ts`). Não testado no iPhone (ver §6).

## 4. Medido e rejeitado

- **JPEG com Huffman otimizado** (`IMWRITE_JPEG_OPTIMIZE`) no ao vivo e nas fotos: mesmos pixels,
  só −1,5% a −3,2% de bytes por 2,0–2,4× o tempo de codificar (352×240: 0,72 → 1,64 ms).
  **Progressivo**: −3% a −6% por 3,5–5,6× o tempo. Não paga.
- Nada a ganhar no envio do push sem teste real na Apple: já sai pela conexão aquecida (o
  "aquece" vale também para câmera só com zona), JWT reaproveitado, `Urgency: high`, foto gravada
  depois do envio. No Android a notificação espera a foto baixar (o Chrome carrega a imagem antes
  de mostrar, sem prazo), e a foto de zona já tem 11–40 KB.

## 5. Pesquisa (fontes)

- Chrome/Android carrega a imagem da notificação antes de exibi-la, sem prazo:
  [NotificationResourcesLoader (Chromium)](https://crrev.com/9148e8aa500ceb93d3f1cb3abbd3b09afd65d12f/third_party/WebKit/Source/modules/notifications/NotificationResourcesLoader.h),
  [crbug 579137 (timeout pendente)](https://codereview.chromium.org/2442323002/);
  [web.dev: exibir uma notificação](https://web.dev/articles/push-notifications-display-a-notification).
- Huffman otimizado/progressivo: medido aqui (as buscas não trouxeram números confiáveis);
  [libjpeg-turbo](https://cppget.org/libjpeg-turbo).
- Próximo candidato de inferência (não feito: exige validar precisão em todas as câmeras):
  entregar o quadro em I420 direto ao OpenVINO e converter/reduzir na GPU
  ([pré-processamento NV12/I420](https://docs.openvino.ai/2023.3/openvino_docs_OV_UG_Preprocessing_Details.html),
  [I420toBGR](https://docs.openvino.ai/2025/api/c_cpp_api/classov_1_1op_1_1v8_1_1_i420to_b_g_r.html)):
  economizaria ~1 ms de CPU por inferência (conversão 720p + redução).

## 6. Produção

Reiniciada por `scripts/reinicia-producao.ps1` (~16:35): fumaça ok; produção com as 7 câmeras a
12–15 quadros/s no normal e no econômico, detector gastando CPU (4,7 s em 8 s, 296 MB), teto 6
ativas, nenhuma pausada, sem erro no registro. Câmera 8 (XM535) em 0: sem senha válida no `.env`.

## 7. Como desfazer (rollback)

A branch `feat/rodada-14` foi criada a partir de `feat/rede-movel-3` (commit `43dee0f`) **antes** de
qualquer mudança, com a tag `backup/2026-10-14-antes-rodada-14` no mesmo commit (as duas no GitHub).

- Só a ponte: `ZELO_PONTE_S=0` no `.env` e reiniciar a produção.
- Tudo desta rodada (PowerShell, na raiz):

```
git switch -c volta-13-10 backup/2026-10-14-antes-rodada-14
powershell -File scripts\reinicia-producao.ps1
```

## 8. Limites

- A ponte só ajuda canal que detecta (o stream de detecção precisa estar aberto) e que tem dois
  streams (DVR). Câmera sem detecção abre como antes.
- O tempo de abrir na produção não foi medido aqui (regra: medir só na pilha de teste); a pilha
  reproduz o tempo de abrir do DVR (0,72 s × 0,7–0,9 s real).
