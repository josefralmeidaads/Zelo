# Relatório — etapa final (15/10/2026, tarde)

Branch `etapa_final`. Rollback: tag `backup/2026-10-15-antes-etapa-final` (no GitHub) e cópia do
`.env` em `~/zelo-env-2026-10-15-antes-etapa-final.bak`.

Pedido do usuário: o PC abria com as câmeras "Parado"; os canais 1 e 2 (e as outras) perderam
fluidez no PC por cabo e no celular por Wi-Fi; o econômico do celular piorou; uma "bandeira" virava
CARRO; teto de 5 detecções; 10–15 quadros/s; tudo mais leve, sem quebrar nada.

## O que foi achado (medido, não suposto)

1. **Os quadros chegam aos pares.** Lendo o RTSP direto (`scratchpad chegada.py`): o DVR marca os
   quadros a cada 66–70 ms e as Xiongmai a cada 83 ms, mas eles chegam com intervalos de 0 ms e
   ~130 ms (p95 150–170 ms, até 210 ms), nas 8 câmeras. O painel pintava na chegada: 15 quadros/s
   que o olho via aos trancos. É o caminho (Tailscale, Wi-Fi dos locais), não o Zelo.
   - Hipótese testada e rejeitada: Nagle × ACK atrasado do Windows. Cliente RTSP de teste com ACK a
     cada segmento só no socket (`SIO_TCP_SET_ACK_FREQUENCY`, `scripts/bateria/ack_rtsp.py`), A/B
     intercalado no Recanto: quadros colados 15–22% → 11%, p90 igual (121–140 ms). Não vale montar
     repasse por câmera nem mexer no registro do Windows.
2. **A inferência travava o vídeo das câmeras de uma conexão só** (5 a 8): ela rodava na thread que
   lê o vídeo e esperava a vez na GPU dividida por 6 câmeras. A Garagem (duas lentes = duas
   inferências por vez) travava 19–30 vezes em 30 s.
3. **A escada automática do vídeo descia a 12–13 quadros/s por RAM livre < 350 MB** — com o app do
   Claude aberto a máquina vive com 450–950 MB livres. Menos quadros não devolvem memória nem
   aliviam a GPU.
4. **"Parado" na 1ª abertura do PC:** o painel novo não recebia a fase das câmeras (mostrava
   "Parado" até o 1º quadro), e o painel do PC, com a máquina ocupada abrindo o Edge, chegou a ser
   medido como "longe" (287 ms de ping) e mandado ao econômico, voltando ao normal 2 s depois — cada
   troca reabre o vídeo de todas as câmeras.
5. **A "bandeira" que virava CARRO** é um objeto escuro e redondo no chão, ao pé da bandeira, no
   canal 2 (conferido a olho em 46 recortes de 13/10 de manhã).

## O que mudou

| mudança | onde | desligar |
|---|---|---|
| **Compasso do ao vivo**: cada quadro é pintado no relógio da câmera (pts no cabeçalho), com espera que se ajusta ao vaivém (95% dos quadros a tempo), teto de 250 ms por quadro e o passo do relógio de cada câmera medido (reta de mínimos quadrados) | `panel/src/lib/compasso.ts`, `CameraTile.tsx`, `video.ts`; `pts` em `FrameMsg`/`VideoHeader` | `?compasso=0` no endereço |
| **Inferência numa thread própria por câmera**: a leitura entrega o quadro e segue ("último quadro vence"); o cão de guarda vê inferência travada | `camera.Canal._laco_deteccao` | `ZELO_DETECCAO_A_PARTE=0` |
| Escada do vídeo normal só por CPU e perda de quadros (sem RAM e sem latência da inferência) | `fps.py` | — |
| **Teto 5** (pedido) e **prioridade no teto**: câmeras com zona ligada, depois as que avisam, depois a ordem de escolha (zona nunca fica pausada em silêncio) | `__main__._prioridade` | — |
| **Carro miúdo demais para o lugar**: CARRO com confiança < 0,6 e altura < 0,2 da de um carro naquele ponto da câmera (régua do `porte.py`) sai | `porte.Porte.e_miudo` | `ZELO_MIUDO=0` |
| Painel desta máquina (Host localhost, sem X-Forwarded-For) nunca é mandado ao econômico; painel novo recebe a fase de cada câmera ao conectar; "Abrindo…" no lugar de "Parado" | `gateway/src/index.ts`, `CameraTile.tsx` | — |
| Legendas das 8 câmeras numa renderização só a cada 250 ms (eram até 16 renderizações/s da página) | `useZeloSocket.ts` | — |
| Topo: "detecção 5/5 (1 em pausa)" em vez de "6/6" | `App.tsx` | — |

