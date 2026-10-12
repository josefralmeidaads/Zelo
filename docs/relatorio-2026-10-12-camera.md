# Relatório — 12/10/2026 (meio-dia): câmera fora do DVR, "Automático" no 4G e som do alerta

Branch `feat/camera-carecam`, criada sobre `feat/ultra-8-cameras`. Rollback:
`backup/2026-10-12-antes-camera-carecam` (como estava antes) e `backup/2026-10-12-camera-carecam`
(esta rodada). Nada foi para a `main`.

Pedido: ligar ao Zelo a câmera "Chácara Rodrigues" do app CareCam Pro com o mesmo padrão das
Intelbras (sem PTZ, sem perder desempenho, latência, inferência nem precisão), corrigir o
"Automático" que abre em "Normal" no 4G e o teste de campainha/invasão que às vezes não faz
som no painel aberto, e repetir a bateria de testes. Mantidos: **no máximo 4 câmeras
detectando** e **no máximo 8 câmeras**. Cuidado pedido: não derrubar nem mexer na rede Intelbras.

## 1. Resumo: como estava × como ficou

| | como estava | como ficou |
|---|---|---|
| Câmera que não está no DVR | não entrava (o endereço era sempre montado no padrão Intelbras) | entra por `ZELO_RTSP_<n>` com os próprios endereços RTSP; dali em diante, o mesmo caminho das outras |
| Câmeras Intelbras | — | **iguais**: endereço montado como sempre (teste), produção conferida depois do reinício (4 câmeras, 11,8–11,9 q/s, sem intervalo) |
| A câmera "Chácara Rodrigues" | só no app CareCam Pro | **ainda não ligada**: ela está em outra rede, que este PC não alcança; falta conferir no local se o firmware dela serve RTSP (seção 3) |
| Custo da câmera de endereço próprio | — | o mesmo de uma câmera do DVR com o mesmo vídeo: detector 47,1% × 48,6% de um núcleo com 8 ao vivo (ruído de ±10), mesmos quadros/s, mesmos avisos e alertas |
| Parada | — | zero: só abre conexão se estiver detectando ou se alguém abrir o ao vivo |
| "Automático" no celular | uma falha passageira do decodificador deixava o aparelho em "Normal" **para sempre** | a falha recomeça no próximo quadro-chave (≤ 2 s); só 3 seguidas levam ao normal, por 5 min; a marca antiga some sozinha |
| Som do alerta no painel aberto | desistia em 0,4 s com o áudio ainda ligando; interrompido, não voltava | fica pendente até 4 s e sai quando o áudio liga; interrompido no meio, toca de novo; áudio religado quando o app volta para a frente |
| 26n recarregado logo depois de liberado (modo 26s) | 3 de 13 partidas (~65 MB à toa até reiniciar) | 0 de 6 partidas depois da correção |
| Bateria de 8 câmeras (4 com tudo + 4 só ao vivo) | 15,5 q/s H.264 e 12,4 q/s JPEG sem limite | 15,3 e 12,4, com duas câmeras pelo caminho novo — igual |
| Peso do painel (JS, brotli) | 90,1 KB | 90,6 KB (limite 100) |
| Testes automáticos | detector e gateway (33) | + 10 do painel (som e vídeo), + 4 de configuração no detector |

## 2. O que mudou

1. **Câmera de endereço próprio** (`config.py`, `gateway/src/config.ts`):
   `ZELO_RTSP_<n>="<url da detecção>|<url do ao vivo>"` e `ZELO_CAMERA_<n>="|<nome>"`. A 1ª URL
   faz o papel do stream principal, a 2ª o do substream. Senha só no `.env`; em log e no painel
   sai `rtsp://usuario:***@…` (inclusive em erro do FFmpeg). Teto de 8 câmeras nos dois lados.
2. **Sonda** (`python -m zelo_detector.sonda`): acha os streams de uma câmera (ONVIF e
   caminhos RTSP comuns), mede cada um e imprime as linhas do `.env` sem a senha. Não altera a
   câmera; a senha é perguntada, não vai em linha de comando nem em log.
3. **Câmera RTSP de mentira** (`scripts/rtsp-teste.py`): servidor RTSP mínimo que entrega
   gravações (H.264/H.265) por RTSP sobre TCP em 127.0.0.1 — o detector lê com o mesmo FFmpeg
   e os mesmos prazos que usa no DVR.
4. **"Automático" preso em "Normal"** (`panel/src/lib/video.ts`, `App.tsx`).
5. **Som do alerta** (`panel/src/lib/som.ts`, `AlertaBanner.tsx`).
6. **26n recarregado à toa** (`dianoite.Seletor._modelo`).

## 3. A câmera "Chácara Rodrigues" (CareCam Pro)

