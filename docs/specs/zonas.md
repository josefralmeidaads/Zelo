# Spec: zonas de invasão e campainha + avisos por objeto

Branch `feat/zonas` (rollback: tag `backup/2026-10-10-antes-zonas`).

## Pedido (usuário, 10/10 noite)
- Avisos de pessoa e veículo **na hora** em que o objeto é identificado; parado não repete;
  cada objeto novo = aviso inédito; **teto maior** ("passa muita coisa sem ser notificado").
- Zonas desenhadas à mão **por pontos** na tela da câmera (PC e celular): **Invasão** (vermelha)
  e **Campainha**; 0, 1 ou 2 por câmera; salvar e apagar.
- Pessoa entrando na zona: alerta **imediato** com **foto de perto**, nome da câmera, **sirene**
  (invasão) ou **campainha**, no PC e no celular.

## Como ficou
**Detector** (`avisos.py`, `AvisosCamera`):
- Trilhas por objeto (IoU, associação única). Pessoa: aviso quando a trilha se confirma (2 das
  3 primeiras inferências, ~0,4 s), com a foto daquele quadro. Vários novos no mesmo instante =
  um aviso com todos na foto. Parado não repete. Veículo só se andou (estacionado nunca).
- Teto: 60 avisos por câmera e grupo a cada 10 min (era 6) — só contra rajada de falsos.
- Zona: os **pés** (base da caixa) dentro do polígono por 2 inferências seguidas → alerta na
  entrada, uma vez por pessoa; a zona descansa 60 s depois de alertar. Foto de perto (só a
  pessoa, margem 15%). Pés e transição de entrada: o mesmo que Frigate e Intel DL Streamer.
- Zonas valem **sempre** (independem do alarme e do "avisos"); precisam da detecção ligada.

**Gateway**: zonas salvas em `.zelo-estado.json` (validação: 3–24 pontos em 0–1); alerta →
push para os aparelhos (título "🚨 INVASÃO — Canal 4" / "🔔 Campainha — Canal 1") + mensagem
`alerta` para os painéis abertos.

**Painel**: tela da câmera → "zonas" → escolher Invasão/Campainha, tocar na imagem para marcar
os cantos (mín. 3), desfazer, Salvar, apagar zona, cancelar. Zonas desenhadas no próprio canvas
(alinhadas com as caixas, custo de um polígono por quadro). Alerta com o painel aberto: banner
com a foto + **sirene ou campainha sintetizadas** (WebAudio, sem arquivo).

**Celular com o app fechado**: a web **não permite som personalizado em push** (Android, iPhone
e PC tocam o som padrão do sistema). No Android a vibração muda (longa e repetida na invasão,
"dim-dom" na campainha) e a invasão fica na tela até tocar. No iPhone, som e vibração padrão.

## Ligar/desligar zona e botões de teste (10/10, 21h)

Pedido: de dia só a campainha no canal 3, de noite a invasão também — sem apagar o desenho; e
dois botões para conferir o alerta de ponta a ponta.

- **Chave por zona** (barra "Zonas" na tela da câmera): ligada/desligada. A zona desligada
  continua salva e aparece **tracejada**; o gateway nem a manda ao detector (custo zero, não
  só "ignorada"). Guardado em `.zelo-estado.json` (`zonasDesligadas`), igual em todos os
  painéis. Mensagem `zonaLigar`; `ZonasMsg.desligadas`.
- **testar campainha / testar invasão**: o mesmo caminho do alerta de verdade — push para os
  aparelhos inscritos (mesma vibração, invasão fica na tela), banner + sirene/campainha nos
  painéis abertos — com o texto "TESTE" e a **foto de agora** da câmera, recortada na zona
  (contorno desenhado). O detector tira a foto do próximo quadro do stream de detecção (720p);
  sem stream aberto (DVR fora do ar) o gateway usa a última foto guardada em 4 s. Toque duplo
  em menos de 3 s não repete. Medido: do toque ao alerta, 17–62 ms.

## Teto de avisos, medido (10/10, 22h)

Pior caso sintético: 4 câmeras com detecção, pessoas + veículos marcados e as 2 zonas ligadas
em cada uma (8 zonas), 6 pessoas e 2 carros atravessando cada câmera sem parar, 30 min.

| | por minuto |
|---|---|
| avisos de pessoa/veículo (60 por câmera e grupo a cada 10 min) | 48 |
| trocas silenciosas na saída ("ficou X", melhor foto) | 48 |
| alertas de zona (1 por zona por minuto) | 8 |
| **total** | **104** |

- Detector no teto: 0,75 ms por inferência com as fotos (1,5% de **um** núcleo, 4 câmeras);
  dia normal nas gravações: 0,03–0,11 ms.
- Gateway no teto: 3,6 ms de CPU por aviso com 1 aparelho (+0,45 ms por aparelho a mais) =
  0,6% de um núcleo. Era 4,7 ms: o token VAPID passou a ser reaproveitado por 1 h (RFC 8292
  permite; a Apple pede o mesmo token por ~1 h) e a pasta de fotos deixou de ser listada a
  cada aviso.
- Limite de fora: FCM (Android/Chrome) aceita 240 mensagens por minuto e 5.000 por hora por
  aparelho; a Apple não publica o número do web push. O teto do Zelo (104/min) fica abaixo.
