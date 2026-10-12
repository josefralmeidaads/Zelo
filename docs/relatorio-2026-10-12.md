# Relatório — 11–12/10/2026: ao vivo em rede móvel (4G), quedas e resposta imediata

Branches `feat/video-4g` (11/10, noite) e `feat/rede-4g-2` (madrugada de 12/10). Spec:
`docs/specs/video-rede-movel.md`. Este relatório junta as duas rodadas: como estava, o que
mudou, o que foi medido, o que foi testado e não ficou, e o que ainda depende do usuário.

Pedido: vídeo fluido no 4G com 2, 4 e 8 câmeras; avisos, sirene e push imediatos em qualquer
rede; nada pior no PC; precisão e desempenho da detecção intactos; investigar as quedas.

## 1. Resumo: como estava × como está

| | antes (11/10, tarde) | agora |
|---|---|---|
| dados do ao vivo por câmera (celular) | ~1.980 kbps (JPEG) | ~190–240 kbps (H.264 do DVR, como veio) |
| 4 câmeras em 4G de 8 Mbps | 9,5 q/s, **4,3 s** de atraso | 15,7 q/s, 49 ms |
| 8 câmeras em 4G de 8 Mbps | 4,8 q/s, 4,7 s | 15,6 q/s, 50 ms |
| 4 câmeras em 3 Mbps com engasgos | 3 q/s, **11,7 s** | 15,9 q/s, 82 ms |
| 8 câmeras em 3 Mbps com engasgos | 1,7 q/s, 12,9 s | 14,8–15,7 q/s, 83–384 ms |
| 2 câmeras em 1 Mbps com engasgos | 2,4 q/s, 16,1 s | 10,5 q/s, 0,13–0,30 s |
| alerta de zona no painel aberto, 3 Mbps, 4–8 câmeras | 11–15 s | 0,1–0,65 s |
| alerta de zona no painel aberto, 1 Mbps | não chegava em 25 s | 0,2–2,6 s |
| PC em JPEG, rede em atraso (3 Mbps, 4 câmeras) | 11,7 s | 0,25 s |
| PC em rede boa | 12 q/s, 1–2 ms | igual (12,6 q/s, 1 ms) |
| abrir um stream do DVR (ao vivo) | 3,1–3,7 s | 0,7–0,9 s; 1º quadro em 1,2–1,35 s |
| abrir um stream do DVR (detecção, depois de queda) | 1,2–1,35 s | 0,7 s |
| entrar no ao vivo com a câmera já aberta, 3 Mbps | 1,6 s (até 2,1 s) | 0,29 s (até 0,57 s) |
| celular entra em câmera que o PC já está vendo | 0,3–1,5 s | 25 ms |
| câmera parada a cada troca de caminho do Tailscale | 22–28 s | ~9 s |
| detector travado (processo vivo, sem vídeo nem detecção) | ficava assim até alguém reiniciar | reinicia sozinho em até ~90 s e registra onde travou |
| push do aviso até o serviço de push | 26 ms | 26 ms (igual) |
| quadros que chegam ao detector | — | idênticos, pixel a pixel (3.600 de 3.600) |

Rede de teste: banda limitada, atraso por sentido (40/70/120 ms) e engasgos; 8 câmeras lendo
gravações (4 com detecção, avisos e zonas). O teste de velocidade do aparelho do usuário
(iPhone 11, Vivo LTE: 63,6 Mbps, ping 62 ms parado e 604 ms com carga) mostra banda de sobra:
o gargalo provável é o relay do Tailscale, que limita a vazão. A rede de mentira não o reproduz.

## 2. O que mudou

### Rodada 1 (`feat/video-4g`)
1. **Ao vivo econômico:** o pacote H.264 do substream vai do detector ao painel como veio do
   DVR; o navegador decodifica (WebCodecs). Por aparelho, em Ajustes: Automático (econômico
   no celular, normal no PC) · Econômico · Normal. Sem decodificar, volta sozinho ao JPEG.
2. **Controle de atraso por painel** (`gateway/src/fluxo.ts`): o painel confirma o que
   recebeu; uma janela de bytes "em voo" cresce com confirmação em dia e encolhe com
   confirmação atrasada; o que não cabe é descartado, não enfileirado. Vale para JPEG e H.264.
3. **Reconexão:** a espera antes de religar dobrava a cada queda e nunca voltava ao começo;
   agora quem vinha funcionando religa em 0,3 s. Prazo de leitura: 5 s no ao vivo, 8 s na
   detecção (na rodada 2: 3 s e 4 s).
