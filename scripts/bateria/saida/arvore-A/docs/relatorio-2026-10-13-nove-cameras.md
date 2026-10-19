# Relatório — 13/10/2026 (manhã): pronto para 9 câmeras

Branch `feat/nove-cameras`. Rollback: tag `backup/2026-10-13-antes-nove-cameras`.
Spec: `docs/specs/nove-cameras.md`. Ferramentas: `scripts/bateria/` (skill `zelo-bateria`).

Pedido: o cliente vai instalar mais 3 câmeras (duas tipo CareCam, uma tipo Intelbras). Deixar
o sistema pronto e medido com **9 câmeras ao vivo, 4 detectando, com avisos e zonas**, sem
perder desempenho nem precisão; aviso de cachorro com "Não é cachorro"; rever caminhão e
carreta; reduzir o tempo de volta depois de queda; pesquisar saídas além do Tailscale.

## 1. Como foi medido

Pilha de teste isolada (porta 4801, `scripts/bateria/pilha9.mjs`), **buildada**, com a
produção rodando ao lado: 1–4 = gravações do DVR (720p H.265 + substream), 5–7 = tipo
CareCam (um stream 640×360 por RTSP), 8–9 = tipo Intelbras avulsa (dois streams por RTSP).
Detectam 1, 2, 3 e 5 (a 5 com cachorro), todas com avisos e duas zonas; push falso local
mede o atraso de cada aviso.

**Lição da rodada:** a primeira bateria "antes" (7h20) e a "depois" (8h00) deram a CPU do
detector pela metade — mas a máquina estava mais carregada às 7h20 (painel da produção
aberto, duas gravações em curso). Por isso a comparação que vale é a **intercalada**
(`ab-novo.sh`: A, B, A, B, A, B no mesmo build, ligando e desligando as mudanças por
variável). Os números da bateria das 7h20 não são usados como "antes".

## 2. O que as 9 câmeras entregam hoje (código novo; dia / noite)

Quadros por segundo por câmera (pior segundo entre parênteses), 30 s por medida:

| Rede | Vídeo normal (JPEG) | Econômico (H.264) | Painel em "Automático" no PC |
|---|---|---|---|
| Sem limite (cabo/Wi-Fi) | 15,5 (14) / 15,5 (15) — 19,6 / 14,6 Mbps | 15,5 (15) / 15,4 (15) — 2,1 Mbps | fica no normal |
| 5G 50 Mbps | 15,3 (14) / 15,3 (14) | 15,4 (14) / 15,3 (14) | fica no normal |
| 4G bom 8 Mbps | 4,6 / 6,2 (não cabe) | 15,4 (14) / 15,3 (14), atraso 47 ms | passa ao econômico em 8 s: **15,3 (14)** |
| 4G médio 3 Mbps | 1,9 / 2,5 | 14,7 / 15,2 (segundos abaixo de 11: 38 e 26 de 261) | **11,6 / 15,4** |
| 4G ruim 1 Mbps | 0,5 / 0,7 | 2,6 / 2,5 (9 câmeras pedem 2 Mbps) | — |

Recursos com as 9 ao vivo (dia / noite): máquina 17% / 15% de CPU no normal, 15% / 9% no
econômico; câmeras fechadas (só as 4 detecções) 12% / 11%; GPU do detector 4–12%; RAM do
detector 257–357 MB; gateway 63–68 MB.

Avisos com as 9 ao vivo (233 avisos): do evento ao push **20 ms** de mediana (95% em 37 ms,
pior 61); campainha 29 ms (pior 44); invasão 20 ms (pior 43).

Leitura: em cabo, Wi-Fi, 5G e 4G bom as 9 câmeras ficam em 14–15 quadros/s no pior segundo.
O mínimo de 11 só não se sustenta em 4G de 3 Mbps de dia (9 câmeras gastam 2 Mbps de vídeo e
os quadros-chave vêm em rajada) e em 1 Mbps — aí o caminho é abrir menos câmeras.

## 3. Antes × depois, intercalado (3 rodadas de cada, 9 câmeras, sem limite de rede, dia)

| | Como era (A) | Como ficou (B) |
|---|---|---|
| Vídeo normal: quadros/s (pior segundo) | 15,5 (14) | 15,5 (14) |
| Vídeo normal: dados | 33,7 Mbps | **19,7 Mbps (−42%)** |
| Vídeo normal: CPU do detector (3 rodadas) | 45,6 · 41,2 · 36,6 | 32,7 · 37,8 · 39,1 (média −11%; dentro do ruído numa rodada) |
| Vídeo normal: atraso do quadro | 1 ms | 1 ms |
| Econômico: quadros/s (pior segundo) | 15,5 (15) | 15,4 (15) |
| Econômico: dados | 2,03 Mbps | 2,03 Mbps |
| Econômico: CPU do detector | 28,5 · 28,7 · 33,6 | 30,1 · 31,5 · 39,2 (igual, no ruído) |
| RAM do detector | 255 MB | 255 MB |
| GPU do detector | 4–7% | 4–5% |
| Aviso: evento → push (mediana / 95%) | 21 / 34 ms | 18 / 30 ms |
| Alerta de campainha / invasão | 29 / 26 ms | 29 / 24 ms |