- Alerta de zona nas gravações: sai **0,2 s** (uma inferência) depois de os pés entrarem.

Corrigido no caminho, com as gravações e a olho:
- **Fila pelo mesmo caminho**: quem vinha atrás herdava a trilha de quem já tinha passado e
  não era avisado (no teste de carga os avisos de pessoa paravam depois de 45 s). A associação
  agora compara com a caixa **prevista** (como o SORT). Nas gravações de dia: +1 pessoa e +1–3
  veículos por 8 min, todos objetos reais que antes passavam sem aviso (motoqueiro atrás de
  carro, caminhonete, carro ao fundo).
- **Segunda pessoa durante o descanso da zona**: ficava marcada como "já alertada" e nunca
  alertava. Agora, se ainda estiver dentro quando o descanso de 60 s acabar, alerta.
- **Foto de perto nítida**: o recorte de uma pessoa ao longe tem ~100×250 pixels; é ampliado
  aqui (cúbica, até 3×), com máscara de nitidez e JPEG 90 (2–4 ms, só no instante do alerta).

## 11/10: zonas nos avisos, pessoa parada e som no celular

- **Avisos → Zonas** (por câmera com zona desenhada): ligada por padrão; desligada, o alerta
  de zona só toca e aparece nos painéis abertos, sem push. `GruposAviso.zonas`.
- **Pessoa parada que pisca** dentro da zona (falso fixo) é a mesma trilha por 30 min: um
  alerta só, em vez de um por minuto. Quem entra andando alerta na hora, como antes.
- **Custo real** (4 câmeras com vídeo de rua cheia, 8 zonas, 38 avisos/min): +4 pontos de um
  núcleo no detector, 0,3% no gateway; alerta de zona no serviço de push 26–34 ms depois do
  quadro (pior 61 ms), mais 0,2 s de confirmação.
- **Som no celular**: ver `apps/panel/src/lib/som.ts`. Falta conferir no aparelho.

## 12/10: alerta no toque, zona até a borda da imagem e foto de perto

Pedido: "somente quando a pessoa tocar a área disparar o alarme das zonas", com o push e a foto
de perto imediatos, e menos atraso. Relatório: `docs/relatorio-2026-10-12-ultra.md`.

- **Alerta na 1ª inferência com os pés dentro** para quem já vinha sendo seguido fora da zona
  (`avisos.ZONA_NA_HORA`). A 2ª inferência só protegia da caixa que nasce do nada dentro da
  zona; para quem veio andando era espera. Continua valendo a regra das 2 inferências para
  quem **aparece já dentro** e para o toque **rente à borda** (pés a menos de 1,5% do quadro
  da linha, `NA_HORA_FOLGA`: o tremor da caixa de quem está parado é ~1%); nesses casos a 2ª
  vem em 66 ms.
- **Ritmo rápido junto da borda** (`MARGEM_ZONA` = 6% do quadro): com alguém ainda não
  alertado chegando perto de uma zona que pode alertar, a inferência seguinte vem em 2 quadros
  em vez de 200 ms. É inferência a mais e **não deixa rastro**: a vez regular não muda de
  lugar, o aviso comum e a histerese não a contam. No máximo 8 seguidas
  (`camera.RAJADA_MAX`); zona descansando (acabou de alertar) não acelera.
- **Zona até a borda da imagem**: vértice a menos de 2,5% da borda vai para a borda, e os pés
  cortados pela borda de baixo contam como dentro. Antes, quem estava mais perto da câmera
  (caixa cortada embaixo, pés em y = 1,0) só alertava por acaso do arredondamento.
- **Foto de perto**: enquanto a pessoa se aproxima (1,6× a área da última foto, no máximo 3
  por visita, 0,8 s entre elas), o detector manda outra foto (`fase: "perto"`); o gateway só
  troca o arquivo — nenhuma notificação a mais. Quem toca no aviso vê a foto de perto.
- **Desligar:** `ZELO_ZONA_CEDO=0` (volta à regra das 2 inferências) e `ZELO_FOTO_PERTO=0`.
- **Medido** (código anterior × novo, as mesmas gravações, 3 desenhos de zona): ver o relatório.
  Nenhum alerta perdido; todo alerta a mais conferido a olho é pessoa de verdade com os pés na
  zona (quem cruza depressa e quem está colado na câmera).

Fontes: [RFC 8292, VAPID](https://datatracker.ietf.org/doc/html/rfc8292),
[FCM: limites por aparelho](https://firebase.google.com/docs/cloud-messaging/throttling-and-quotas),
[Apple: mesmo token por ~1 h](https://developer.apple.com/forums/thread/86288),
[Chrome: limites de web push](https://developer.chrome.com/blog/web-push-rate-limits),
[OneSignal: sons personalizados não existem em web push](https://documentation.onesignal.com/docs/customize-notification-sounds),
[Pushpad: som em web push](https://pushpad.xyz/blog/sound-on-web-push-notifications),
[Frigate: zonas pelo ponto da base da caixa](https://git.laurivan.com/Mirrors/blakeblackshear.frigate/commit/8cc7acd5912c3d0a058fb9e50185b357dc6de7dd),
[PeekingDuck: zone counting](https://peekingduck.readthedocs.io/en/stable/use_cases/zone_counting.html),
[Intel: intrusion detection](https://huggingface.co/Intel/intrusion-detection).