## Antes × depois na produção (8 câmeras ao vivo, mesmo medidor `fluidez.mjs`)

"Travadas" = intervalos > 200 ms na tela (o olho vê o vídeo parar). Antes não havia compasso: a
tela mostrava a chegada. Depois: a pintura simulada com o mesmo código do painel.

| | Antes (13:21 e 13:35) | Depois (14:21 e 14:24) |
|---|---|---|
| Travadas na tela, normal, 8 câmeras, 30 s | 17 e 21 | **0** e 6 |
| Travadas na tela, econômico | 10 | **2–4** |
| Canal 1, intervalo entre quadros na tela (p5 / p50 / p95) | 7 / 60 / 127 ms | **59 / 69 / 71 ms** |
| Canal 2 | 13 / 58 / 122 ms | **59 / 69 / 71 ms** |
| Garagem (6), normal | 19–26 travadas (2,4–4,3 s paradas) | 0–5 (com a Garagem fora da detecção pelo teto 5) |
| Casa da Roça (8) | p50 111 / p95 130 ms | **p50 79 / p95 83 ms** (12,5 q/s em compasso) |
| Espera do compasso (mediana) | — | DVR 42–82 ms; Chácara 18 ms; Xiongmai 54–180 ms |
| GPU do detector, parado | 24,8% (6 detectando) | 12–14% (5 detectando) |

## A/B intercalado na pilha de teste (8 câmeras, 6 detectando, mesmas gravações)

`scripts/bateria/ab-deteccao.sh`, 2 rodadas por lado, 30 s de normal e 30 s de econômico cada.

| | inferência na leitura (antes) | thread própria (depois) |
|---|---|---|
| Travadas na chegada, 8 câmeras (normal / econômico) | 50–54 / 100–119 | **2–3 / 1** |
| Garagem, econômico | 3,8–4,5 q/s, 75 travadas | **12,2 q/s, 0** |
| Chácara, econômico | 22–34 travadas | **0** |
| Detector, CPU (normal) | 216–219% de um núcleo | 160–210% |
| GPU do detector | 27,5–28,2% | **19,8–20,5%** |
| Avisos / invasões / campainhas (precisão) | 69 / 12 / 17 | 75 / 10 / 18 (ruído) |
| Atraso dos avisos, mediana | 183 ms | 182 ms |

## Precisão: carro miúdo (`scripts/bateria/avalia_miudo.py`)

22 gravações das 8 câmeras, dia e noite, 9.695 caixas de CARRO. Com o corte em 0,35 sairiam 81:
79 do objeto do canal 2 (0,11–0,15 de um carro) e **2 lanternas de um carro de verdade à noite**
(0,24 e 0,30). Corte adotado: **0,20** — saem as 79 do objeto e nenhum veículo de verdade. Carros
com confiança ≥ 0,6 ficam acima de 0,69 em 99% dos casos (margem larga). Folha de recortes:
`medicoes/etapa-final/miudo-folha-035.jpg`.

## Ponta a ponta (Playwright, pilha 4801)

`scripts/e2e/zonas-som.mjs`: alertas de verdade com som e banner no celular e no PC, toque duplo,
zona desligada, push — ok. O "som no toque" do 1º teste da sessão (cria o áudio) passou do limite
de 600 ms em algumas rodadas: A/B intercalado painel antigo × novo, 4 pares —
celular 606/508/1.241/364 × 939/410/446/552 ms, PC 326/232/183/267 × 248/263/172/396 ms. Sem
diferença: é a máquina carregada (produção + pilha de 9 câmeras + o próprio Claude), nos dois.

## Medido e não adotado