4. **Cão de guarda do detector** (depois de 16 min sem detecção na produção, 18h59–19h15 de
   11/10): stream aberto 45 s sem sinal = despeja as threads no registro e sai; o gateway religa.

### Rodada 2 (`feat/rede-4g-2`)
5. **Abrir o stream mais rápido** (`ZELO_RTSP_SONDA_MS=200`): o FFmpeg sondava o stream por
   até 5 s antes de entregá-lo; o DVR manda os parâmetros em todo quadro-chave e não precisa.
   Vale para PC e celular e encurta cada reconexão.
6. **Imagem na hora para quem entra:** o gateway guarda o último quadro-chave de cada câmera
   em H.264 e o manda a quem entra (abrir "todas", trocar de câmera, reconectar depois de uma
   queda do WebSocket); e o detector, quando o primeiro painel econômico chega numa câmera já
   aberta (o PC vendo em JPEG), manda o grupo de quadros atual desde o quadro-chave.
7. **Fotos depois do vídeo:** as fotos das câmeras (~21 KB cada) iam na frente de tudo ao
   conectar. Agora esperam o primeiro pedido do painel e não vão para as câmeras que ele abre
   ao vivo (toque na notificação, reconexão no meio do vídeo).
8. **Cabeçalho mais leve:** as caixas só vão no pacote quando mudam (a detecção roda a 5/s, o
   vídeo a 15) e em todo quadro-chave: 2 de cada 3 pacotes sem a lista.
9. **Segundo cão de guarda, de fora:** o detector manda um sinal de vida a cada 5 s; o gateway
   mata e religa o detector calado por mais de 75 s (duas conferências seguidas).
10. **Legenda honesta:** o "fps" de cada câmera é o que o aparelho recebeu, não o que a câmera
    manda (em rede fraca os dois diferem).
11. Diagnóstico: `ZELO_FLUXO_LOG=1` (estado do controle de atraso por painel) e
    `?video=economico|normal` no endereço (testar um modo sem mexer no que está salvo).

## 3. Medidas

### 3.1 Ao vivo por rede (q/s por câmera · atraso mediano de cada quadro)
| rede | câmeras | antes (JPEG) | agora no PC (JPEG) | agora no celular (H.264) |
|---|---|---|---|---|
| sem limite | 4 | 11,9 · 1 ms | 12,6 · 1 ms | 15,8 · 0 ms |
| sem limite | 8 | 11,9 · 2 ms | 12,6 · 1 ms | 15,7 · 0 ms |
| 4G 8 Mbps | 2 | 11,9 · 50 ms | 12,7 · 49 ms | 15,8 · 49 ms |
| 4G 8 Mbps | 4 | 9,5 · 4,3 s | 9,7 · 254 ms | 15,7 · 49 ms |
| 4G 8 Mbps | 8 | 4,8 · 4,7 s | 5,2 · 316 ms | 15,6 · 50 ms |
| 4G 3 Mbps | 2 | 7,7 · 6,7 s | 8,2 · 267 ms | 15,7 · 81 ms |
| 4G 3 Mbps | 4 | 3 · 11,7 s | 3,6 · 254 ms | 15,9 · 82 ms |
| 4G 3 Mbps | 8 | 1,7 · 12,9 s | 1,9 · 318 ms | 14,8 · 384 ms |
| 4G 1 Mbps | 2 | 2,4 · 16,1 s | 2,2 · 439 ms | 10,6 · 304 ms |
| 4G 1 Mbps | 4 | 0,8 · 16,6 s | 1 · 384 ms | 6,3 · 1,2 s |
| 4G 1 Mbps | 8 | 0,5 · 18,9 s | 0,6 · 409 ms | 2,9 · 1,6 s |

Em 1 Mbps, 4 câmeras em H.264 já não cabem (~1 Mbps com as gravações de teste): algumas
congelam até o próximo quadro-chave (a pior ficou em 3,2 q/s com 4 e 0,9 q/s com 8).

### 3.2 Avisos, sirene e push
- **Push** (aviso de pessoa/veículo e alerta de zona): sai do gateway direto para a Apple ou
  o Google; não passa pela rede do painel. Medido de novo com o serviço de push de teste, 4
  câmeras de rua cheia, 40,5 avisos/min: evento → serviço de push em **26 ms** (entrada) e
  **26 ms** (zona; pior 53 ms), sem erro. Igual a antes.
- **Sirene/campainha no painel aberto** (recado pequeno no WebSocket; a foto é buscada à
  parte): do evento à chegada, com o vídeo correndo —

