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

## 6. O que falta
- Conferir **no celular**: som da sirene/campainha com o painel aberto (iPhone no silencioso
  e fora dele; Android) e a chegada do aviso de teste.
- Marcar "isto não é pessoa" pela tela (hoje é pelo `ZELO_IGNORAR_<canal>` no `.env`).
- Canal 3: falso no canto de baixo (prateleira), 2 vezes em 10/10; sem caixa no log ainda.
- `ruff` segue bloqueado pelo App Control nesta máquina.

Fontes: [Frigate: filtros de objeto](https://docs.frigate.video/configuration/object_filters),
[FFmpeg: skip_loop_filter no HEVC](https://ffmpeg.org/pipermail/ffmpeg-cvslog/2015-July/092156.html),
[MDN: AudioSession.type](https://developer.mozilla.org/docs/Web/API/AudioSession/type),
[WebKit: áudio no modo silencioso](https://bugs.webkit.org/show_bug.cgi?id=251532),
[Apple: web push no iOS](https://developer.apple.com/forums/thread/732594),
[WebKit: cota de push silencioso](https://webkit.googlesource.com/WebKit/+/108ccb442e40e9705d212e74c1f213e3b5a0ea05).

## Como desfazer
`git checkout feat/zonas` (ou a tag `backup/2026-10-10-zonas-teste-teto`). No `.env`, a caixa
da telha está em `ZELO_IGNORAR_4`; para voltar a fila da GPU ao padrão antigo sem mexer no
código: `ZELO_OV_CONFIG=GPU_QUEUE_THROTTLE=MEDIUM`.
