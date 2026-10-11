# Relatório 11/10/2026 — precisão e desempenho (branch `feat/precisao-desempenho`)

Base: `feat/zonas` (tag `backup/2026-10-10-zonas-teste-teto`). Pedidos do usuário entre 7h23 e
8h: telha do canal 4 vista como pessoa; escolher avisos de zona; som do alerta no celular;
custo real e teto de avisos; melhorar desempenho sem perder nada.

## 1. Telha do canal 4 vista como pessoa
- **O que era:** de dia, "PESSOA 44%" numa telha (caixa 0,69;0;0,105;0,325). De 6h59 a 7h18,
  15 avisos no celular. Na gravação do período (`dvr-manha4`): o **26n** vê a telha em 359 de
  724 inferências, com até **0,75**; o **26s não vê** (uma piscada de 0,48 em 10 min).
- **Por que o 26n estava em uso:** o modo Auto só subia para o 26s com 1200 MB de RAM livre.
  Esta máquina fica em ~1 GB livre com o painel aberto, então o Auto passava o dia no 26n.
  Subir custa +59 MB (medido em 10/10) e a descida é abaixo de 600 MB: o limite passou para
  **850 MB**. Conferido ao vivo: `auto: hibrido -> s` dois minutos depois de subir.
- **Na hora:** a caixa da telha foi para o `ZELO_IGNORAR_4` (copiada do log do gateway, que
  desde ontem mostra `caixa=x,y,w,h` em cada aviso). 40 s de observação: nenhuma caixa.
- **Regra geral contra falso parado** (`avisos.py`), para o próximo que aparecer:
  1. pessoa nova avisa na hora se **andou** (2% do quadro) ou se a confiança é alta (≥ 0,60);
     parada e fraca só depois de 8 inferências (~1,6 s);
  2. pessoa **parada já avisada** que some e volta no mesmo lugar é a mesma por 30 min: não
     avisa nem alerta zona de novo. Se sair andando, é visita nova e avisa.
  Zona continua imediata (teste: parado e fraco dentro da zona alerta em 0,4 s).
- **Medido em 13 gravações** (detecções guardadas, regras de ontem × de hoje; a desta manhã
  com os dois modelos): avisos de pessoa 105 → 87; veículos 116 → 116; zonas 2 → 2 (zona larga de teste: 29 → 28, a
  repetição de um homem parado). O que saiu: repetições da mesma pessoa parada ao longe
  (canal 4 à noite 9 → 4), piscadas paradas de 2–7 inferências e o telhado. Ninguém que anda
  deixou de ser avisado. Quem anda na rua leva 0,2–0,4 s para andar 2% do quadro.
- Pesquisa: o Frigate trata falso positivo fixo com máscara de objeto e usa a mediana da
  confiança da trilha. A mediana não serve aqui: nas gravações, 19 trilhas de gente andando
  têm mediana abaixo de 0,50 e deixariam de avisar.
- **Testado e tirado:** "quem já está parado quando o detector sobe não é visita" (para o
  reinício não reavisar o falso fixo). Em duas gravações do canal 4 à noite calava uma pessoa
  de verdade parada ao fundo desde o primeiro quadro. Reinício continua avisando uma vez.

## 2. Avisos: escolher também as zonas
- Em **avisos**, cada câmera com zona desenhada ganhou a opção **Zonas** (além de Pessoas,
  Veículos e Sempre). Ligada (padrão): campainha e invasão vão ao celular na hora, com o
  alarme armado ou não. Desligada: só o painel aberto toca e mostra. Tudo desmarcado = nenhum
  aviso. O botão de teste avisa sempre.
- Foto do aviso de **pessoa** fora de zona: recorte justo, ampliado e realçado (o mesmo
  tratamento da foto de zona). Veículo continua com o entorno.

## 3. Som do alerta no celular
- **Sintoma:** sirene e campainha só tocavam no PC, mesmo com o painel aberto no celular e
  pelo botão de teste.
- **Causas prováveis** (não tenho o aparelho; conferido no navegador do PC, falta o celular):
  no iPhone o áudio da web entra como "ambiente" e a chave de silencioso o cala; e o iOS
  suspende o áudio quando o app sai da frente, e só o **primeiro** toque o religava.
- **Feito** (`som.ts`): categoria de mídia no iPhone (`navigator.audioSession.type =
  "playback"`), todo toque religa o áudio, o primeiro toque toca um quadro de silêncio (é o
  que destrava o iOS), o alerta espera o áudio religar antes de desistir, e o Android vibra
  junto. Custo parado: zero (uma comparação por toque).