| rede | câmeras | antes | agora (JPEG) | agora (H.264) |
|---|---|---|---|---|
| sem limite | 4–8 | 1–5 ms (controle) | 34–52 ms | 21–41 ms |
| 4G 8 Mbps | 4–8 | 4,4–4,9 s | 0,19–0,20 s | 0,07–0,14 s |
| 4G 3 Mbps | 2–8 | 6,2–15,2 s | 0,30–0,37 s (controle) | 0,12–0,65 s |
| 4G 1 Mbps | 2–8 | não chegava em 25 s | 0,17–1,5 s | 1,2–2,6 s |

  "Antes" é o recado de controle (mesmo caminho); "agora" são alertas de zona de verdade
  (1–4 por caso, poucos). Em 1 Mbps com várias câmeras o recado ainda espera o vídeo que já
  saiu: aí quem toca primeiro é o push, que chega por outro caminho — com o painel aberto, o
  service worker repassa o push à página e ela toca (o mesmo alerta nunca toca duas vezes).
- **Estado do alarme:** vigia das 19h29 às 23h30 de 11/10: 352 leituras por hora, 244 ms em
  média, nenhuma falha.

### 3.3 Entrar no ao vivo (tempo até a 1ª imagem; câmeras já abertas)
| rede | antes | com quadro-chave guardado | com as fotos depois do vídeo |
|---|---|---|---|
| sem limite, 4 câmeras | 785 ms (até 1,95 s) | 2 ms | 2 ms |
| 4G 3 Mbps, 4 câmeras | 1,64 s (até 2,15 s) | 1,18 s | **0,29 s** (até 0,57 s) |
| 4G 3 Mbps, 8 câmeras | 1,62 s | 1,53 s | 0,57 s |
| 4G 1 Mbps, 4 câmeras | 4,49 s | 4,0 s | 2,4–2,9 s |

Produção, DVR de verdade, câmera que o PC já mostrava em JPEG: 1ª imagem em H.264 em
1.468 ms (0,3–1,5 s) → **25 ms** (9–68 ms).

### 3.4 Abrir o stream do DVR (medido no DVR de verdade, 3 tentativas cada)
| stream | sondagem padrão | 200 ms |
|---|---|---|
| ao vivo (substream H.264) | abre em 3,14–3,66 s | abre em 0,73–0,89 s; 1º quadro em 1,20–1,35 s |
| detecção (principal H.265) | 1,17–1,35 s | 0,68–0,71 s |

### 3.5 Detecção: precisão e desempenho
- A leitura por pacote entrega ao detector **os mesmos quadros**: 3.600 de 3.600 idênticos
  pixel a pixel em 4 gravações (dia, noite em IR, loja, substream). Modelo, limiares, zoom,
  portão de movimento e regras de aviso não foram tocados nestas duas rodadas.
- O que melhora para a detecção é o tempo fora do ar: cada queda custa menos (seção 4) e um
  detector travado não fica mais parado.
- Produção com a rodada 2, 00h30 (noite, 26s, 3 min por fase): detector 3,2% parado e 3,3%
  com 4 ao vivo, 333 MB; gateway 0,1%, 59–60 MB; 11,6–11,8 q/s; inferência 11,8–27,6 ms.
  Às 18h40: 4,2% e 3,8%, 293 MB; às 15h17: 2,6% e 3,2%, 275 MB. Horários diferentes, não é
  A/B: está na faixa do dia (a RAM do detector variou de 236 a 352 MB entre as medidas de 11/10).

### 3.6 PC: normal (JPEG) × econômico (H.264) no Edge, 4 ao vivo, intercalado
| | normal | econômico |
|---|---|---|
| Edge, RAM | 253–259 MB | 286–291 MB |
| Edge, CPU (de um núcleo) | 54–58% | 45–53% |
| gateway (de um núcleo) | 3,2–3,9% | 4,9–5,0% |

Sem ganho claro no PC (+30 MB no Edge, CPU dentro do ruído): **o PC continua em JPEG**; quem
quiser pode escolher Econômico em Ajustes.

## 4. Quedas de câmera
- **Causa:** o caminho do Tailscale até o PC do site troca de "direto" para "relay" a cada
  1–8 min; a cada troca os streams travam.
- Antes: 22–28 s de vídeo parado por troca. Rodada 1 (espera de reconexão corrigida, prazo
  de 5 s no ao vivo): ~15 s numa troca simples.