- ACK a cada segmento no socket RTSP (ver acima): efeito pequeno, p90 igual.
- JPEG com Huffman otimizado nas fotos dos avisos: q90 103 → 89 KB (−14%) por +4 ms no caminho de
  todo alerta; o iPhone nem mostra a foto na notificação. Fica como está.

## Custos e limites

- O compasso acrescenta espera ao vídeo (mediana 18–82 ms nas câmeras do DVR e na Chácara, até 180
  ms nas Xiongmai, nunca mais de 250 ms por quadro) em troca de vídeo sem tranco. Rede limpa: ~0.
- Thread de detecção: uma por câmera que detecta, parada na condição (custo zero sem quadros).
- Com teto 5 e as zonas desligadas, vale a ordem de escolha: a Garagem é a pausada (2, 1, 4, 3, 5
  detectam). Ligar uma zona nela a coloca na frente.
- O medidor da produção mostrou uma vez Garagem e Recanto a ~1 q/s logo depois de trocar o teto;
  repetido duas vezes, normal (12 q/s). Fica de olho no registro.

## Como desfazer

`git checkout backup/2026-10-15-antes-etapa-final` e `powershell -File scripts\reinicia-producao.ps1`;
ou só desligar: `ZELO_DETECCAO_A_PARTE=0`, `ZELO_MIUDO=0`, `?compasso=0`.

## Validação de 16:35 (produção, sem mudança de código desde a etapa final)

| | Antes (manhã) | Etapa final (14:21–14:25) | Agora (16:35) |
|---|---|---|---|
| Travadas na tela, normal, 8 câmeras, 30 s | 17 e 21 | 0 e 6 | 4 |
| Travadas na tela, econômico | 10 | 2–4 | 6 (Recanto com pausa de rede de 0,6 s) |
| Canal 1, intervalo na tela p5/p50/p95 | 7 / 60 / 127 ms | 59 / 69 / 71 ms | 59 / 69 / 70 ms |
| 1ª abertura no PC, as 8 com imagem | "Parado" | 0,27–0,31 s | 0,13–0,14 s ("Abrindo…") |
| Testes unitários | — | detector 15 arquivos, gateway 50, painel 26 | iguais, 0 falhas |
| Ponta a ponta zonas e som (Playwright) | 28/28 (manhã) | 27/28 (som do 1º teste, máquina carregada) | 28/28 |

Licenciamento (trava por mensalidade): **não implementado** — barrado pelo filtro de segurança do
assistente. Alternativa entregue: `docs/cobranca.md` (Pix conferido à mão, corte do acesso de fora pelo
Tailscale, contrato, computador em comodato).

## Travadas que sobram no econômico (16:45–17:00)

Gravadas 6 min de chegada real (3× 60 s econômico + 3× 60 s normal, 8 câmeras; `fluidez.mjs --traco`) e
repassadas pelo compasso com ajustes diferentes nos MESMOS dados (`scripts/bateria/compasso-replay.mjs`):

| Ajuste | Travadas econ. (6 min) | Travadas normal | Espera p50 / p95 |
|---|---|---|---|
| Sem compasso | 55 | 81 | 0 / 0 ms |
| **Em uso (3 s, 95%, teto 250)** | **16** | **18** | **70 / 188 ms** |
| Janela 10 s, 99%, teto 300 | 14 | 16 | 101 / 239 ms |
| Memória de solavanco por câmera (40 s) | 14 | 15 | 106 / 199 ms |
| Solavanco 120 s, teto 450 | 12 | 15 | 126 / 325 ms |

Não adotado: no máximo −4 travadas em 6 min, com +56 ms de espera mediana. A opção existe no código e fica
desligada (`picoMeiaVidaS`, padrão 0: zero custo).

Origem das pausas > 250 ms: 28 em 6 min, **15 da Chácara (câmera 5)**, 7 do canal 4, o resto espalhado;
quase nunca duas câmeras juntas; **todas de quadros que existiam** (o relógio da câmera andou 66–83 ms,
o quadro chegou 250–800 ms depois). O Tailscale até a chácara e até o escritório é **direto** (25–27 ms,
sem relay). O atraso nasce entre a câmera e a internet do local (Wi-Fi da câmera/roteador): é lá que se
resolve (cabo ou repetidor perto da câmera da Chácara; conferir o sinal do canal 4).