O ganho do vídeo normal vem de a resolução automática usar 352 px quando há 6 ou mais
câmeras na tela (as três de 640×360 sozinhas eram 14 Mbps). Nada piorou.

## 4. Volta depois de queda (A/B intercalado, `ab-quedas.sh`)

Câmeras RTSP de mentira derrubadas por 4, 7 e 12 s; tempo entre a câmera voltar a aceitar
conexão e o vídeo voltar (5 streams, 2 rodadas):

| | Reabrir às cegas (como era) | Sonda de caminho (como ficou) |
|---|---|---|
| 6 quedas | 4,9 · 11,8 · 0,9 · 6,1 · 12,8 · 2,7 s | 0,51 · 0,42 · 0,50 · 0,45 · 0,48 · 0,47 s |
| mediana / pior | 5,5 s / 12,8 s | **0,48 s / 0,51 s** |

Antes o stream reabria depois de esperas que cresciam (0,3 → 2 → 4 → 8 → 15 s) e voltava
quando a sorte ajudava. Agora manda um pedido de conexão a cada 0,3 s e reabre no instante em
que a câmera responde. É o cenário de câmera Wi-Fi que reinicia ou perde o sinal — o das
câmeras novas.

**Produção, 7h19–7h30 de 13/10 (antes da mudança):** 6 momentos de queda, 35 streams; cada um
ficou 3–4 s esperando o prazo de leitura e mais 1,1–2,5 s reabrindo. Nesses o caminho já
tinha voltado quando o prazo venceu, então a sonda muda pouco (tira 0,25 s de espera fixa); ela
ganha quando o caminho ainda está morto no fim do prazo. Pela pesquisa (seção 7) o Tailscale
fica até ~6,5 s só no caminho morto antes de usar o relay: é um relógio dele, não do Zelo.

## 5. Precisão

**Caminhão.** Conferência a olho de 24 "caminhões" sorteados nas gravações do canal 1 (hoje e
dias anteriores): 6 eram caminhão; os outros, caminhonete, furgão, SUV e trator com carreta
agrícola. O "truck" do COCO inclui picape. Regra nova (`porte.py`): cada câmera aprende a
altura de um carro por faixa da imagem e só rotula CAMINHÃO/CARRETA quem tem ≥ 1,55× essa
altura, confiança ≥ 0,5 e caixa ≥ 8% do quadro. Calibração em 172 "trucks": picapes/furgões
0,8–1,3; trator 1,48; caminhões inteiros ≥ 1,68. Na folha de 48 recortes, com a regra: nenhum
engano rotulado; ficam sem rótulo (veículo) o guincho (1,38), o trator e caminhão cortado
pela borda (até entrar inteiro). O ônibus ao longe que saiu "caminhão" na chácara às 6h54
deixa de ser rotulado (caixa de 5% do quadro). Por dentro continuam CARRO: avisos e zonas
não mudam.

**Cachorro.** Agora avisa (só nas câmeras com essa detecção) e o cartão do aviso tem "Não é
cachorro". Regra: quem anda avisa; parado só com confiança ≥ 0,6 e 1,6 s visto (pedra e toco
não avisam). 14 min da câmera da chácara gravados hoje cedo: nenhum cachorro e nenhum falso.
**Continua sem validação com cachorro de verdade.**

**Carreta.** Sem gravação com carreta: continua heurística (comprida e larga), agora também
sujeita ao porte.

**Moto ao lado do caminhão (12/10, 22h22, canal 1).** Trecho baixado do DVR (22h20–22h24):
o modelo da noite não vê moto nem com limiar 0,12. Sem solução nesta rodada.

**Carrinho de mão do canal 2** (saía MOTO 41%): o lugar foi marcado como "não é veículo" na
produção.

## 6. O que mudou no código

