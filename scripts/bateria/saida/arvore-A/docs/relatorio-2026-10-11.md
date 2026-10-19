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

## 7. Tarde: painel para o celular, latência, alarme sozinho e conexão (branch `feat/painel-celular`)

### 7.1 Painel (skill ui-ux-pro-max; decisões em `docs/specs/painel-celular.md`)
- **Celular:** quatro seções numa barra embaixo (Câmeras · Alarme · Avisos · Ajustes), acima da
  barra do sistema; cabeçalho só com o nome, o estado do alarme e a conexão. Câmeras é só
  imagem: Fotos ou Ao vivo, 1 ou 2 por linha. Tocar numa câmera abre só ela, com o vídeo de
  borda a borda **na proporção do quadro** (antes sobravam faixas pretas dos lados), e os
  controles embaixo. Botões e chaves com 44 px; ícones no lugar de emoji; áreas seguras em
  cima, embaixo e dos lados.
- **PC:** as mesmas seções no cabeçalho, armar/desarmar sempre à mão, grade como antes.
- **Legenda de cada câmera ao vivo** (resolução, fps, codec, decode, encode, inferência,
  det/s, modelo, GPU) à vista também no celular; com duas por linha, só o essencial.
- **"Carregando"** com fundo escuro próprio: sobre uma foto ou o último quadro ele sumia.
- Fora da aba Câmeras o painel não pede vídeo nenhum.
- Peso: JS 85,5 → **87,7 KB** (brotli), CSS 4,2 → 4,9 KB; nenhuma dependência nova.
- Conferido no navegador em 390×844 e em tela larga; antes × depois em
  `medicoes/2026-10-11_painel-celular-antes-depois.jpg`. **No iPhone e no Android de verdade
  falta o usuário conferir** (áreas seguras e toque). A memória do Edge não foi medida de novo.

### 7.2 Latência da detecção (`ZELO_RAPIDO`, padrão ligado)
O alerta esperava até 200 ms pela vez da câmera no ritmo de 5 detecções/s e mais 200 ms pela
segunda inferência que confirma. Nas câmeras que avisam:
- **Acorda no movimento:** com a cena parada há ~1 s, o movimento é olhado a cada 3 quadros
  (0,21 ms cada) e a inferência sai na hora.
- **Confirma logo quem pôs os pés numa zona:** a segunda inferência vem em 66 ms.

Simulado com o `Canal` do runtime e o relógio do vídeo, zona de teste na metade de baixo:

| gravação | alertas de zona (normal → rápido) | os mesmos alertas saem | inferências |
|---|---|---|---|
| canal 2, dia | 8 → 11 | 100 ms antes (mediana; 7 de 7 antes) | +1,7% |
| canal 1, dia | 12 → 19 | 133 ms antes (10 de 12 antes) | +1,5% |
| canal 1, noite | 1 → 1 | 300 ms antes | +0,1% |
| canal 1, calçada com gente parada | 34 → 36 | igual na mediana (15 antes, 11 depois) | — |

- Os **11 alertas a mais** dos dois primeiros são todos pessoas de verdade que atravessaram a
  zona rápido demais para a confirmação de 200 ms (motoqueiros, uma mulher andando);
  conferidos nas fotos. Nenhum falso.
- Custo: 0,21% de um núcleo por câmera parada que avisa. Pilha isolada com 4 câmeras de rua
  cheia, intercalado: 33,2% (desligado) × 35,1% (ligado) de um núcleo, dentro da variação
  entre fases iguais (2,5–3,7 pontos).
- **Testado e tirado:** confirmar em 66 ms também o aviso comum de pessoa/veículo — ele
  espera a trilha andar, e a segunda inferência adiantada o **atrasava**; e acordar a cada
  pausa (somava 23% de inferências no canal 4, com planta ao vento).
- Gateway: o aviso sai antes de a foto ir para o disco (1–3 ms a menos).
- Ao vivo com zona ligada ainda não foi medido (as zonas estavam desligadas no painel).