- **Rodada 2** (00h37–01h04 de 12/10): com a sondagem curta, religar um stream leva ~1 s (antes 4–6 s) e a troca custou ~13 s (2 trocas). Com o prazo de leitura em 3 s no ao vivo e 4 s na detecção, **~9 s por troca**, igual nas 13 trocas seguintes; a detecção, que antes ora atravessava a troca (5–8 s parada) ora caía (16–18 s), passou a voltar sempre em ~9–11 s. Nessa última janela o Tailscale trocou de caminho 13 vezes em 14 min (nas outras, 2 a 6): não sei dizer se é coincidência; reconexões dentro do túnel não deveriam mexer no caminho, mas não há medida que prove.
- A cada troca a detecção ainda fica ~9 s sem quadro. O código não elimina a troca: **abrir a porta UDP 41641 no roteador deste PC** é o que estabiliza (a
  documentação do Tailscale diz que isso garante conexão direta sempre que possível) e deve
  também tirar o celular do relay no 4G.

## 5. Testado e não ficou (medido)
- **Baixar a qualidade do JPEG** para o celular: q40 tira 35% dos bytes, q30 46%; o H.264 do
  DVR é 10 vezes menor e sem recompressão.
- **Segurar o vídeo pelo tempo do quadro mais antigo sem confirmação:** 17 s de fila em 1 Mbps.
- **Janela pela velocidade de entrega:** câmeras sem vídeo em rede boa.
- **"Divisão justa" entre câmeras em rede fraca** (a que perde a vez fica só com
  quadros-chave): menos quadros em todos os casos (4 câmeras em 1 Mbps: 9,4 → 4,0 q/s na
  simulação; 8 câmeras em 3 Mbps: 15,7 → 9,3 q/s na rede de teste), sem diminuir o maior
  intervalo sem imagem.
- **Alvo de atraso menor para o H.264** (500 e 350 ms em vez de 800): em 3 Mbps aparecem
  paradas de ~2 s e a taxa cai de 14,9 para 13–14 q/s, sem baixar o atraso mediano.
- **Prazo de leitura de 5 s na detecção com a reabertura lenta** (rodada 1): o stream caía em
  toda troca e ficava ~14 s sem detectar. Com a reabertura rápida a conta virou (seção 4).
- **H.264 como padrão no PC:** seção 3.6.

## 6. Incidentes desta sessão (produção)
- **11/10, 15h04–15h07:** o Windows passou a bloquear o `turbo.exe` e o atalho não subia
  (resolvido: atalho sem turbo).
- **11/10, 18h59–19h15:** detector parado depois de um reinício meu — 16 min sem vídeo nem
  detecção. Causa não encontrada (não reproduzido em 19 partidas com despejo de threads); só
  aconteceu com o código novo do detector. Dois cães de guarda cobrem o sintoma (o de fora
  foi testado congelando o processo: percebido em ~103 s, sem processo órfão, vídeo de volta
  em 107 s). Depois disso a produção subiu certo em todas as partidas (19h15, 19h29, 00h17,
  00h23, 00h50) e nenhum dos dois agiu.
- Vários reinícios de ~15 s ao longo das duas rodadas, com o alarme armado.

## 7. O que não foi testado e depende do usuário
1. **iPhone/Android de verdade no 4G.** O decodificador foi conferido no Chromium (emulando
   celular) com o DVR de verdade. Em Ajustes tem de aparecer "Em uso agora: econômico".
2. **Como o celular chega a este PC** ("Direct" ou "Relay" no app do Tailscale).
3. **Porta UDP 41641 no roteador deste PC** — depois repetir o teste de quedas.
4. Sirene no celular com a rede ruim de verdade: aqui só há a rede de mentira.

## 8. Peso
JS do painel: 87,7 KB (tarde de 11/10) → 90,0 KB (brotli; limite 100). Nenhuma dependência
nova. Testes: gateway 18 → 32; detector +2 (cão de guarda).

## 9. Como desfazer
- Rodada 2: `git checkout feat/video-4g` (tag `backup/2026-10-11-antes-rede-4g-2`). Sem
  voltar o código: `ZELO_RTSP_SONDA_MS=0` e `ZELO_CHAVE_GUARDADA=0` no `.env`.
- Rodada 1: `git checkout feat/painel-celular` (tag `backup/2026-10-11-antes-video-4g`). Sem
  voltar o código: em Ajustes, "Vídeo ao vivo neste aparelho" → Normal.
- Cães de guarda: `ZELO_VIGIA_DETECTOR=0` desliga a saída forçada de dentro do detector (o de
  fora, no gateway, continua).

Fontes: [Tailscale: desempenho ruim entre aparelhos](https://tailscale.com/kb/1638/poor-performance-tailnet),
[Tailscale: portas do firewall](https://tailscale.com/docs/reference/faq/firewall-ports),
[Tailscale: tipos de conexão](https://tailscale.com/kb/1257/connection-types),
[W3C: registro AVC do WebCodecs](https://www.w3.org/TR/2021/WD-webcodecs-avc-codec-registration-20210817/).