- **Onde ela está:** IP 10.0.0.137, Wi-Fi "Imicro Chacara Rodrigues". Deste PC ela **não
  responde** (nem ping, nem as portas 8554, 6688, 554, 80, 8080, 8899, 5000); o DVR (10.0.0.30)
  responde. É outra rede — a da chácara — com a mesma faixa 10.0.0.x do escritório. Foi o único
  contato feito com aquela faixa nesta rodada: nenhuma varredura, nenhuma mudança.
- **Conta do app:** não entrei (derrubaria quem está usando). A senha que veio na conversa
  não foi usada nem gravada; convém trocá-la.
- **O que a pesquisa indica:** câmeras desta família costumam servir, na rede local, RTSP na
  porta 8554 (`/profile0`, `/profile1`) e ONVIF na 6688 com usuário `admin` e senha de
  fábrica. São relatos de donos, não documentação; **não achei confirmação para o firmware
  `ZJ_CG32-2201_V8.57.83`**. Se ela não servir RTSP nem ONVIF, não entra no Zelo sem trocar
  firmware (não recomendo). Nuvem/P2P do app fica fora por regra do projeto.
- **Duas lentes:** se o RTSP vier com as duas imagens empilhadas num quadro só, a detecção
  perde precisão sem recorte por lente. Isso só dá para fazer vendo o stream; a sonda avisa.
- **Rede:** para o vídeo chegar a este PC precisa haver, na chácara, um computador sempre
  ligado com Tailscale. Como as duas redes usam 10.0.0.x, o caminho é o 4via6 do Tailscale (ou
  mudar a faixa do roteador de lá). Isso é configuração sua.

Passo a passo, com as fontes: `docs/specs/camera-rtsp-propria.md`.

## 4. Medidas

### 4.1 Caminho novo × caminho de sempre (A/B intercalado, 3 rodadas, 40 s cada)
Pilha de teste isolada, 8 câmeras ao vivo, 4 detectando com avisos e 8 zonas. "Arquivo": todas
lendo gravação, como nas baterias anteriores. "RTSP próprio": a câmera 1 (detectando, com
avisos e zonas) e a 5 (só ao vivo) como câmeras de endereço próprio, com as mesmas gravações
servidas por RTSP.

| | arquivo | RTSP próprio |
|---|---|---|
| detector, % de um núcleo (JPEG · H.264) | 51,5 · 42,8 (média 47,1) | 56,5 · 40,7 (média 48,6) |
| quadros/s por câmera (JPEG · H.264) | 12,2–12,3 · 15,2–15,3 | 12,2–12,3 · 15,2–15,4 |
| alerta de zona no painel aberto | 22–42 ms | 19–35 ms |
| avisos da câmera 1 em ~2,5 min | 15, 16, 16 | 17, 16 |
| alertas de zona da câmera 1 | 3, 3, 3 | 3, 3 |

Cada medida de CPU varia de 35 a 64: a diferença de 1,5 ponto está dentro do ruído. O que o
RTSP acrescenta ao arquivo é desmontar os pacotes RTP, que a câmera do DVR também paga.

### 4.2 Bateria de 8 câmeras por rede (com as câmeras 1 e 5 pelo caminho novo)
Quadros por segundo por câmera · atraso mediano de cada quadro. "Manhã" = bateria de hoje cedo.

| rede | câmeras | celular (H.264): manhã → agora | PC (JPEG): manhã → agora |
|---|---|---|---|
| sem limite | 2 | 15,5 · 1 ms → 15,4 · 1 ms | 12,5 · 1 ms → 12,5 · 1 ms |
| sem limite | 4 | 15,4 · 0 ms → 15,4 · 0 ms | 12,4 · 1 ms → 12,3 · 1 ms |
| sem limite | 8 | 15,5 · 0 ms → 15,3 · 1 ms | 12,4 · 1 ms → 12,4 · 0 ms |
| 4G 8 Mbps | 2 | 15,5 · 48 ms → 15,4 · 47 ms | 12,4 · 49 ms → 12,3 · 50 ms |
| 4G 8 Mbps | 4 | 15,4 · 50 ms → 15,3 · 47 ms | 9,7 · 364 ms → 9,5 · 335 ms |
| 4G 8 Mbps | 8 | 15,5 · 50 ms → 15,4 · 48 ms | 5,0 · 321 ms → 5,1 · 287 ms |
| 4G 3 Mbps | 2 | 15,4 · 81 ms → 15,4 · 82 ms | 8,2 · 419 ms → 8,0 · 253 ms |
| 4G 3 Mbps | 4 | 15,6 · 83 ms → 15,4 · 82 ms | 3,6 · 316 ms → 3,2 · 299 ms |
| 4G 3 Mbps | 8 | 15,7 · 367 ms → 14,1 · 432 ms | 1,9 · 332 ms → 1,9 · 336 ms |
| 4G 1 Mbps | 2 | 12,3 · 134 ms → 11,9 · 169 ms | 2,3 · 547 ms → 2,0 · 394 ms |
| 4G 1 Mbps | 4 | 6,4 · 0,84 s → 7,6 · 1,7 s | 1,0 · 425 ms → 0,9 · 432 ms |
| 4G 1 Mbps | 8 | 3,4 · 1,2 s → 2,8 · 1,2 s | 0,6 · 445 ms → 0,5 · 416 ms |