### 7.3 Estado do alarme sozinho, sem "atualizar" (`apps/gateway/src/vigia.ts`)
**Pedido:** ver ARMADO/DESARMADO de verdade sem clicar, e receber o aviso na hora.
**Pesquisa:** pelo Cloud (ISECNet) a central só responde a pergunta; ela só *avisa* sozinha
um "receptor IP" programado nela (Contact ID, para empresa de monitoramento), o que pediria
mexer na programação da central no local
([manual AMT 2018 E Smart](https://backend.intelbras.com/sites/default/files/2026-07/Manual_Tecnico_AMT_2018_E_SMART_2.pdf),
[driver ISECNet da Elipse](https://docs.elipse.com.br/documents/pt-br/driver/intelbrasisec/latest/intelbrasisec_ptb.pdf)).
Então quem pergunta é o gateway, e o estado chega aos painéis pelo WebSocket que já existia.

- Com **algum painel visível**: lê a central a cada 10 s (`ZELO_ALARME_VIGIA_S`).
- **Sem painel, com celular inscrito que quer o aviso do alarme**: a cada 30 s
  (`ZELO_ALARME_VIGIA_FUNDO_S`) — é o que faz o push "Alarme ARMADO/DESARMADO" sair quando
  armam no teclado do local.
- **Sem um nem outro: nenhum timer.** `0` em qualquer das duas desliga aquela leitura.
- Leitura calada: não pisca "lendo…"; o painel só recebe recado quando o estado muda (ou uma
  vez por minuto, para a hora da leitura). Uma leitura de cada vez. Central ocupada (dono no
  app da Intelbras) não é erro. Sem resposta: avisa só na 3ª falha seguida e espera o dobro a
  cada falha (até 5 min) para não martelar o Cloud. Resumo no log uma vez por hora.
- Armar/desarmar pelo painel ou pela agenda continuam confirmando na hora, como antes.
- De quebra o aviso de pessoa/veículo não espera mais a central: o estado já está lido.

**Medido na central de verdade (só leitura, 12 vezes):** 244 ms cada (237–395), 12 de 12
certas, ≤ 10 ms de CPU por leitura → 0,1% de um núcleo com painel aberto, 0,03% em segundo
plano. Produção com a vigia (3 min por fase, 26s): detector 2,6% / 275 MB parado e 3,2% /
287 MB com 4 ao vivo; gateway 0,0–0,2% / 52–56 MB. Antes, às 14h40: 3,7% e 3,8%; gateway
0,1–0,2% / 60 MB — sem diferença fora do ruído.

**Testes (central de mentira em `apps/gateway/test/central-falsa.ts`; a de verdade não recebeu
nenhum comando):** 5 testes automáticos novos e 14 conferências ponta a ponta numa segunda
pilha: armado "no teclado" → painel mostra ARMADO sozinho em 1,5 s (vigia de teste a 2 s; no
navegador, 0,8 s) e sai o push "Alarme ARMADO"; desarmado com o painel oculto → push em 1,5 s;
sem mudança, nenhum recado nem push repetido; ninguém interessado → 0 conexões em 9 s; central
ocupada 7 s → nenhum erro na tela; desarmar pelo painel → 1 push só.

**Limite honesto:** mudança feita fora do Zelo aparece em até 10 s (painel aberto) ou 30 s
(só push). A cada leitura a central fica ~0,25 s com o Zelo; se o dono abrir o app da
Intelbras nesse instante, o app tenta de novo. São ~2.900 leituras por dia em segundo plano:
se a Intelbras um dia limitar, as duas variáveis acima aumentam o intervalo ou desligam.

### 7.4 Conexão estável
- **Pulso do WebSocket** (ping a cada 30 s): painel que sumiu sem fechar (celular sem bateria,
  rede que caiu) é encerrado em até ~90 s. Sem isso ele continuaria contando como "olhando":
  vídeo aberto no DVR e vigia no ritmo rápido. Testado: painel que não responde saiu em 81 s
  e o painel vivo ao lado continuou conectado.
- **Reconexão na hora** ao voltar à tela ou quando a rede volta (antes esperava o timer de
  1,5 s, que o navegador atrasa com a página oculta). Testado: gateway derrubado e religado
  com o painel aberto → reconectou sozinho, botões de volta.
- Alerta de zona também pelo service worker (push com o painel aberto): toca e mostra a
  faixa mesmo com o WebSocket reconectando; o mesmo alerta pelos dois caminhos toca uma vez.
- **Teste de 20 min na produção** (um painel com as 4 câmeras ao vivo e o alarme acompanhado):
  o WebSocket não caiu nenhuma vez; ~120 leituras da central de verdade, nenhuma falha, 22
  recados de alarme ao painel (um por minuto, a hora da leitura); 10,9–11,7 quadros/s.
- Nada do que mudou abre conexão nova com o DVR nem aumenta o vídeo: a rede do site ficou
  em 2,5 Mbps parado e 3,4 Mbps com 4 ao vivo, como antes.
- **O que derruba o vídeo é o Tailscale trocando de caminho, não o Zelo.** Nesses 20 min o
  vídeo parou 5–6 vezes nos canais 1–3 (até 20 s) e 1 vez no canal 4. Num segundo teste de
  8 min, com a hora de cada parada e o caminho do Tailscale lado a lado: as duas paradas
  (15:47:03 e 15:49:43) caem **no instante em que a conexão com o PC do site passa de
  "direto" para "relay sao"**. O vídeo congela ~8 s, volta um instante, o stream ao vivo
  estoura o prazo de leitura e reconecta: 14–16 s a mais. A conexão direta dura 1–3 min e
  cai de novo. O stream de detecção não chegou a reconectar nesses episódios (se fica sem
  quadro novo durante a troca, não medi). Isso já acontecia (relatório de 09/10: "quedas vêm
  do relay"); o que é novo é saber que é o vai e vem direto ↔ relay.
  **Como estabilizar (rede, fora do código; quem faz é o dono da rede):** abrir a porta
  UDP 41641 no roteador de um dos lados para o PC com Tailscale — a
  [documentação](https://tailscale.com/docs/reference/faq/firewall-ports) diz que isso
  garante conexão direta sempre que possível; esta máquina está atrás de NAT simples sem
  mapeamento de porta (`tailscale netcheck`), então abrir aqui já deve bastar. Conferir depois
  com `tailscale status` (tem de ficar "direct") e repetir o teste de 8 min.

### 7.5 Canal 4 de novo: cumeeira e cano vistos como pessoa (print das 14h55)
- **O que era:** o 26s via "PESSOA" de 30–42% no canto de cima à direita (telhas escuras da
  cumeeira com um cano de PVC na frente). Na gravação das 14h50–14h58: em 97% das inferências
  com confiança ≥ 0,15 e em 13% acima de 0,35 (aí entra na tela e fica). O 26n não vê.
- **Correção:** caixa `0.813,0.0,0.187,0.376` no `ZELO_IGNORAR_4`. Na gravação: 20 → 0
  detecções ≥ 0,35 no canto. Nas outras 6 gravações do canal 4 (81 trilhas de pessoa):
  nenhuma começa em cima dessa caixa. Custo zero.
- **Regra geral testada e rejeitada:** "pessoa de confiança média (< 0,5) só entra se houver
  movimento dentro da caixa". Em 14 gravações (562 trilhas de pessoa): com limiar de 10% da
  caixa, 10 trilhas nunca entrariam e 7 atrasariam — 16 delas **gente de verdade** parada
  (atrás da árvore, no fundo do corredor à noite); com 2%, ainda 5 pessoas, e o canto do
  telhado passaria (a luz mexe até 6% da caixa). Gente parada e telhado não se separam por
  movimento: fica a caixa a ignorar, que só esconde o que coincide com ela.
- Pelo painel dá para fazer o mesmo sem `.env`: na tela da câmera, "não é pessoa" e tocar
  na caixa.

### 7.6 Atalho: o Windows passou a bloquear o `turbo.exe`
Às 15h04 o Smart App Control começou a bloquear o `turbo.exe` (não assinado; evento 3077,
igual ao PyAV em 09/10). O atalho rodava `turbo run build` antes de subir e parou em "Falha
no build" — **a produção ficou ~3 min fora do ar** até eu subir o gateway direto.
- `scripts/start.cmd` agora chama `scripts/build-se-mudou.mjs`: só o node (assinado) compara
  as datas das fontes com as do build e reconstrói com o vite/tsup de cada app o que mudou.
  Nada mudou: 0,09 s e nenhum processo a mais (o turbo levava ~1 s). Gateway mudou: 1,1 s;
  painel: 5 s. Build que falha com um anterior no lugar: avisa e sobe com o anterior.
- `pnpm build` passou a usar o mesmo script. `pnpm dev`/`pnpm start` ainda são do turbo e
  **não rodam nesta máquina** enquanto o bloqueio durar.

## 8. Noite: ao vivo em rede móvel (4G) e quedas de câmera (branch `feat/video-4g`)

Spec: `docs/specs/video-rede-movel.md`. Pedido: o vídeo está fluido em rede normal e ruim no 4G
da Vivo; otimizar para 2, 4 e 8 câmeras sem perder nada no PC, e investigar as quedas.
Teste de velocidade do aparelho (iPhone 11, Vivo LTE): 63,6 Mbps de descida, ping 62 ms parado
e **604 ms com a rede carregada**.

### 8.1 O que se descobriu
- **O ao vivo pesava 10 vezes mais do que o DVR manda.** Substream de verdade (12 s do
  canal 1): H.264 High, 352×240, 15 q/s, **194 kbps**, quadro-chave a cada 2 s. O Zelo o
  decodificava e mandava em JPEG: 20,6 KB × 12 q/s = **~1.980 kbps** por câmera. Baixar a
  qualidade do JPEG rende pouco (q40: 13,3 KB; q30: 11,2 KB).
- **O atraso crescia onde o gateway não via** (depois da fila do Node): numa rede de teste de
  8 Mbps, 4 câmeras chegavam com 4,3 s de atraso, e o recado de alerta/alarme, que vai na
  mesma conexão, com 4,4 s; em 3 Mbps, 11,7 s; em 1 Mbps o recado nem chegava em 25 s.
- A banda do aparelho (63 Mbps) e a subida deste PC (~64 Mbps, medida) sobram. O gargalo
  provável é o relay do Tailscale: a documentação diz que os relays (DERP) limitam a vazão, e
  atrás do NAT da operadora o celular costuma não fechar conexão direta.

### 8.2 O que mudou
1. **Ao vivo econômico no celular:** o H.264 do DVR vai ao painel como veio, e o navegador
   decodifica (WebCodecs). Mesmas caixas, zonas e legenda; 15 q/s em vez de 12; imagem sem
   recompressão. Escolha por aparelho em Ajustes (Automático = econômico no celular, normal
   no PC). Se o aparelho não decodificar, volta sozinho ao JPEG.
2. **Controle de atraso por painel** (`gateway/src/fluxo.ts`): o painel confirma o que recebeu
   e o gateway só manda o vídeo que cabe; o resto é descartado, não enfileirado. Vale para o
   JPEG do PC também (em rede boa não descarta nada).
3. **Reconexão das câmeras:** a espera antes de religar dobrava a cada queda e nunca voltava
   ao começo (até 15 s à toa por queda); agora quem vinha funcionando religa em 0,3 s. Prazo
   de leitura do ao vivo 8 → 5 s (o da detecção fica em 8 s).
4. **Cão de guarda do detector** (seção 8.8).

### 8.3 Antes × depois (8 câmeras lendo gravações, 4 com detecção, avisos e zonas; 20–25 s por caso)
Rede de mentira: banda limitada, atraso por sentido (40/70/120 ms) e engasgos (0,4 s a cada
~6 s no "médio"; 0,8 s a cada ~4 s no "ruim"). Cada célula: quadros/s por câmera · atraso
mediano de cada quadro.

| rede | câmeras | antes (JPEG) | agora no PC (JPEG) | agora no celular (H.264) | dados antes → celular |
|---|---|---|---|---|---|
| sem limite | 2 | 12,2 q/s · 1 ms | 12,7 q/s · 2 ms | 15,8 q/s · 0 ms | 2,81 → 0,48 Mbps |
| sem limite | 4 | 11,9 q/s · 1 ms | 12,9 q/s · 2 ms | 15,9 q/s · 0 ms | 6,76 → 1,04 Mbps |
| sem limite | 8 | 11,9 q/s · 2 ms | 12,7 q/s · 1 ms | 15,7 q/s · 0 ms | 12,85 → 2,03 Mbps |
| 4G bom 8 Mbps | 2 | 11,9 q/s · 50 ms | 12,7 q/s · 49 ms | 15,6 q/s · 45 ms | 2,75 → 0,47 Mbps |
| 4G bom 8 Mbps | 4 | 9,5 q/s · 4,3 s | 9,6 q/s · 322 ms | 15,6 q/s · 50 ms | 5,34 → 1,02 Mbps |
| 4G bom 8 Mbps | 8 | 4,8 q/s · 4,7 s | 5,2 q/s · 324 ms | 16 q/s · 48 ms | 5,09 → 2,05 Mbps |
| 4G médio 3 Mbps | 2 | 7,7 q/s · 6,7 s | 8,2 q/s · 267 ms | 16,3 q/s · 82 ms | 1,78 → 0,5 Mbps |
| 4G médio 3 Mbps | 4 | 3 q/s · 11,7 s | 3,3 q/s · 254 ms | 16 q/s · 82 ms | 1,7 → 1,05 Mbps |
| 4G médio 3 Mbps | 8 | 1,7 q/s · 12,9 s | 1,9 q/s · 288 ms | 15,7 q/s · 83 ms | 1,83 → 1,99 Mbps |
| 4G ruim 1 Mbps | 2 | 2,4 q/s · 16,1 s | 2,2 q/s · 439 ms | 10,5 q/s · 134 ms | 0,55 → 0,34 Mbps |
| 4G ruim 1 Mbps | 4 | 0,8 q/s · 16,6 s | 0,9 q/s · 412 ms | 5,7 q/s · 1,1 s | 0,46 → 0,46 Mbps |
| 4G ruim 1 Mbps | 8 | 0,5 q/s · 18,9 s | 0,5 q/s · 429 ms | 3 q/s · 1,1 s | 0,51 → 0,55 Mbps |

Recado de controle (o caminho do alerta de zona e do estado do alarme no painel aberto), com
o vídeo correndo:

| rede | câmeras | antes | agora (JPEG) | agora (H.264) |
|---|---|---|---|---|
| 4G bom 8 Mbps | 4 | 4,4 s | 375 ms | 92 ms |
| 4G bom 8 Mbps | 8 | 4,9 s | 449 ms | 93 ms |
| 4G médio 3 Mbps | 2 | 6,2 s | 354 ms | 155 ms |
| 4G médio 3 Mbps | 4 | 11,3 s | 430 ms | 154 ms |
| 4G médio 3 Mbps | 8 | 15,2 s | 335 ms | 156 ms |
| 4G ruim 1 Mbps | 2 | não chegou | 709 ms | 371 ms |
| 4G ruim 1 Mbps | 4 | não chegou | 507 ms | 784 ms |
| 4G ruim 1 Mbps | 8 | não chegou | 510 ms | 911 ms |

- **Rede sem limite (o PC): igual a antes** — 12,7–12,9 q/s, 1–2 ms, nenhum buraco.
- **Push não passa por aqui:** o aviso no celular sai do gateway direto para a Apple/Google
  e não depende da rede do painel. O que melhorou foi o alerta **dentro do painel aberto**.
- Detector com 8 ao vivo, só painel econômico: ~55% contra ~72% de um núcleo no JPEG (uma
  medida de 20 s por caso; o ruído é alto).
- Em 1 Mbps, 4 câmeras em H.264 já não cabem (~1 Mbps): algumas congelam até o próximo
  quadro-chave e a pior câmera chega a ficar sem vídeo. O atraso continua preso em ~1 s.

### 8.4 Conferido no painel de verdade
- Navegador emulando celular, pela rede de 3 Mbps, pilha de teste: 8 câmeras ao vivo em
  H.264, caixas e zonas desenhadas, legenda "352×240 · 15 fps · H264", sem erro no console.
- **Produção, DVR de verdade** (18h40): 4 câmeras em H.264 a 14–15,6 q/s, caixa "CARRO 76%"
  no lugar, alarme ARMADO no cabeçalho. Pacotes do DVR: quadro-chave de 11,6 KB, demais 1–2 KB.
- **Não testado: iPhone.** O decodificador foi conferido só no Chromium. O Safari tem
  WebCodecs desde o 16.4; se não decodificar, o painel volta ao JPEG sozinho (com o controle
  de atraso).

### 8.5 Quedas de câmera
- 16h30–16h42, produção: 5 trocas do Tailscale de "direto" para "relay" em 12 min; a cada
  uma o vídeo parou ~8 s e os streams religaram (14–20 s). Às 16h39 a troca derrubou também
  o stream de **detecção** dos canais 2 e 3 (~20 s sem detectar).
- **Depois da correção** (19h30–19h42, 2 trocas): numa troca simples o ao vivo voltou em ~15 s (antes 22–28 s); numa troca dupla (relay → direto → relay em 15 s) dois canais ficaram 25 s. O stream de detecção ainda cai em parte das trocas (2 de 4 canais numa, os 4 na outra) e fica ~10–20 s sem detectar; com prazo de leitura de 5 s ele caía em todas, por isso ficou em 8 s na detecção e 5 s só no ao vivo. Amostra pequena: 2 a 5 trocas por rodada.
- O que resolve de vez é a rede: **abrir a porta UDP 41641 no roteador deste PC** (seção
  7.4). Serve para o site e para o celular no 4G.

### 8.6 Produção depois de tudo
Às 18h40 (3 min por fase, anoitecendo, PC em JPEG): detector 4,2% / 293 MB parado e 3,8% / 294 MB com 4 ao vivo; gateway 0,2% / 58 MB nas duas fases; 11–11,8 quadros/s. À tarde (15h17): 2,6% / 275 MB e 3,2% / 287 MB; gateway 0,0–0,2% / 52–56 MB. Horários diferentes, não é A/B: está na faixa do dia (14h40: 3,7% e 3,8%). Medido antes do ajuste de prazo por stream e do cão de guarda (uma conta a cada 5 s).

### 8.7 Peso e testes
- JS do painel: 87,7 → 90,0 KB (brotli; limite 100). Nenhuma dependência nova.
- Testes: gateway 18 → 29 (11 novos do controle de atraso, com rede simulada); detector +2
  (cão de guarda).
- Ferramentas no repositório: `scripts/rede4g.mjs` (rede de mentira) e `scripts/medir4g.mjs`.

### 8.8 Detector parado na partida: 16 min sem detecção na produção (18h59–19h15)
- **O que aconteceu:** depois do reinício das 18h59 (para aplicar o prazo de leitura por
  stream), o detector subiu, carregou o modelo e **parou**: processo vivo, 8,5 s de CPU em
  15 min, nenhum vídeo, nenhuma detecção. Só percebi às 19h14, quando o monitor de quedas
  voltou vazio. Reiniciei às 19h15 e voltou. O mesmo tinha acontecido uma vez na pilha de
  teste (16h52), também logo depois de subir.
- **Causa: não achei.** Em 19 partidas seguidas da pilha de teste, com despejo das threads
  ligado, não se repetiu. Só aconteceu com o código novo do detector desta branch (leitura
  por pacote, prazo em dupla); antes de hoje à noite nunca tinha sido visto.
- **O que foi feito:** cão de guarda no detector (`__main__._vigia`). Stream aberto sempre
  dá sinal (chega pacote, ou a leitura estoura o prazo e ele tenta de novo); se algum fica
  45 s sem sinal — ou o Python inteiro para —, um temporizador que não depende do Python
  despeja a pilha de todas as threads no registro e encerra o processo; o gateway o religa em
  segundos. Recuperação em até ~90 s em vez de nunca, e o registro passa a dizer onde travou.
  Testado com um stream travado de propósito (`tests/test_vigia.py`). `ZELO_VIGIA_DETECTOR=0`
  desliga.
- **Risco que fica:** a causa continua desconhecida; o cão de guarda cura o sintoma. Se
  aparecer `Timeout` seguido de `Thread 0x…` no registro do gateway, é ele agindo: guardar
  esse trecho.

## 9. O que falta
- Conferir **no celular**: som da sirene/campainha com o painel aberto (iPhone no silencioso
  e fora dele; Android), a chegada do aviso de teste e o painel com o canvas em software.
- A latência nova do push foi medida até a Apple aceitar o pedido; o tempo até o aviso
  aparecer na tela do iPhone (entrega da Apple ao aparelho) não foi cronometrado.
- 8 câmeras no local: rede do site e GPU com 8 streams de verdade, antes de
  `ZELO_MAX_DETECCOES=8`.
- Canal 3: falso no canto de baixo (prateleira), 2 vezes em 10/10; quando voltar, marcar pela
  tela com **não é pessoa**.
- `ruff` segue bloqueado pelo App Control nesta máquina; desde as 15h04, o `turbo.exe` também.
- **Painel novo no iPhone e no Android** (áreas seguras, toque, legenda das câmeras): só foi
  conferido no navegador do PC em tamanho de celular.
- **Alarme de verdade:** armar/desarmar pelo teclado do local e ver o painel mudar sozinho e
  o push chegar. Na central de verdade só houve leitura; a mudança foi testada com a central
  de mentira.
- **Vídeo que congela:** abrir a porta UDP 41641 no roteador (seção 7.4) e repetir o teste
  de 8 min; o código não resolve o vai e vem do Tailscale.
- `ZELO_RAPIDO` com zona ligada ao vivo, à noite: custo medido só em simulação e na segunda
  pilha.
- **Ao vivo econômico no iPhone e no Android de verdade, no 4G:** abrir 2, 4 e as câmeras
  todas; em Ajustes tem de aparecer "Em uso agora: econômico".
- **Como o celular chega a este PC pelo Tailscale** ("Direct" ou "Relay" no app): se for
  relay, a porta UDP 41641 é o que mais ajuda.

Fontes: [Tailscale: desempenho ruim entre aparelhos (relay limita a vazão)](https://tailscale.com/kb/1638/poor-performance-tailnet),
[W3C: registro AVC do WebCodecs](https://www.w3.org/TR/2021/WD-webcodecs-avc-codec-registration-20210817/),
[Tailscale: portas do firewall](https://tailscale.com/docs/reference/faq/firewall-ports),
[Tailscale: tipos de conexão](https://tailscale.com/kb/1257/connection-types),
[Intelbras: manual técnico AMT 2018 E Smart](https://backend.intelbras.com/sites/default/files/2026-07/Manual_Tecnico_AMT_2018_E_SMART_2.pdf),
[Elipse: driver ISECNet](https://docs.elipse.com.br/documents/pt-br/driver/intelbrasisec/latest/intelbrasisec_ptb.pdf),
[Frigate: filtros de objeto](https://docs.frigate.video/configuration/object_filters),
[FFmpeg: skip_loop_filter no HEVC](https://ffmpeg.org/pipermail/ffmpeg-cvslog/2015-July/092156.html),
[MDN: AudioSession.type](https://developer.mozilla.org/docs/Web/API/AudioSession/type),
[WebKit: áudio no modo silencioso](https://bugs.webkit.org/show_bug.cgi?id=251532),
[Apple: web push no iOS](https://developer.apple.com/forums/thread/732594),
[WebKit: cota de push silencioso](https://webkit.googlesource.com/WebKit/+/108ccb442e40e9705d212e74c1f213e3b5a0ea05),
[RFC 8030, Web Push](https://datatracker.ietf.org/doc/html/rfc8030),
[MDN: willReadFrequently](https://developer.mozilla.org/docs/Web/API/HTMLCanvasElement/getContext).

## Como desfazer
Só o ao vivo em rede móvel: `git checkout feat/painel-celular` (tag
`backup/2026-10-11-antes-video-4g`). Sem voltar o código: em Ajustes, "Vídeo ao vivo neste
aparelho" → Normal (o aparelho volta ao JPEG).
Só o painel para celular, a vigia do alarme e o `ZELO_RAPIDO`: `git checkout feat/avisos-perfil`
(tag `backup/2026-10-11-antes-painel-celular`). Sem voltar o código: `ZELO_RAPIDO=0`,
`ZELO_ALARME_VIGIA_S=0` e `ZELO_ALARME_VIGIA_FUNDO_S=0` no `.env`. A caixa da cumeeira é a
terceira do `ZELO_IGNORAR_4`. O atalho sem turbo (`scripts/start.cmd`) **não deve voltar**
nesta máquina: o `turbo.exe` está bloqueado pelo Windows.
A tarde anterior: `git checkout feat/precisao-desempenho` (tag `backup/2026-10-11-precisao-desempenho`).
O dia todo: `git checkout feat/zonas` (ou a tag `backup/2026-10-10-zonas-teste-teto`). No `.env`, a caixa
da telha está em `ZELO_IGNORAR_4`; para voltar a fila da GPU ao padrão antigo sem mexer no
código: `ZELO_OV_CONFIG=GPU_QUEUE_THROTTLE=MEDIUM`.
