# Spec: ao vivo em rede móvel (4G)

Branch `feat/video-4g` (rollback: tag `backup/2026-10-11-antes-video-4g`).

## Pedido (usuário, 11/10, fim da tarde)
Em rede normal o vídeo está fluido; no 4G da Vivo há perda e atraso. Otimizar o ao vivo para a
rede móvel com 2, 4 e 8 câmeras (8 ao vivo, 4 com detecção, avisos e zonas), sem perder nada
do que existe no PC, e investigar as quedas de câmera. Teste de velocidade do aparelho
(iPhone 11, Vivo LTE): 63,6 Mbps de descida, 11,5 de subida, ping 62 ms parado e **604 ms
com a rede carregada**, jitter 16 ms.

## O que estava errado (medido)
1. **O ao vivo era 10 vezes mais pesado do que precisava.** O substream do DVR chega em
   H.264 a ~194 kbps por câmera (352×240, 15 q/s, quadro-chave a cada 2 s). O detector o
   decodificava e mandava cada quadro em JPEG: ~20,6 KB × 12 q/s = ~1.980 kbps por câmera.
   Baixar a qualidade do JPEG não resolve (q40: −35%; q30: −46%).
2. **O atraso crescia escondido.** O gateway só descartava quadros olhando a fila do próprio
   Node (`bufferedAmount`). O que já saiu e está parado no caminho (proxy do `tailscale
   serve`, buffers, a rede) ele não via. Numa rede de teste de 8 Mbps, 4 câmeras chegavam 4 s
   atrasadas; em 3 Mbps, 12 s; e os recados de alerta e de alarme, que vão na mesma conexão,
   atrasavam junto.
3. A banda do aparelho (63 Mbps) e a subida deste PC (~64 Mbps, medida) sobram. O gargalo
   provável é o caminho do Tailscale: o 4G fica atrás de NAT da operadora, a conexão direta
   costuma não fechar e o tráfego vai pelo relay (DERP), que a própria Tailscale diz limitar
   a vazão. Ver "Rede" abaixo.

## O que mudou
### 1. Ao vivo econômico: o H.264 do DVR direto para o celular
- Detector (`camera.py`): para o painel que pede, o pacote H.264 do stream ao vivo é
  repassado **como veio do DVR** (`on_pacote`), antes de decodificar. Sem conversão de cor
  nem JPEG para esse painel. As caixas vão no cabeçalho de cada pacote; a legenda
  (`stats`), só nos quadros-chave.
- Protocolo: `VideoHeader` (`type: "video"`, `seq`, `key`, `codec`), no mesmo registro binário
  do quadro JPEG. `assistir` ganhou `h264` e `confirma`; `hello` ganhou `h264` (disponível
  quando o stream de exibição é o substream: fonte `hibrido` ou `substream`).
- Gateway: cada painel recebe o formato que pediu; o detector só produz o que tem
  espectador (`assistir.channels` = JPEG, `assistir.h264` = H.264).
- Painel (`lib/video.ts`): decodifica com WebCodecs (`VideoDecoder`) e pinta no mesmo canvas,
  com as mesmas caixas e zonas. Converte o pacote do formato com códigos de início (Annex B)
  para o de tamanhos + descrição `avcC`, que é o caminho que todo navegador exercita.
  Começa em quadro-chave; buraco na sequência ou fila de decodificação grande = espera o
  próximo quadro-chave.
- **Quem usa:** em Ajustes → "Vídeo ao vivo neste aparelho": Automático (econômico no
  celular, normal no PC) · Econômico · Normal. Fica no aparelho.
- **Se o aparelho não decodificar** (sem WebCodecs, erro, ou 5 s sem imagem depois do
  quadro-chave): volta sozinho ao JPEG e fica nele até escolherem de novo em Ajustes.
- No PC nada muda: continua JPEG, e a foto ao fechar o ao vivo sai igual (no econômico o
  último quadro decodificado é guardado sem converter e vira foto só ao fechar).

### 2. Controle de atraso por painel (`apps/gateway/src/fluxo.ts`)
- O painel confirma quantos quadros recebeu (`recebi`, as 16 primeiras na hora, depois no
  máximo 1 a cada 100 ms; nenhum timer sem vídeo).
- O gateway mantém por painel uma janela em bytes de vídeo "em voo". Quadro que não cabe é
  descartado. A janela cresce com confirmação em dia e encolhe com confirmação atrasada
  (controle por atraso, como LEDBAT/Vegas). Alvo: ~300 ms de fila no JPEG, ~800 ms no H.264.