- Com o app fechado continua valendo o som padrão do aparelho (limite do web push).

## 4. Desempenho
Medido por etapa (720p, 1 quadro):

| etapa | CPU antes | CPU depois | relógio |
|---|---|---|---|
| YUV → BGR (`to_ndarray`) | 4,2 ms | **0,8 ms** | 0,9 ms nos dois; mesmos pixels |
| inferência 26s na GPU | 15,6 ms | **6,2 ms** | 13,2 → 14,1 ms; mesmas caixas |
| inferência 26n na GPU | 11,1 ms | **6,6 ms** | 9,9 → 10,4 ms; mesmas caixas |

- **Conversão de cor com 1 thread**: o padrão do swscale espalhava em várias threads sem
  ganhar tempo.
- **`GPU_QUEUE_THROTTLE=LOW`** (padrão novo em `model.py`): com o padrão do OpenVINO a thread
  ficava girando enquanto a GPU trabalhava. Agora dorme. Medido a 20 inferências/s,
  intercalado, 4 rodadas.
- **A/B ao vivo** (26s fixo, manhã calma, 3 min por fase): MEDIUM 2,7% / 2,9%, LOW 2,7% /
  2,9% de CPU do detector — **sem diferença**. Com a cena parada o portão de movimento quase
  não infere, então não há o que economizar; o ganho aparece com movimento (até ~1,6% da
  máquina com as 4 câmeras inferindo). Nada piorou: mesmos quadros/s e rede.
- **Rejeitado:** pular o filtro de laço do H.265 (`skip_loop_filter=all`): decodifica 15% mais
  rápido, mas muda 4–6% das caixas (o 26n perde 21 de 365). Perde precisão.
- Onde está o resto: decodificar os 4 streams 720p30 custa 1,7 ms por quadro = ~1,7% da
  máquina, e não há como pular quadros (o DVR só manda quadros de referência).

Antes × depois na produção (3 min por fase, horários diferentes — serve para "não piorou"):

| | parado | 4 ao vivo |
|---|---|---|
| detector CPU, antes (7h40, 26n) | 3,3% | 5,8% |
| detector CPU, depois (8h35, 26s) | **3,2%** | **3,7%** |
| GPU do detector | 0% → 6% | 4% → 3% |

A GPU parada subiu porque de dia agora roda o 26s (o Auto passou a escolhê-lo): é o preço do
modelo que não vê a telha e acha gente meio escondida. A CPU ficou igual ou menor mesmo com o
modelo maior. Quem preferir o 26n de dia escolhe **Híbrido** no painel. RAM do detector 352
MB, processo recém-iniciado (o "antes" marcava 95 MB com a memória recolhida pelo Windows; a
medição comparável de ontem, recém-iniciada, é 343–376 MB).

## 5. Custo real e teto de avisos
Segunda pilha (gateway + detector) em outra porta e outra pasta de dados, com as 4 câmeras
lendo gravações de rua movimentada em laço (`ZELO_ARQUIVO_<n>`, `ZELO_DADOS`), modelo 26s,
push para um serviço falso local. A produção ficou no ar. Fases intercaladas de 2 min.

| fase | detector (um núcleo) | gateway (um núcleo) | avisos/min |
|---|---|---|---|
| sem avisos nem zonas | 32,8% · 35,8% | 0% | 0 |
| pessoas + veículos + 8 zonas | 39,5% · 37,0% | 0,31% | 37,7 |

- Rua cheia nas 4 câmeras gera **38 avisos por minuto** (36% do teto de 104). Custo: +4 pontos
  de um núcleo no detector (≈ +0,3% da máquina; as fases iguais variam 3 pontos entre si) e
  0,3% de um núcleo no gateway.
- **Alerta de zona: 26–34 ms** do quadro até o serviço de push (pior 61 ms), mais 0,2 s de
  confirmação dentro da zona. Aviso comum: 46–50 ms.
- **Teto ideal:** o que limita não é a máquina. Fica o teto das regras (60 por câmera e grupo
  a cada 10 min; 1 alerta por zona por minuto = 104/min no máximo), abaixo do limite do FCM
  (240/min por aparelho). Subir o teto não custa CPU, só enche o celular.

## 6. Tarde: avisos sob medida, latência do push, 8 câmeras e painel no Edge (branch `feat/avisos-perfil`)

### 6.1 Latência do aviso: a conexão com o serviço de push
- **Achado:** o aviso pronto levava 26–50 ms dentro do Zelo, mas abrir a conexão com a Apple
  custa **379 ms** e era pago em quase todo aviso (o `fetch` do Node fecha a conexão depois de
  4 s parada).