| Mudança | Onde | Desliga com |
|---|---|---|
| Teto de 9 câmeras, grade 3×3 | `config.MAX_CAMERAS`, `App.tsx` | — |
| Sonda de caminho depois de queda | `camera.sonda_caminho` | `ZELO_CAMINHO_SONDA=0` |
| Resolução menor com 6+ câmeras ao vivo; descida rápida | `fps.Regente` | `ZELO_VIVO_MUITAS=0` |
| Painel em rede lenta passa ao econômico | `gateway medeRede` → `redeLenta` | `ZELO_REDE_LENTA=0` |
| Caminhão só com porte | `porte.py` | `ZELO_PORTE=0` |
| Aviso de cachorro e "Não é cachorro" | `avisos.py`, `avisos.ts`, painel | chip "Cachorros" em Avisos |
| Sonda conhece câmera Intelbras avulsa | `sonda.py` | — |

Testes: detector 106 (eram 91), gateway 33, painel 10. Painel: 92,3 KB (era 91,9).

## 7. Pesquisa (13/10/2026)

- O apagão do Tailscale é relógio do cliente: batimento a cada 3 s, espera de 5 s e até
  ~6,5 s só no caminho UDP antes de mandar também pelo relay; não há ajuste oficial.
  https://github.com/tailscale/tailscale/blob/main/wgengine/magicsock/magicsock.go ·
  https://tailscale.com/docs/reference/device-connectivity
- Saídas sem mexer no roteador: `TS_DEBUG_NEVER_DIRECT_UDP` / `TS_DEBUG_ALWAYS_USE_DERP` no PC
  do escritório (caminho único pelo relay de São Paulo; variável de depuração, sem suporte).
  https://github.com/tailscale/tailscale/blob/main/wgengine/magicsock/debugknobs.go
- **Peer Relays** do Tailscale (geral desde 02/2026, plano gratuito): um nó com porta UDP
  alcançável vira repetidor; na prática pede um servidor com IP público.
  https://tailscale.com/docs/features/peer-relay
- Mexendo no roteador: IPv6 no escritório (conta como NAT fácil) ou NAT-PMP/UPnP.
  https://tailscale.com/blog/nat-traversal-improvements-pt-1
- Alternativas: WireGuard com servidor público e `PersistentKeepalive` (caminho que não troca);
  Cloudflare Tunnel (só saída; política de vídeo ambígua); ZeroTier (relay TCP lento pela
  própria documentação); Nebula/NetBird (pedem servidor público).
  https://www.wireguard.com/quickstart/ · https://docs.zerotier.com/relay/
- Repetidor no local: MediaMTX no PC do escritório (o DVR passa a ver um cliente estável de
  rede local; a reconexão do notebook vira um aperto de mão curto). https://github.com/bluenviron/mediamtx
- RTSP: a sessão vale 60 s; 5–8 s mudos não a expiram — quem derruba é o nosso prazo de
  leitura. Esperar mais não ajuda: o servidor só reenvia em intervalos que dobram (RFC 6298).
  https://www.rfc-editor.org/rfc/rfc6298
- Web Push: iPhone **não mostra imagem nem botões** na notificação web (Android mostra). O
  "Não é cachorro/pessoa/veículo" fica no cartão do aviso dentro do painel, que vale nos dois.
  https://github.com/mdn/browser-compat-data/blob/main/api/Notification.json ·
  https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- OpenVINO na GPU integrada: para latência, uma inferência por vez; agrupar em lote piora.
  https://docs.openvino.ai/2026/openvino-workflow/running-inference/inference-devices-and-modes/gpu-device.html
- Caminhão × caminhonete por modelo: pesos YOLO26 treinados no Objects365 têm "Truck",
  "Pickup Truck", "Heavy Truck", "Van". https://docs.ultralytics.com/datasets/detect/objects365/

## 8. Avaliado e não mudado

- **Seletor de resolução da detecção:** a detecção segue em 640×384. Com 9 ao vivo e 4
  detectando a GPU do detector fica em 4–12% e os avisos em 20 ms; baixar a entrada do modelo
  só tiraria precisão. O que economiza sozinho já existe (modo Auto do modelo, portão de
  movimento).
- **Vídeo normal em 4G com 9 câmeras:** não cabe (20 Mbps); em vez de espremer o JPEG, o
  painel em "Automático" passa ao econômico.
- **Push:** já sai antes de a foto ir para o disco, com conexão aquecida e `Urgency: high`;
  20 ms dentro do Zelo. O resto do tempo é da Apple/Google.
- **Mínimo de 10 quadros/s:** não foi preciso; o piso do automático segue em 12.

## 9. Depende do usuário

1. Instalar e endereçar as 3 câmeras (roteiro na spec). A senha de cada uma é digitada por ele.
2. Quedas do Tailscale: IPv6 no roteador do escritório; ou, sem mexer no roteador, forçar o
   relay no PC do escritório; ou MediaMTX lá; ou um servidor com IP público.
3. Conferir a foto do primeiro aviso de cachorro e de caminhão que aparecer.
4. Confirmar o nome "Entrada da Chácara".