Igual. Onde a rede não comporta o vídeo (8 câmeras em 3 Mbps, qualquer caso em 1 Mbps) o
número oscila de uma medida para outra — 8 câmeras em 3 Mbps deram 14,8, 14,4, 15,7 e 14,1
nas quatro baterias de ontem e de hoje. Sirene/campainha no painel aberto: 18–37 ms sem
limite; 82–90 ms (H.264) em 8 Mbps; 0,1–0,8 s em 3 Mbps; 0,15–2,7 s em 1 Mbps — como antes.

Conferido no navegador em tamanho de celular: as 8 câmeras ao vivo em econômico, com as
duas de endereço próprio ("Própria 1" detectando com caixas, "Própria 5" só vídeo), ~15 fps.

### 4.3 Robustez das partidas
7 partidas da pilha de teste nesta rodada: nenhuma parada do detector (a correção da manhã).
Nas 6 feitas depois da correção do 26n, nenhuma recarga dele depois de liberado (antes: 3 em 13).

### 4.4 Produção depois de reiniciar (12h47)
4 câmeras Intelbras, 1ª imagem em 2,3 s, 11,8–11,9 quadros/s em cada uma, nenhum intervalo
acima de 0,4 s em 38 s, inferência 11–20 ms, detector trabalhando (3,4 s de CPU em 10 s),
221 MB, nenhum cão de guarda.

### 4.5 Sonda (contra a câmera de mentira)
Achou os dois streams, mediu (H.265 1280×720 a 27 quadros/s, 524 kbps, quadro-chave a cada
2,4 s; H.264 352×240 a 16,5 quadros/s, 252 kbps) e imprimiu as linhas do `.env` com `<SENHA>`.
A parte de ONVIF **não foi exercitada**: não há câmera ONVIF ao alcance.

## 5. Os dois defeitos do painel

### "Automático" abrindo em "Normal" no 4G
- **Causa:** quando o decodificador H.264 do navegador falhava uma vez, o painel gravava no
  aparelho "este aparelho não decodifica" e ficava no JPEG para sempre — só escolher
  "Econômico" na mão apagava a marca. No iPhone o sistema toma o decodificador de vídeo do app
  que sai da frente; bastava sair e voltar com o ao vivo aberto.
- **Correção:** uma falha larga o decodificador e recomeça no próximo quadro-chave (o DVR manda
  um a cada 2 s). Só 3 falhas seguidas, com a página na frente, levam ao normal — e por 5 min,
  só naquela abertura do app. Falha com a página escondida não conta. A marca antiga é
  apagada na primeira abertura: o seu celular volta ao econômico sem você tocar em nada.
- **Conferido:** testes com decodificador de mentira (5) e, no navegador, um aparelho de toque
  com a marca antiga gravada abre em "Econômico" e a marca some.
- **Não conferido:** o comportamento do iPhone de verdade ao sair e voltar.

### Teste de campainha/invasão sem som
- **Causas no código:** (1) com o áudio ainda ligando — o primeiro toque da sessão, ou a
  volta do app para a frente —, o painel esperava 0,4 s e desistia (ficava o botão "tocar
  som"); (2) se o áudio caía no meio do som, nada o retomava. No iPhone o som da própria
  notificação, que chega logo depois, interrompe o áudio da página: sobrava só o som padrão.
- **Correção:** o som fica pendente até 4 s e sai quando o áudio liga; interrompido antes de
  acabar, toca de novo quando o áudio volta (até 2 retomadas); o áudio é religado quando o app
  volta para a frente; o botão "tocar som" aparece já, e tocar nele não duplica o som.
- **Conferido:** testes com áudio de mentira (5). **Não conferido:** a interrupção pelo som da
  notificação no iPhone — é a hipótese que explica "às vezes só o som padrão", mas só o
  aparelho confirma.

## 6. O que não foi feito ou depende de você

- **A câmera em si.** Rodar a sonda na rede da chácara; ter lá um computador sempre ligado com
  Tailscale; decidir 4via6 ou mudar a faixa do roteador. Depois: recorte por lente (se
  preciso), custo de decodificar o vídeo dela, A/B com e sem ela, avisos conferidos a olho.
- **Conferir no iPhone:** Automático no 4G (inclusive saindo e voltando ao app) e o som do
  teste de campainha/invasão.
- Trocar a senha da conta do CareCam Pro.
- O `ruff` não rodou (não está na `.venv`).

## 7. Como desfazer

- Tirar a câmera: apagar `ZELO_RTSP_<n>` e `ZELO_CAMERA_<n>` do `.env` e reiniciar.
- Voltar ao que estava antes desta rodada: `git checkout backup/2026-10-12-antes-camera-carecam`,
  `node scripts/build-se-mudou.mjs`, reiniciar pelo atalho.