- **Feito** (`push.ts`): `node:https` com um agente que **mantém a conexão** (HTTP/1.1
  keep-alive; fecha sozinha depois de 10 min parada, nenhum timer nosso). E o detector manda
  uma dica quando alguém **aparece** numa câmera que pode avisar (`aquece`, no máximo uma a
  cada 20 s por câmera): o gateway abre a conexão TLS enquanto a trilha se confirma, e relê a
  central se o aviso depender do alarme.
- **Medido na Apple de verdade**, com as chaves de produção e um endereço inválido (não chega
  a aparelho; a resposta `BadWebPushToken` mostra que o token foi aceito):

| | tempo do envio |
|---|---|
| como era (`fetch`): primeiro e 6 s depois | 701 e 589 ms |
| novo: primeiro (abrindo a conexão) | 597 ms |
| novo: em seguida, 6 s e 30 s depois | **195, 197 e 194 ms** |
| novo: primeiro, com a dica 200 ms antes | 418 ms |
| novo: primeiro, com a dica 600 ms antes | **213 ms** |

- **Erro meu, pego pelo teste real:** a primeira versão usava HTTP/2. Passou em todos os
  testes com o serviço falso, mas a **Apple responde 403 BadJwtToken ao mesmo token que aceita
  por HTTP/1.1** (15 variações do pedido testadas, todas recusadas). Das 12h40 às 13h a
  produção ficou com essa versão: os avisos ao iPhone não chegavam (as zonas e os avisos
  estavam desligados pelo usuário; o único envio perdido foi o meu teste das 12h56). Trocado
  por HTTP/1.1 e conferido com dois avisos de teste reais às 13h01, aceitos pela Apple.
  HTTP/2 fica na lista de rejeitados.

### 6.2 Quantos avisos: perfil escolhido no painel
Em **avisos**, duas escolhas que valem para todas as câmeras (zonas não entram: campainha e
invasão são sempre na hora):
- **Quantos avisos de pessoa e veículo:** todos · 1 a cada 30 s · 1 a cada 2 min (por câmera e
  por tipo). Quem chega dentro do intervalo entra no aviso que está aberto; se continuar na
  câmera quando o intervalo acabar, avisa então. Ninguém que fica é pulado.
- **Quando sai da câmera:** troca em silêncio (como era: "ficou 3 min" + melhor foto) · avisa
  com som ("Pessoa saiu de Canal 1", foto, horário e tempo que ficou) · não avisa.

Medido na pilha isolada (4 câmeras de rua cheia, 8 zonas, fases de 90 s):

| perfil | avisos/min | entradas | saídas | zonas | alerta de zona |
|---|---|---|---|---|---|
| todos | 44 | 31 | 30 silenciosas | 6 | 34 ms |
| 1 a cada 30 s | 20 | 12 | 14 | 5 | 24 ms |
| 1 a cada 2 min | 10,5 | 3 | 5 | 8 | 32 ms |
| todos, saída com som | 41 | 29 | 27 com som | 6 | 33 ms |

O perfil não muda o custo do detector de forma mensurável (38–46% de um núcleo em todas as
fases, é a rua cheia inferindo); o gateway cai de 0,31% para 0,10% de um núcleo.

**Sugestão de uso:** zonas sempre ligadas onde há porta/área proibida (é o aviso que importa
e sai em ~0,25 s); pessoas e veículos em **1 a cada 30 s** com saída **em silêncio** nas
câmeras de rua; **todos** só em câmera interna, onde qualquer pessoa é notícia.

Repetido depois da troca do transporte (fases de 30 s): 118 avisos por HTTP/1.1 em 3 conexões,
nenhuma falha, alerta de zona em 21–43 ms mesmo com 380 ms de custo por conexão nova.

**E um WebSocket no lugar do push?** (pergunta do usuário) Já é o que acontece com o painel
aberto: o alerta de zona vai pelo WebSocket que o painel mantém e chega em 17–62 ms, com som.
Com o app fechado ou o celular bloqueado não há como: iOS e Android suspendem a página e o
WebSocket cai; mantê-lo vivo exigiria o app aberto com a tela ligada (bateria e dados o tempo
todo). Do gateway para a Apple/Google também não existe WebSocket, só HTTP. Então fica como
está: WebSocket quando há painel aberto, push para o resto — o custo extra seria só do lado
do celular, sem ganho.