- H.264 não pode perder pacote do meio: a câmera descartada volta no próximo quadro-chave.
- Painel que não confirma há 2 s recebe um quadro de sonda (não trava para sempre).
- Painel antigo (sem `confirma`): só a regra do `bufferedAmount`, como antes.
- Diagnóstico: `ZELO_FLUXO_LOG=1` imprime a cada 2 s o estado de cada painel com vídeo.

Duas versões anteriores foram medidas e descartadas (estão no cabeçalho do `fluxo.ts`).

### 3. Quedas de câmera
- **Causa:** o caminho do Tailscale até o PC do site troca de "direto" para "relay" a cada
  1–3 min; cada troca congela o stream ~8 s e ele precisa religar.
- **Defeito corrigido:** a espera antes de religar dobrava a cada queda (2, 4, 8, 15 s) e
  **nunca voltava ao começo**; depois de algumas trocas, cada queda custava 15 s a mais.
  Agora stream que vinha funcionando há 20 s religa em 0,3 s; só falha seguida espera mais.
- Prazo de leitura (rodada 1): 5 s no stream ao vivo e 8 s no de detecção; a queda caiu de
  ~25 s para ~15 s. Na rodada 2, com a reabertura rápida, passou a 3 s e 4 s (~9 s por
  troca): ver abaixo.
- A troca de caminho em si é da rede: ver abaixo.

### 4. Cão de guarda do detector
Em 11/10 o detector ficou parado logo depois de subir, duas vezes (uma na produção: 16 min sem
vídeo nem detecção), com o processo vivo — nada o religava. Causa não encontrada. Agora
(`__main__._vigia`): stream aberto 45 s sem sinal de vida (pacote, tentativa ou erro), ou o
Python inteiro parado, e o temporizador do `faulthandler` despeja a pilha de todas as threads
no registro e encerra o processo; o gateway o religa. `ZELO_VIGIA_DETECTOR=0` desliga.

## Rodada 2 (branch `feat/rede-4g-2`, 12/10; rollback: tag `backup/2026-10-11-antes-rede-4g-2`)
Números em `docs/relatorio-2026-10-12.md`.
- **Abrir o stream mais rápido** (`ZELO_RTSP_SONDA_MS`, padrão 200; 0 = como antes): o FFmpeg
  sondava o stream por até 5 s. Ao vivo: 3,1–3,7 s → 0,7–0,9 s (1º quadro em 1,2–1,35 s);
  detecção: 1,2–1,35 → 0,7 s. Com a sondagem curta o tamanho do quadro só é conhecido depois
  do primeiro quadro decodificado (a legenda do H.264 espera por ele).
- **Prazos de leitura:** 3 s no ao vivo e 4 s na detecção (rodada 1: 5 s e 8 s). Com reabrir custando ~1 s, esperar pouco e reabrir ganhou de esperar o stream voltar: ~9 s de vídeo parado por troca de caminho (13 trocas seguidas), contra ~13 s com 5 s/8 s e 22–28 s no começo.
- **Quem entra já tem imagem:** o gateway guarda o último quadro-chave H.264 de cada câmera
  com espectador econômico (`ZELO_CHAVE_GUARDADA=0` desliga) e o manda a quem entra
  (`Fluxo.avulso`: conta como vídeo em voo; o vídeo corrido começa no quadro-chave seguinte).
  O detector guarda o grupo de quadros atual do ao vivo (`_Stream._repassar`) e o manda
  inteiro quando o primeiro painel econômico chega numa câmera já aberta.
- **Fotos depois do vídeo:** ao conectar, as fotos esperam o primeiro `assistir` e não vão
  para as câmeras que o painel abre ao vivo; vão quando ele deixa de vê-las. Painel que não
  manda nada em 1 s recebe todas.
- **Caixas só quando mudam** no cabeçalho do H.264 (`VideoHeader.boxes` opcional; sempre nos
  quadros-chave).
- **Sinal de vida:** o detector manda `{"type":"vivo"}` a cada 5 s; o gateway
  (`detector.ts`) mata e religa o detector calado por mais de 75 s em duas conferências
  seguidas. Testado congelando o processo: percebido em ~103 s, sem processo órfão, vídeo de
  volta em 107 s.
- **Legenda:** o fps é o que o aparelho recebeu.
- `?video=economico|normal` no endereço: modo só para aquela abertura (testes).
- Testado e tirado: divisão justa entre câmeras em rede fraca; alvo de atraso menor no H.264;
  H.264 como padrão no PC (Edge +30 MB, CPU dentro do ruído).

## Rodada 3 (branch `feat/rede-movel-3`, 13/10; rollback: tag `backup/2026-10-13-antes-rede-movel-3`)
Relatório com as medidas: `docs/relatorio-2026-10-13-rede-movel.md`.
- **Câmera HEVC no econômico = H.264 recodificado no detector** (`recodifica.py`): Garagem
  2.558 → 315 kbps, Recanto 1.339 → 183 kbps, 12 quadros/s; o econômico de 7 câmeras foi de 5,24
  para 1,76 Mbps. Custo de CPU igual ao do JPEG que substituiu. `ZELO_ECON_RECODIFICA`, `ZELO_ECON_CRF`.
- **Quem escolhe o modo é o caminho medido** (`gateway/src/caminho.ts`): perda (2,5–5 s), ida e
  volta de fora (≥ 45 ms, ao conectar) e de rede local (< 12 ms, devolve o normal). O iPhone não
  informa o tipo de rede; a velocidade do celular não diz o que o caminho leva.
- **Painel**: lembra da rede lenta por 10 min; "Normal" à mão cede à perda; falha do H.264 por câmera.
- Medir: `bash scripts/bateria/ab-movel.sh` (longa, como era × novo) e `ab-recodifica.sh`.
  Perfis 4905–4907 do `rede4g.mjs` (4G nervoso e o caso real: 5 Mbps com resposta rápida).
  O medidor tem de confirmar os quadros (`--ack`) e, para imitar o painel, `--auto` ou `--cede`.

## Rede (fora do código; quem faz é o dono da rede)
- **Abrir a porta UDP 41641 no roteador deste PC**, apontando para ele. Com uma ponta de
  porta aberta o Tailscale fecha conexão direta com o site (acaba o vai e vem) e com o
  celular no 4G (sai do relay). Conferir com `tailscale status`: tem de dizer `direct`.
- No celular, o app do Tailscale mostra se a conexão com este PC está "Direct" ou "Relay".
- Alternativa sem mexer no roteador: um "peer relay" do Tailscale num nó com porta aberta.

## Medidas (pilha de teste com 8 câmeras lendo gravações; rede de mentira `scripts/rede4g.mjs`)
Ver a tabela em `docs/relatorio-2026-10-11.md`, seção 8. Resumo: em 3 Mbps com 8 câmeras,
de 1,7 q/s com 12,9 s de atraso para 15,7 q/s com 83 ms; recado de alerta de 15 s para 0,16 s.

## Limites conhecidos
- **iPhone não testado aqui.** O decodificador foi conferido no Chromium (emulando celular),
  com o DVR de verdade. O Safari tem WebCodecs desde o 16.4; se falhar, o painel cai no JPEG.
- Em 1 Mbps, 4 câmeras em H.264 já não cabem (precisam de ~1 Mbps): algumas congelam até o
  próximo quadro-chave. Abrir menos câmeras.
- A rede de mentira limita banda, atrasa e engasga; não reproduz perda de pacote de verdade
  nem o relay do Tailscale.
- H.265 (stream principal) não é repassado: só o substream H.264.

## Como repetir os testes
```
# 1. gateway de teste: outra porta, outra pasta, câmeras lendo gravações (nunca a produção)
ZELO_PORT=4801 ZELO_DADOS=<pasta> DVR_CHANNELS=8 ZELO_ARQUIVO_1="<720p.dav>|<sub.mkv>" ... node apps/gateway/dist/index.js
# 2. rede de mentira na frente dele: portas 4900 (sem limite), 4901 (8 Mbps), 4902 (3 Mbps), 4903 (1 Mbps)
node scripts/rede4g.mjs 4801
# 3. medir: JPEG de painel antigo, JPEG com controle, H.264
node scripts/medir4g.mjs antes
node scripts/medir4g.mjs jpeg --ack
node scripts/medir4g.mjs h264 --ack --h264
# o painel de verdade pela rede de mentira: http://127.0.0.1:4902 no navegador
```
O substream de teste tem de imitar o do DVR (H.264 High, 15 q/s, ~190 kbps, quadro-chave a
cada 2 s): com intervalo maior entre quadros-chave o resultado do H.264 não vale.
`scripts/faz-substream-teste.py` gera um assim a partir de uma gravação do DVR.