### 6.3 "Isto não é pessoa" pela tela
Na tela da câmera, botão **não é pessoa**: tocar numa caixa detectada passa a ignorá-la
naquele lugar; tocar na caixa cinza volta a detectar. Guardado no gateway (`ignorar`), somado
ao `ZELO_IGNORAR_<canal>` do `.env`, vale na hora e sem reiniciar. Custo: uma comparação por
caixa detectada. Testado na pilha isolada (caixa presente em 15/15 amostras antes, 0/15
depois de ignorar, 25/25 depois de desmarcar) e na produção pelo navegador.

### 6.4 Oito câmeras
`ZELO_MAX_DETECCOES` (padrão 4) deixa subir o teto de câmeras com detecção. Medido com 8
câmeras lendo gravações de rua cheia (pior caso: todas inferindo sem parar), substream de
verdade no ao vivo, 26s, com a produção rodando ao lado:

| | detector (um núcleo) | RAM | gateway | ao vivo | inferência |
|---|---|---|---|---|---|
| 4 detectando, ninguém assistindo | 36% | 323 MB | 0,3% | — | — |
| 4 detectando, 8 ao vivo | 46% | 339 MB | 2,9% | 12 quadros/s nas 8 | 14–30 ms |
| 8 detectando, ninguém assistindo | 91% | 369 MB | 0,2% | — | — |
| 8 detectando, 8 ao vivo | 114% | 388 MB | 3,9% | 11,9 nas 8 | 17–37 ms |

Alerta de zona em 21–36 ms em todos (pior 69 ms). Cabe: 8 detectando no pior caso é ~9,5% da
máquina e a inferência fica bem abaixo do orçamento de 200 ms. O padrão continua 4 até medir
no local com as câmeras de verdade (rede do site e GPU não foram medidas aqui com 8 streams).
A câmera de teste "Recanto das Flores" saiu do `.env`.

### 6.5 Painel buildado no Edge
Atalhos conferidos: TERMINAL → `scripts\start.cmd` (build com cache + `node dist`); PAINEL →
Edge em modo app. Medido com os mesmos argumentos do atalho, perfil de teste, 4 câmeras ao vivo:

| | RAM (privada, todos os processos do Edge) | CPU (um núcleo) |
|---|---|---|
| antes | 620–790 MB, oscilando (processo de GPU 300–640 MB) | 43–48% |
| canvas em software (`willReadFrequently`) | **255–261 MB**, estável (GPU 107–116 MB) | 26–48% |

O quadro ao vivo é pequeno; desenhá-lo na GPU só enchia o processo de GPU de texturas. A
mudança é no código do painel, então vale também sem o atalho. No celular não foi medido.

## 7. O que falta
- Conferir **no celular**: som da sirene/campainha com o painel aberto (iPhone no silencioso
  e fora dele; Android), a chegada do aviso de teste e o painel com o canvas em software.
- A latência nova do push foi medida até a Apple aceitar o pedido; o tempo até o aviso
  aparecer na tela do iPhone (entrega da Apple ao aparelho) não foi cronometrado.
- 8 câmeras no local: rede do site e GPU com 8 streams de verdade, antes de
  `ZELO_MAX_DETECCOES=8`.
- Canal 3: falso no canto de baixo (prateleira), 2 vezes em 10/10; quando voltar, marcar pela
  tela com **não é pessoa**.
- `ruff` segue bloqueado pelo App Control nesta máquina.

Fontes: [Frigate: filtros de objeto](https://docs.frigate.video/configuration/object_filters),
[FFmpeg: skip_loop_filter no HEVC](https://ffmpeg.org/pipermail/ffmpeg-cvslog/2015-July/092156.html),
[MDN: AudioSession.type](https://developer.mozilla.org/docs/Web/API/AudioSession/type),
[WebKit: áudio no modo silencioso](https://bugs.webkit.org/show_bug.cgi?id=251532),
[Apple: web push no iOS](https://developer.apple.com/forums/thread/732594),
[WebKit: cota de push silencioso](https://webkit.googlesource.com/WebKit/+/108ccb442e40e9705d212e74c1f213e3b5a0ea05),
[RFC 8030, Web Push](https://datatracker.ietf.org/doc/html/rfc8030),
[MDN: willReadFrequently](https://developer.mozilla.org/docs/Web/API/HTMLCanvasElement/getContext).

## Como desfazer
Só a tarde: `git checkout feat/precisao-desempenho` (tag `backup/2026-10-11-precisao-desempenho`).
O dia todo: `git checkout feat/zonas` (ou a tag `backup/2026-10-10-zonas-teste-teto`). No `.env`, a caixa
da telha está em `ZELO_IGNORAR_4`; para voltar a fila da GPU ao padrão antigo sem mexer no
código: `ZELO_OV_CONFIG=GPU_QUEUE_THROTTLE=MEDIUM`.
