# Zelo

Painel local de videomonitoramento com detecção de **PESSOA**, **CARRO** e **MOTO** (mais caminhão/carreta como rótulo e cachorro nas câmeras fora do DVR) em até 9 câmeras: 4 de um DVR Intelbras e as de endereço RTSP próprio. Roda inteiro nesta máquina (Windows, i5-1235U, Iris Xe, 8 GB). Sem nuvem própria, sem servidor externo.

## Arquitetura (3 processos)

```
RTSP (por canal) ─▶ detector (Python/OpenVINO) ─WebSocket─▶ gateway (Node) ─WebSocket─▶ painel (React)
```

- **apps/detector** (Python 3.12, uv): lê cada canal RTSP pelo substream, decodifica (PyAV), roda YOLO26n em OpenVINO, envia por WebSocket cada frame em JPEG **já com as caixas daquele frame**. Vídeo e overlay nunca dessincronizam.
- **apps/gateway** (Node 22, TypeScript): hub WebSocket, supervisor do processo Python, servidor dos estáticos do painel buildado. É o único processo que os atalhos iniciam.
- **apps/panel** (Vite + React 19 + Tailwind v4 + shadcn/ui): **sob demanda**. Tela inicial = câmeras fechadas, cada uma com o **último quadro (PNG tirado ao encerrar o ao vivo dela)**, zero vídeo; botão **Câmera** (uma ao vivo por vez) e **Todas ao vivo**. Seleção de quais câmeras detectam (máx. 4, salvo no gateway, vale com o painel fechado), chaves de Pessoas/Veículos, seletor de modelo YOLO26n/Híbrido. Janela oculta = não pede vídeo.
- **packages/protocol**: tipos TypeScript das mensagens WebSocket. Fonte única da verdade entre gateway e painel.

## Regra nº 1: desempenho e precisão nunca pioram

**Ultra leve, ultra performático, ultra preciso.** Toda mudança (código, modelo, `.env`,
painel) mantém ou melhora desempenho **e** precisão, ou entra com limite explícito e
desligável. Antes de mexer: linha de base (`scripts/linha-base.ps1`). Para aceitar: A/B
**intercalado** (`scripts/ab-env.ps1`, `scripts/ab-modo.ps1`) e eventos nas gravações do DVR
(`zelo_detector.baixar` + `zelo_detector.avaliar`), conferindo amostras a olho. Método
completo: skill `zelo-desempenho`; agente `zelo-desempenho`; limites e rejeitados em
`docs/specs/orcamento-desempenho.md`. Recurso novo parado = custo ~0 (sem polling).
Pesquise na web (docs oficiais, papers recentes) antes de técnica nova e cite as fontes.

## Regras do projeto

- **Segredos só no `.env`** (raiz, fora do git). Nunca commitar serial, usuário, senha ou host do DVR. Use `.env.example` como referência. Nunca imprima a senha em log — mascare.
- **Acesso às câmeras é por RTSP sobre TCP.** A origem da URL (VPN, DDNS+porta, etc.) é externa ao código; o código só consome `rtsp://...` do `.env`. Não embutir biblioteca de túnel P2P nem credenciais de nuvem.
- **Desempenho acima de peso visual.** Substream para detectar/exibir. Detecção limitada (padrão 5/s por câmera); vídeo na taxa da câmera; "último frame vence" (descarta, não enfileira). Com as duas detecções off numa câmera, a inferência daquela câmera para.
- **Modelo**: YOLO26n em OpenVINO. PyTorch/Ultralytics só no script de export (`scripts/export-model`), nunca no runtime. Device (`CPU`/`GPU`/`AUTO`) vem do `.env`.
- **Classes**: `person`→PESSOA (azul); `car`/`truck`/`bus`→CARRO (branco); `motorcycle`→MOTO (branco).
- **Overlay desenhado no navegador** (canvas), não gravado no JPEG: texto nítido em qualquer tamanho.

## Comandos

```bash
pnpm install            # instala tudo (Node); o detector usa uv sync à parte
pnpm dev                # turbo: sobe painel + gateway + detector em modo dev
pnpm build              # scripts/build-se-mudou.mjs: reconstrói painel e gateway se mudaram (sem turbo)
pnpm start              # turbo run start (dev/manual). O atalho usa scripts/start.cmd: build-se-mudou + node dist
pnpm --filter detector  ...   # tarefas do detector
```

Detector (Python, dentro de apps/detector):
```bash
uv sync                 # cria .venv e instala deps
uv run zelo-export      # exporta YOLO26n -> OpenVINO (precisa rodar 1x antes do start)
uv run zelo-bench       # mede CPU x GPU, FP32 x INT8 nesta máquina
uv run zelo-detector    # roda o detector standalone
```

## Convenções de código

- TypeScript estrito em todo o Node e no painel. Sem `any` solto.
- Mensagens WebSocket sempre tipadas via `@zelo/protocol`. Ao mudar o formato, muda lá primeiro.
- Python com type hints, `ruff` para lint/format. Nada de PyTorch importado em caminho de runtime.
- Comentários explicam o *porquê* (decisão de desempenho, limite do protocolo), não o óbvio.
- Commits em português, curtos e no imperativo.

## Estado atual

- **Conexão resolvida (Tailscale).** DVR em `10.0.0.30` **ou `10.0.0.31`** (DHCP sem
  reserva: alterna ao religar; em 09/10 voltou como .31 — ajustar `DVR_HOST` no `.env`;
  o PC do site é desligado à noite) (rede do MR Despachante),
  alcançado desta máquina por subnet router Tailscale no site (DESKTOP-MGICTV7
  anuncia `10.0.0.0/24`). Acesso RTSP/TCP direto. P2P reimplementado foi descartado
  (não alcança este DVR).
- **Streams medidos:** principal = H265 1280×720 30fps (subtype=0); substream =
  H264 352×240 15fps (subtype=1), nos 4 canais.
- **Fonte de vídeo é configurável** por `ZELO_VIDEO_FONTE` = `principal` (padrão) |
  `substream` | `hibrido`. Ver `docs/modos-de-video.md`. **Em uso: `hibrido`.**
- **Modelo:** YOLO26n exportado; a saída é `[1,84,8400]` (precisa NMS, feito em
  `model.py`). Bench: GPU 25 ms (~40 inf/s), CPU 85 ms. Alvo 20 inf/s → GPU.
  YOLO26s (~3× custo) não cabe em 4×5 det/s; o ganho veio da resolução (hibrido).
- **Medido (4 canais, 26n GPU, 5 det/s):** `substream` detector 4% CPU / 378 MB,
  máquina 17%, sem motos; `hibrido` detector 9% / 584 MB, máquina 24%, pega motos.
- **App Control do Windows bloqueia os .exe do uv** (`zelo-bench`, `zelo-detector`):
  use `uv run python -m zelo_detector[.bench]`. O gateway já faz isso.
- **Cadência corrigida** (`camera.py:_Cadencia`): exibição em ~12 fps (era 7,5 por
  arredondamento do teto). Com isso, `hibrido`: detector 12% / 612 MB, máquina ~30%,
  inferência média ~38 ms (GPU dividida entre 4 canais; isolado são 25 ms).
- **Driver Iris Xe 32.0.101.7092** (o Windows mantinha o OEM Samsung de 2022;
  foi preciso escolher o driver Intel na mão no Gerenciador de Dispositivos).
  Bench: FP32 GPU 19,9 ms / CPU 54 ms; **INT8 GPU 16,9 ms / CPU 37,4 ms**.
- **INT8 em uso** (`ZELO_MODEL=yolo26n_int8`), calibrado com 160 frames das
  próprias câmeras (`export --int8`). Contra o FP32 nos mesmos frames: 136 de 140
  caixas iguais (IoU médio 0,978); diferenças só perto do limiar.
- **Smart App Control (09/10, 20:12) passou a bloquear o `resampler.pyd` do PyAV 19.0.1**
  (eventos 3077 em CodeIntegrity/Operational): detector não abre, nenhuma câmera. Os
  arquivos não mudaram — muda a reputação na nuvem. PyAV fixado em **18.0.0** (15–18
  carregam; 14.4 e 19 não). Se voltar a acontecer: testar versões numa pasta `--target`
  e fixar a que carregar. O gateway agora religa o detector com espera crescente (até 60 s).
- **App Control também bloqueia a DLL do scipy ≥ 1.16** (usada pelo nncf no
  export INT8): o extra `export` fixa `scipy<1.16`.
- **Teste de folga de 30 min ok** (INT8): máquina 28% de CPU, detector 11%, sem fila
  (atraso ~3 ms), reinício do detector em 10 s. O gateway agora descarta frames de
  cliente que não lê (janela do painel minimizada vazava ~1,5 MB/s).
- **Falsos positivos fixos** (placa, luminoso, bicicleta parada) filtrados por
  `ZELO_IGNORAR_<canal>` no `.env` (caixas a ignorar, IoU ≥ 0,5).
- **Híbrido dia/noite** (`ZELO_MODEL_NOITE=yolo26s_int8`, em uso): 26n INT8 nos canais
  coloridos, 26s INT8 só nos canais em IR (decide pela crominância, `dianoite.py`),
  carregado sob demanda com cache de compilação. Dia: custo igual ao 26n; noite:
  +6 pts GPU nos canais em IR; caminhonete do canal 3 em IR 0 → 13/15.
- **Painel sob demanda (09/10):** o detector só abre a conexão RTSP que alguém usa
  (`camera.Canal`): stream de detecção nas câmeras escolhidas (máx. 4, `.zelo-estado.json`
  na raiz, fora do git) e substream só da câmera aberta ao vivo. **Uma foto por câmera,
  só ao encerrar o ao vivo** (último quadro, PNG), salva em `.zelo-fotos/` — nunca
  periódica. Câmeras fechadas = 4 conexões com o DVR (eram 8). O gateway manda vídeo só a quem assiste e guarda a última foto. Abrir ao
  vivo uma câmera sem detecção leva ~4 s (handshake RTSP pelo relay).
- **Otimizações medidas (09/10, A/B de 5 min cada, mesmas condições):**
  pré-processamento dentro do OpenVINO (PrePostProcessor na GPU; caixas idênticas em
  220/220 frames): inferência 26n 17,8→11,1 ms, 26s 31,4→17,6 ms; decode com 1 thread
  por stream (`ZELO_DECODE_THREADS=1`): detector −15% CPU e −178 MB. Decode na GPU
  (d3d12va) foi **rejeitado**: CPU da máquina subiu (driver) e +180 MB de RAM. Ao vivo em
  binário (gateway→painel, −25% de bytes) e desenho fora do React: neutro no Edge do PC,
  ganho para o celular. Gateway escuta só em `127.0.0.1` (`ZELO_HOST`).
- **Alarme (09/10):** armar/desarmar a central Intelbras ANM 24 Net G2 pelo Cloud
  (ISECNet v1, `amt.intelbras.com.br:9015`), portado do ZELO_SECURITY_IA
  (`apps/gateway/src/alarme.ts`). Lê ao abrir/voltar ao
  painel (cache 20 s), no "atualizar", após comando (~300 ms por leitura) e, desde 11/10,
  pela vigia (ver abaixo). ARMAR com a
  central desarmada faz DESARMAR → ARMAR (bug do projeto anterior: armar direto era
  recusado por "setores abertos"); com setor aberto, anula e arma (desfaz se não armar).
  Estado vem da central e é igual em todos os painéis. `ALARME_MAC`/`ALARME_SENHA` no `.env`.
- **Rodada 2 de desempenho (09/10, medida):** Edge do painel enxuto (−50 MB), detector pela
  `.venv` sem uv (−31 MB), detector→gateway em binário (−20% de CPU com 4 ao vivo). DVR
  (MHDX 1004-C) mantido em 30 fps: 15 fps só deu −0,6 pt. Teste de 2 h sem vazamento.
  Noite real com híbrido: GPU 18% (+7), CPU igual. Quedas de stream vêm do relay do
  Tailscale (o site não aceita conexão direta).
- **Rodada 3 (10/10, medida):** modos **26n · Híbrido · 26s · Auto** no painel (Auto =
  `auto.py`, pela latência/CPU/RAM, híbrido é o piso no IR); **portão de movimento**
  (`movimento.py`, `ZELO_MOVIMENTO=1`): cena parada não converte nem infere — detector
  13,3% → 5,5% de CPU, GPU 25% → ~0–3% à noite, 0 eventos perdidos nas gravações;
  **farol** experimental (`farol.py`, `ZELO_FAROL=1`, só IR); confiança no overlay; teto de
  4 detecções em rodízio (a mais antiga sai); brotli no build do painel.
- **Rodada 4 (10/10, manhã, medida):** modelos reexportados com **entrada 640×384**
  (o quadro 16:9 desperdiçava 44% da entrada quadrada): dia `yolo26n_640x384` (FP32, 14,1 ms
  contra 16,9 do INT8 quadrado, mais fiel), noite `yolo26s_int8_640x384` (−29%). **Zoom**
  guiado por movimento no fundo da rua do canal 1 (`zoom.py`, `ZELO_ZOOM_1`, só colorido)
  para pessoa pequena ao longe. Ao vivo: CPU igual, RAM do detector −52 MB.
- **Modo 26s em uso (10/10, 10h):** de dia o 26s vê pessoa meio escondida (canal 4: 85% das
  detecções contra 3% do 26n) e +4 a +9 eventos de pessoa por câmera em 8 min, sem falsos
  nas amostras. Custo de dia contra o híbrido: CPU igual, GPU +4 pts, RAM +59 MB (o 26n
  é liberado nesse modo: `Dia` em `dianoite.py`).
- **Branch `feat/cameras-alarme-push` (10/10, tarde):** câmeras nomeadas e 5ª câmera
  (`ZELO_CAMERA_<n>="<canal do DVR>|<nome>"`; em teste a "Recanto das Flores" = clone do
  canal 3, a real fica para segunda no local), rodízio do teto de 4 testado; **agenda do
  alarme** (fuso de Brasília, 1 timer até o próximo item, `ZELO_ALARME_SIMULAR=1` para teste;
  `docs/specs/agenda-alarme.md`); push no celular = briefing em `docs/specs/push-notificacoes.md`.
  Specs em `docs/specs/`. Rollback: tag `backup/2026-10-10-antes-cameras-alarme-push`.
- **Branch `feat/push` (10/10, fim da tarde):** avisos no celular (Web Push do PWA, cifra
  própria RFC 8291 validada contra o vetor da RFC): só com o alarme **ARMADO** e nas câmeras
  marcadas no painel ("avisos" ao lado de "agenda"); uma visita = um aviso com foto e horário;
  saída troca a mesma notificação em silêncio ("ficou X"). Testado ponta a ponta com serviço
  de push falso local (pessoa real no canal 1 → aviso + foto + saída). Custo ≤ 0,04 ms por
  inferência. Spec: `docs/specs/push-notificacoes.md`. Rollback: `backup/2026-10-10-antes-push`.
  Depois: avisos também de **veículos** por câmera (pessoas/veículos/ambos/nenhum); veículo só
  conta se andar (estacionado não avisa). A/B ao vivo sem diferença.
- **Branch `feat/zonas` (10/10, noite):** avisos **por objeto** (trilhas; teto 60 por câmera e
  grupo a cada 10 min) e **zonas** de invasão/campainha desenhadas por câmera (pés no polígono
  2 inferências → alerta com foto de perto, sirene/campainha no painel; valem sempre). Cada
  zona liga/desliga sem apagar (`zonasDesligadas`; desligada nem vai ao detector) e há botões
  de teste (push com a foto de agora). **Teto medido: 104 avisos/min** com 4 câmeras e 8 zonas
  (detector 1,5% de um núcleo, gateway 2,2%); alerta 0,2 s depois de os pés entrarem.
  **Erro corrigido:** a caixa do zoom era convertida duas vezes e saía deslocada ao vivo
  (`camera._com_zoom`; no canal 4 à noite 62% das caixas de pessoa vêm do zoom); o zoom
  descarta caixa com mais de 80% da altura do recorte (telhado virava "PESSOA"). O log do
  gateway traz a caixa de cada aviso (`caixa=x,y,w,h`) para o `ZELO_IGNORAR_<canal>`.
  `ZELO_ANDANDO=4` (pessoa fraca que anda) existe, desligado: ganho pequeno. Testar push sem
  tocar o celular do usuário: serviço de push falso local. Spec: `docs/specs/zonas.md`.
  Rollback: `backup/2026-10-10-antes-zonas`.
- **Branch `feat/precisao-desempenho` (11/10, manhã):** falso **parado** avisa no máximo uma vez
  (`avisos.py`: pessoa nova avisa se andou 2% do quadro, se a confiança ≥ 0,60 ou depois de 8
  inferências; parada já avisada que pisca é a mesma trilha por 30 min; zona continua
  imediata). Avisos por câmera ganharam a opção **Zonas** (`GruposAviso.zonas`, ausente = sim).
  Som do alerta no celular: `som.ts` (categoria de mídia no iPhone, todo toque religa) — falta
  o usuário conferir no aparelho. Desempenho: conversão de cor com 1 thread e
  `GPU_QUEUE_THROTTLE=LOW` como padrão (26s: 15,6 → 6,2 ms de CPU por inferência). O **Auto**
  sobe para o 26s com 850 MB livres (o 26n vê uma telha do canal 4 como pessoa; o 26s não).
  Teste de carga com vídeo de verdade: `ZELO_ARQUIVO_<n>` (câmera lê gravação) + `ZELO_DADOS`
  (pasta de dados do gateway) + outra porta = segunda pilha isolada. Medido: 38 avisos/min
  custam +4 pontos de um núcleo; alerta de zona em 26–34 ms. Relatório:
  `docs/relatorio-2026-10-11.md`.
- **Branch `feat/avisos-perfil` (11/10, tarde):** push por **HTTP/1.1 com conexão mantida e
  aquecida** (`push.ts`, `node:https` + agente; o detector manda `aquece` quando alguém
  aparece): abrir conexão com a Apple custa 379 ms e era pago em quase todo aviso (envio 589 →
  195 ms). **HTTP/2 não:** a Apple responde 403 BadJwtToken ao token que aceita por HTTP/1.1.
  Mudança no push só vale depois de um aviso de teste real aceito (o serviço falso não pega). **Perfil de avisos** global
  (`PerfilAvisos`: intervalo 0/30/120 s por câmera e grupo; saída silenciosa, com som ou
  nenhuma); zonas sempre imediatas. **"Não é pessoa" pela tela** (`ignorar` no estado do
  gateway, somado ao `ZELO_IGNORAR_<canal>`). `ZELO_MAX_DETECCOES` (padrão 4; 8 medido com
  gravações). Painel: canvas em software (`willReadFrequently`), Edge com 4 ao vivo 620–790 →
  260 MB. "Recanto das Flores" saiu do `.env`. Teste de carga: `ZELO_ARQUIVO_<n>=720p|sub`.
- **Branch `feat/painel-celular` (11/10, tarde):** painel redesenhado para o celular (skill
  ui-ux-pro-max; spec `docs/specs/painel-celular.md`): abas Câmeras · Alarme · Avisos ·
  Ajustes (barra embaixo no celular, cabeçalho no PC), vídeo na proporção do quadro, toque de
  44 px, áreas seguras, sem emoji como ícone; fora da aba Câmeras não corre vídeo.
  `AlarmeControle` tem variante `barra` (PC) e `pagina`. **`ZELO_RAPIDO`** (padrão 1, só em
  câmera que avisa): acorda no movimento com a cena parada e confirma em 66 ms quem pôs os pés
  numa zona (alerta 100–133 ms antes; +1,5% de inferências). Push quando o **alarme** arma ou
  desarma (`PerfilAvisos.alarme`). O service worker repassa o alerta de zona à página aberta.
  Rollback: `backup/2026-10-11-antes-painel-celular`.
- **Vigia do alarme (11/10, `apps/gateway/src/vigia.ts`):** o estado chega sozinho, sem
  "atualizar". O gateway lê a central a cada 10 s com painel visível (`ZELO_ALARME_VIGIA_S`),
  a cada 30 s sem painel mas com aparelho que quer o aviso do alarme
  (`ZELO_ALARME_VIGIA_FUNDO_S`), e **não lê sem interessado** (0 = desliga). Leitura calada
  (`Alarme.espiar`): 244 ms, ≤ 10 ms de CPU; recuo até 5 min quando falha. Painel manda
  `alarme: ver/sai` conforme a visibilidade. Pulso do WebSocket a cada 30 s (painel morto sai
  em ~90 s). **Testar alarme sem tocar na central de verdade:**
  `apps/gateway/test/central-falsa.ts` + `ZELO_ALARME_NUVEM=127.0.0.1:<porta>`.
- **Smart App Control bloqueou o `turbo.exe` (11/10, 15h04):** o atalho (`scripts/start.cmd`)
  e o `pnpm build` usam `scripts/build-se-mudou.mjs` (só node; reconstrói o que mudou, 0,09 s
  quando nada mudou). `pnpm dev`/`pnpm start` (turbo) não rodam nesta máquina.
- **Branch `feat/video-4g` (11/10, noite):** ao vivo em rede móvel (spec
  `docs/specs/video-rede-movel.md`). O substream do DVR é H.264 a ~194 kbps por câmera; em
  JPEG ia a ~1.980. **Ao vivo econômico:** o detector repassa o pacote H.264 como veio
  (`camera.on_pacote`, cabeçalho `VideoHeader`), o painel decodifica com WebCodecs
  (`panel/src/lib/video.ts`, convertendo para avcC). Por aparelho, em Ajustes: Automático
  (econômico no celular, JPEG no PC) · Econômico · Normal; sem decodificar, volta ao JPEG.
  **Controle de atraso por painel** (`gateway/src/fluxo.ts`): o painel manda `recebi`, o
  gateway mantém uma janela de bytes em voo que cresce/encolhe pelo atraso das confirmações e
  descarta o que não cabe (H.264: a câmera volta no próximo quadro-chave). `ZELO_FLUXO_LOG=1`
  mostra o estado por painel. **Quedas de câmera:** vêm do Tailscale trocando direto ↔ relay
  (falta abrir UDP 41641 no roteador); a espera de reconexão não cresce mais a cada queda;
  prazo de leitura 5 s no ao vivo e 8 s na detecção. **Cão de guarda do detector**
  (`__main__._vigia`): stream aberto 45 s sem sinal = despejo das threads no registro e saída
  (o gateway religa); feito porque o detector ficou parado 16 min na produção em 11/10 sem
  causa achada — `Timeout` + `Thread 0x…` no registro é ele agindo.
  Teste de rede lenta: `scripts/rede4g.mjs` + `scripts/medir4g.mjs` contra um gateway de
  teste, nunca a produção. iPhone ainda não testado. Rollback: `backup/2026-10-11-antes-video-4g`.
- **Branch `feat/rede-4g-2` (12/10, madrugada; relatório `docs/relatorio-2026-10-12.md`):**
  `ZELO_RTSP_SONDA_MS=200` (o FFmpeg sondava até 5 s: ao vivo abre em 0,7–0,9 s, era
  3,1–3,7); quem entra no H.264 recebe o último quadro-chave guardado no gateway
  (`ZELO_CHAVE_GUARDADA`) e o 1º painel econômico de uma câmera já aberta recebe o grupo de
  quadros atual (`_Stream._repassar`); fotos só depois do primeiro `assistir`; caixas no
  cabeçalho do H.264 só quando mudam; fps da legenda = o que chegou. **Dois cães de guarda:**
  o de dentro (`__main__._vigia`) e o de fora (`gateway/src/detector.ts`: detector calado há
  mais de 75 s é morto e religado; ele manda `vivo` a cada 5 s). **Depois de reiniciar a
  produção, conferir que o detector gasta CPU e que chega quadro**, não só a porta 4800.
  Rejeitados (medidos): divisão justa entre câmeras, alvo de atraso menor, H.264 padrão no PC.
  Rollback: `backup/2026-10-11-antes-rede-4g-2`.
- **Branch `feat/ultra-8-cameras` (12/10, manhã; relatório
  `docs/relatorio-2026-10-12-ultra.md`):** **alerta de zona no toque** (`ZELO_ZONA_CEDO`): quem
  já vinha sendo seguido alerta na 1ª inferência com os pés dentro (rente à borda espera a 2ª,
  em 66 ms); junto da borda de uma zona que pode alertar, até 8 inferências a mais de 2 em 2
  quadros, **sem deixar rastro** (a vez regular não muda, aviso comum e histerese não as
  contam); zona até a borda da imagem e pés cortados pela borda de baixo contam como dentro.
  **Foto de perto** (`ZELO_FOTO_PERTO`, `fase: "perto"`): o gateway só troca o arquivo, sem
  push. Painel mostra **Econômico/Normal** junto do ao vivo. **Detector parado na partida:
  causa achada** — `create_infer_request()` ao mesmo tempo que outra thread infere congela o
  Python (GIL × memória da GPU); `model._Passagem` cria/solta InferRequest sem ninguém
  inferindo (4 travadas em 25 partidas → 0 em 80). Comparar regras de aviso: rodar o `Canal`
  do runtime sobre as gravações com o relógio do vídeo, **código do commit × código novo**
  (cópia do HEAD em outra pasta via `git archive`), e conferir a olho o que só um lado fez.
  Rollback: `backup/2026-10-12-antes-ultra`; aprovado pelo usuário no celular:
  `aprovado/2026-10-12-4g-no-celular`.
- **Branch `feat/camera-carecam` (12/10, meio-dia; relatório
  `docs/relatorio-2026-10-12-camera.md`, spec `docs/specs/camera-rtsp-propria.md`):** câmera
  **fora do DVR** por `ZELO_RTSP_<n>="<url da detecção>|<url do ao vivo>"` +
  `ZELO_CAMERA_<n>="|<nome>"` (a 1ª URL = stream principal, a 2ª = substream; senha só no
  `.env`, mascarada em todo log por `Config.mascara`); teto de **8 câmeras**
  (`config.MAX_CAMERAS`, espelhado no gateway) e de **4 detectando** (pedido do usuário:
  continuam valendo). **Sonda:** `python -m zelo_detector.sonda <endereço>` (ONVIF + caminhos
  RTSP comuns; mede codec, quadros/s, kbps, custo de decodificar; imprime o `.env` sem senha).
  **Câmera RTSP de mentira:** `scripts/rtsp-teste.py` (bateria com `RTSP=1,5` na pilha de
  teste: igual ao arquivo). A câmera "Chácara Rodrigues" (app CareCam Pro, 10.0.0.137,
  firmware `ZJ_CG32-2201`, duas lentes) **ainda não está ligada**: fica na rede da chácara, que
  este PC não alcança (mesma faixa 10.0.0.x do escritório → 4via6 do Tailscale); falta rodar a
  sonda lá. **Nunca entrar na conta do app** (derruba os usuários) nem guardar a senha dela.
  Painel: falha do H.264 não é mais definitiva (`video.ts`: 3 seguidas → JPEG por 5 min, em
  `sessionStorage`); som do alerta pendente até o áudio ligar e retomado se interrompido
  (`som.ts`); testes do painel em `apps/panel/test` (`pnpm --filter panel test`).
  `dianoite.Seletor._modelo` não recarrega o 26n liberado. Cuidado pedido: **não mexer no DVR
  nem na rede Intelbras** (nada de varredura; só o endereço pedido).
  **Decidido depois:** o PC do Zelo vai para a chácara como central (a câmera de lá na rede
  local, as Intelbras pelo Tailscale). As duas redes são 10.0.0.x: manter `accept-routes`
  ligado e criar rotas `/32` pela placa local. Roteiro: `docs/passo-a-passo-chacara.md`;
  conferidor (só lê): `scripts/chacara-confere.ps1`.
  Rollback: `backup/2026-10-12-antes-camera-carecam`.
- **Branch `feat/otimiza-5-cameras` (12/10, fim da tarde; relatório
  `docs/relatorio-2026-10-12-otimiza-5.md`):** a câmera da chácara está **ligada** (firmware
  `ZJ_CG32-2201`: RTSP na 8554, caminhos `/main` 2304×1296 e `/sub` 640×360, senha de fábrica
  só no `.env`) e chega pela **TV box da chácara** (Tailscale do Mateus, anuncia só
  `10.0.0.137/32`, "Use Tailscale subnets" desligado nela). **Nunca aprovar no painel do
  Tailscale as rotas `10.0.0.30/32` e `10.0.0.31/32` do notebook** (derruba as Intelbras).
  Ela trabalha em **uma conexão de 640×360** (duas URLs iguais → `Config.subs` usa um stream
  para detecção e ao vivo) e o ao vivo normal sai em 352×198 (`ZELO_VIVO_LARGURA_5`).
  **Quedas das Intelbras:** painel em aba oculta que "piscava" visível pedia e cancelava o ao
  vivo a cada 2 s e o DVR respondia 5XX; agora o stream do ao vivo espera 8 s para fechar
  (`ZELO_VIVO_ESPERA_S`) e o painel filtra a piscada (`VISIVEL_MS`). Medir quedas:
  `node scripts/quedas.mjs`. **Busca de endereço** da câmera (`ZELO_BUSCA_<n>`, `busca.py`,
  botão "Procurar câmera"): pronta, desligada até a TV box anunciar a rede da chácara por
  4via6. Em aberto: a câmera da chácara alterna minutos bons e muito ruins de fora (túnel
  limpo; ela mesma responde devagar). **Ao vivo com mínimo de 11 quadros/s:** a cadência do
  ao vivo tem folga (`camera._Cadencia`, "balde furado"; `ZELO_VIVO_FOLGA=2`) e o teto em uso
  é 15 (`ZELO_DISPLAY_FPS=15`); a da detecção não mudou. Bateria de 5 câmeras:
  `scratchpad g4/pilha5.mjs` + `scripts/medir4g.mjs` (agora com pior segundo) e perfil 5G no
  `scripts/rede4g.mjs`. Piora conhecida: atraso do ao vivo NORMAL em 4G bom (+100 ms). O que
  ainda zera as câmeras por segundos são os apagões do caminho do Tailscale (já existiam: ver
  o registro do `monitor-rede.ps1` da Área de Trabalho, que também é quem anuncia as rotas do
  DVR neste notebook). Rollback: `backup/2026-10-12-antes-otimiza-5`.
- **Branch `feat/autonomo` (12/10, noite; relatório `docs/relatorio-2026-10-12-autonomo.md`):**
  **quadros por segundo do ao vivo normal** escolhidos no painel (Ajustes: Automático · 11–15;
  `FpsVivo` no protocolo, `estado.fps` no gateway) e **automático** em `detector/fps.py`
  (`Regente`, chamado da thread `_vigia` a cada 5 s, só com alguém assistindo em JPEG): baixa
  até 12 com CPU > 85%, RAM livre < 350 MB, inferência > 120 ms ou quando o painel MAIS BEM
  ligado descarta quadros (o gateway manda `rede` ao detector; um celular em 4G não baixa os
  quadros do PC). A vigia do alarme também roda (30 s) quando alguma câmera avisa com o alarme
  armado: o aviso não espera a central. Atraso do aviso dentro do Zelo: 22–41 ms (mediana);
  o push já usa `Urgency: high`. **Falsos positivos:** as fotos de `.zelo-eventos/` são a melhor
  fonte (montagem por câmera e conferência a olho): telhas na câmera 4 e prateleiras/banco de
  carro na 3 eram de 10–11/10 e o estado atual (26s no Auto, `ZELO_IGNORAR_4`, regra do
  parado) não os deixa passar. Os avisos de pessoa/veículo estão desligados em todas as
  câmeras no painel (escolha do usuário). Pilhas de teste: `g4/pilha5.mjs` (5 câmeras, `VAR`,
  `HORA`, `FPS_MODO`, `LAT=1` mede o atraso dos avisos) e `g4/pilha8.mjs` (8; zerar
  `ZELO_RTSP_5` nela, senão herda a câmera da chácara do `.env`). **Depois (22h–23h):** o
  `Regente` virou uma **escada** (resolução menor → 13 → 12 quadros/s → JPEG qualidade 55) com
  dois seletores no painel (quadros e resolução; `VideoNormal`/`ResVivo` no protocolo;
  `Canal.define_video`); **"Não é veículo/pessoa" no cartão do aviso** (`ignorarEvento`; caixa
  ignorada com 5º número = grupo, regra `camera._no_lugar`; caixas dos avisos em
  `.zelo-eventos/caixas.json`); **caminhão/carreta** são `sub` da caixa (por dentro CARRO;
  carreta = heurística de forma, sem validação) e **cachorro** é o grupo `animais` (COCO 16),
  desligado por padrão e só nas câmeras de `config.animais` (as fora do DVR). Rejeitado:
  `skip_loop_filter` no decode (perde caixas à noite). `ZELO_FAROL=1` já estava em uso. As
  quedas de 5–8 s são o caminho direto do Tailscale até o escritório morrendo (o da chácara,
  por IPv6, é estável): pedir IPv6 no roteador do escritório. Rollback:
  `backup/2026-10-12-antes-autonomo`.
- **Branch `feat/nove-cameras` (13/10, manhã; relatório `docs/relatorio-2026-10-13-nove-cameras.md`,
  spec `docs/specs/nove-cameras.md`):** teto de **9 câmeras** (`MAX_CAMERAS`; o cliente vai ter
  8: faltam Garagem, Entrada da Chácara e Recanto das Flores), 4 detectando. **Bateria no
  repositório:** `scripts/bateria/` (pilha9, bateria9, ab-quedas, tabela9; skill
  `zelo-bateria`; agente `zelo-cameras` para ligar câmera nova) — porta 4801, push falso,
  central de mentira; não buildar nem editar o detector com ela rodando. **Sonda de caminho**
  (`camera.sonda_caminho`, `ZELO_CAMINHO_SONDA`): depois de uma queda o stream manda um pedido
  de conexão a cada 0,3 s e só reabre o RTSP quando a câmera responde (volta em ~0,5 s; antes
  0,9–12,8 s). **Porte** (`porte.py`, `ZELO_PORTE`): CAMINHÃO/CARRETA só com altura ≥ 1,55× a
  de um carro no mesmo ponto da mesma câmera, confiança ≥ 0,5 e caixa ≥ 8% do quadro (o
  "truck" do COCO inclui caminhonete e furgão: 6 de 24 eram caminhão). **Cachorro avisa**
  (grupo `animais`, letra `a`; parado só com confiança) e tem "Não é cachorro" (5º número 3).
  **Vídeo normal:** com 6+ câmeras ao vivo o automático já usa a resolução menor
  (`fps.MUITAS`); perda > 50% desce a escada a cada 5 s; painel perdendo ≥ 30% por 10 s recebe
  `redeLenta` e, em "Automático", passa ao econômico (`ZELO_REDE_LENTA`). Grade 3×3 com 9
  câmeras. Pesquisa de 13/10: o apagão do Tailscale tem relógio fixo no cliente (até ~6,5 s
  só no caminho morto); iPhone não mostra imagem nem botões no aviso web (só Android).
  Rollback: `backup/2026-10-13-antes-nove-cameras`.
- **Branch `feat/deteccao-7-cameras` (13/10, manhã; relatório `docs/relatorio-2026-10-13-deteccao-7.md`):**
  7 câmeras no ar: 1–4 do DVR, 5 Chácara, **6 Garagem e 7 Recanto das Flores** (Xiongmai HEVC na
  `192.168.1.x` do escritório, `.104` e `.103`, anunciadas pelo PC de lá no Tailscale; credencial
  reaproveitada do `iron.db` do ZELO_SECURITY_IA; senha XM no caminho mascarada por
  `config._CRED_XM`). **Teto de detecção 6** com seletor no painel **4 · 6 · Automático**
  (`teto.py`: o automático pausa as últimas ligadas quando falta máquina e as devolve depois;
  `TetoMsg`/`tetoDeteccao` no protocolo). **Garagem por lente** (`ZELO_DUAS_LENTES="6"`, duas lentes
  empilhadas, uma inferência por lente: +16% de quadros com pessoa). **Auto do modelo sobe ao 26s
  com 700 MB livres** (era 850; desce abaixo de 450): com 7 câmeras ficava no 26n e perdia gente
  (Recanto: 26s 243 × 26n 150 quadros com pessoa). **Econômico com câmera HEVC:** o detector avisa
  `semH264` e o painel econômico recebe o JPEG dela (antes ficava em "Abrindo…"). **Automático do
  vídeo no celular = normal**; econômico só com `redeLenta` ou dados móveis (`emDadosMoveis`).
  **Prazo de abrir cresce** com câmera lenta (8 → 16 → 30 s, `_ABRIR_MAX_S`). Push lento (> 500 ms
  para o serviço aceitar) vai ao registro. Lição: depois de mexer no detector, subir a pilha de
  teste antes da produção (um `NameError` no leitor de comandos só apareceu ao subir).
  Rollback: `backup/2026-10-13-antes-deteccao-7`.
- **Branch `feat/estabilidade-7` (13/10, tarde; relatório `docs/relatorio-2026-10-13-estabilidade-7.md`):**
  seletor do teto **4 · 5 · 6 · Auto**; bateria intercalada `scripts/bateria/ab-tetos.sh` (4×5×6
  com as 7 câmeras reais, `CENARIO=real7` na pilha9): custo dentro do ruído entre os três (o portão
  de movimento faz o custo seguir o que se mexe). **Pacote corrompido é pulado** em vez de derrubar
  a câmera (`camera._RUINS_MAX`). Painel: Ajustes e Avisos sob demanda (`React.lazy`) e sem
  tailwind-merge: JS inicial 92,8 → 83,2 KB comprimido. JPEG econômico das HEVC a 10 quadros/s
  (`ZELO_ECON_HEVC_HZ`; 11 piorou o atraso no 4G). `ZELO_ANDANDO` no canal 3 não acrescentou nada.
  Rollback: `backup/2026-10-13-antes-estabilidade-7`.
- **Branch `feat/operacao` (13/10, tarde; relatório `docs/relatorio-2026-10-13-operacao.md`):**
  **reiniciar a produção só com `powershell -File scripts
einicia-producao.ps1`**: constrói, roda o
  teste de fumaça (`scripts/fumaca.mjs`: pilha de teste com as 7 câmeras, vídeo normal e econômico,
  teto, erros) e só então reinicia; no fim confere a produção. **Tarefa do Windows "Zelo"**
  (`scripts/instala-servico.ps1`, desfaz com `remove-servico.ps1`): sobe ao entrar no Windows e
  `scripts/servico.cmd` religa o gateway 10 s depois de cair (a opção "reiniciar se falhar" da
  tarefa NÃO funciona quando o programa sai com erro: medido, não voltou em 3 min). Registro em
  `logs/servico.log`. **`GET /saude`** no gateway (JSON: detector, fase de cada conexão, teto,
  memória). **Backup diário** de `.zelo-estado.json` e `caixas.json` em `.zelo-backup/` (14 dias).
  **Painel em Preact** (alias no `vite.config.ts`; o código continua escrito em React): JS inicial
  92,8 → 32,2 KB comprimido; todas as abas, interruptores, teto, normal e econômico conferidos.
  Conexão antiga não avisa mais "parado" depois da nova dizer "streaming".
  Rollback: `backup/2026-10-13-antes-operacao`.
- **Branch `feat/otimiza-final` (13/10, fim da tarde; relatório `docs/relatorio-2026-10-13-final.md`):**
  detecção medida em todas as câmeras com gravações da tarde (`scripts/bateria/avalia_deteccao.py`:
  26s × 26n + recortes sorteados para conferir a olho). **Regra de forma** (`camera._forma`,
  `ZELO_FORMA_PX=24`): PESSOA minúscula e quadrada sai — tirou o capacete da Garagem (297 caixas) e
  nenhuma pessoa real em 4.592 (`avalia_forma.py`). **Tarefa do Windows em prioridade normal** (era 7,
  "abaixo do normal"); A/B com carga (`ab-prioridade.mjs`): sem diferença medida (a máquina não
  satura). Painel: interruptor nativo no lugar da Radix → 26,6 KB comprimidos (92,8 no início do dia).
  Não gravar a câmera da Chácara enquanto o usuário usa: ela fica lenta para todos.
  Rollback: `backup/2026-10-13-antes-otimiza-final`.
- **Branch `feat/inteligente` (13/10, noite; relatório `docs/relatorio-2026-10-13-inteligente.md`):**
  a máquina vive com 440–500 MB livres. **Auto do modelo:** só a RAM crítica (< 300 MB por 30 s) troca
  o modelo, direto ao 26n (o híbrido não poupa RAM: mantém o 26s por até 10 min); sobe ao 26s com
  550 MB; **parte no 26s** com > 450 MB livres (`RAM_PARTIDA_MB`). **Fumaça leve** com < 1.200 MB livres
  (detecta só a Garagem); a **pilha de teste recusa** subir com < 400 MB (`RAM_MIN`); fumaça e
  medidores precisam **confirmar os quadros** (`recebi`, `confirma: true`), senão veem buracos de
  3–8 s que o painel não tem. Rejeitado: portão de movimento por lente na Garagem (perde pessoa
  parada). Rollback: `backup/2026-10-13-antes-inteligente`.
- **Branch `feat/rede-movel-3` (13/10, noite; relatório `docs/relatorio-2026-10-13-rede-movel.md`):**
  o celular no 4G mostrava 2–10 quadros/s com 70 Mbps de internet: 7 câmeras em JPEG pedem ~17 Mbps
  e o caminho levava ~5. **Câmera HEVC no econômico = H.264 recodificado no detector**
  (`recodifica.py`, libx264; `ZELO_ECON_RECODIFICA`, `ZELO_ECON_CRF=27`): econômico de 7 câmeras
  5,24 → 1,76 Mbps, Garagem/Recanto a 12 quadros/s, CPU igual. **Modo pelo caminho medido**
  (`gateway/src/caminho.ts`): perda (metade em 2,5 s ou 30% em duas), ida e volta ≥ 45 ms ao
  conectar (`ZELO_LONGE_MS`) e < 12 ms devolve o normal; "longe" só com medida sem vídeo no
  caminho. Painel: lembra da rede lenta 10 min, **"Normal" à mão cede à perda**, falha do H.264
  vale só para a câmera (`AssistirMsg.jpeg`). O registro diz o modo de cada aparelho e o motivo.
  Bateria: `scripts/bateria/ab-movel.sh`, `ab-recodifica.sh`, perfis 4905–4907 no `rede4g.mjs`;
  medidor com `--ack` e `--auto`/`--cede`. Falta o usuário conferir no iPhone em 4G.
  Rollback: `backup/2026-10-13-antes-rede-movel-3`.
- **Branch `feat/rodada-14` (14/10, tarde; relatório `docs/relatorio-2026-10-14-rodada.md`):**
  **ponte do ao vivo** (`camera.Canal._emite_ponte`, `ZELO_PONTE_S=5`, 0 desliga): enquanto o
  substream de um canal do DVR que detecta abre (~0,7 s pelo Tailscale), o painel recebe o quadro do
  stream de detecção reduzido ao tamanho do substream; o econômico também, até o 1º quadro-chave
  (`fluxo.aguardaChave`, `ponte` no cabeçalho do quadro). Abrir: 0,73 → 0,01–0,04 s (PC), 0,84 →
  0,12 s (4G). **Painel:** o "longe" de cada conexão não apaga a "perda" lembrada
  (`video.proximaRede`; o iPhone com "Normal" à mão reabria no JPEG). **Bateria:** `rodada14.sh`
  (abrir câmera + PC/5G/4G + avisos), `abrir.mjs`, `DVR_RTSP=1` + `RTSP_ATRASO_MS=60` na pilha9,
  `tabela14.py`, `lat.py` (a troca silenciosa da saída não é atraso de aviso). `pgrep` não existe no
  Git Bash daqui: checar porta com `(echo > /dev/tcp/127.0.0.1/4900)`. `logs/servico.log` não separa
  por dia: conferir a data antes de culpar uma medição. Rejeitado: JPEG com Huffman otimizado.
  Rollback: `backup/2026-10-14-antes-rodada-14`.
- **Câmera 8 "Casa da Roça" no ar (14/10, ~18h30) — o cliente fecha em 8 câmeras.** Xiongmai
  XM535 (10.0.0.155, chácara, pela TV box `btv-b13`), stream menor HEVC 640×720, uma conexão para os
  dois papéis. **Câmera Xiongmai não usa `admin`:** usuário/senha gerados pelo app vêm no caminho e
  a própria câmera os informa sem senha pelo ONVIF (8899, `GetProfiles` + `GetStreamUri`; o
  ZELO_SECURITY_IA fazia assim). Antes disso foram 7 recusas (401) tentando `admin`. O stream
  anunciado pelo ONVIF como H.264 800×448 é HEVC 640×720 de verdade.
- **Branch `feat/oito-cameras` (14/10, noite; relatório `docs/relatorio-2026-10-14-oito-cameras.md`):**
  econômico das recodificadas (HEVC) com **quadro-chave a cada 6 s** (`ZELO_ECON_CHAVE_S`) e
  **quadro-chave pedido quando o gateway descarta** um pacote H.264 (`ZELO_CHAVE_NA_PERDA`): 4G de
  3 Mbps com 8 câmeras 11,4 → 13,2 q/s. **`medir4g.mjs` corrigido** (contava quadros durante a medida
  da CPU: quadros/s anteriores com `--pid` saíam inflados). Bateria `CENARIO=real8` (8 câmeras; a 8 usa
  a gravação da Garagem: o gravador perde quadros da Xiongmai, cujo quadro-chave chega sem dts).
  Xiongmai mandam 12 q/s (limite da câmera). Comparação com o app Intelbras: `docs/zelo-x-intelbras.md`.
  Rollback: `backup/2026-10-14-antes-oito-cameras`.
- **Branch `feat/rodada-noite` (15/10, madrugada; relatório `docs/relatorio-2026-10-14-noite.md`):**
  **medidor de CPU por etapa** (`zelo_detector/perfil.py`, `ZELO_PERFIL=<s>`, desligado = zero) —
  maiores custos: decodificar o 720p do DVR a 30 q/s e a inferência (~15 ms de CPU por chamada, o
  driver esperando a GPU). **OpenCV com 1 thread** (`ZELO_CV_THREADS`, padrão 1). A/B de CPU por fase:
  `scripts/bateria/ab-cpu.sh` + `cpu_fases.py`. Substream do DVR com chave a cada 4 s: medido, não
  vale (`ab-gop.sh`, `SUB_GOP` na pilha). Rollback: `backup/2026-10-14-antes-rodada-noite`.
- **Branch `feat/zonas-som` (15/10, manhã; relatório `docs/relatorio-2026-10-15-zonas-som.md`):** a
  invasão do canal 4 "não alertava" porque estava **desligada** (toque duplo no interruptor de 20 px
  ligava e desligava no mesmo segundo). Interruptor com repique de 0,7 s e 44 px; zona desligada em
  vermelho e na aba Avisos com "ligar". **Som no iPhone:** o push e a chave de silencioso deixavam o
  áudio da página "interrupted" — `som.ts` faz suspend+resume e recria no toque; "testar" toca no
  próprio toque (`tocaTeste`); o service worker mostra o push de zona **sem som** com o painel visível.
  **Teste ponta a ponta:** `node scripts/e2e/zonas-som.mjs` (Playwright `playwright-core` + Edge, contra a
  pilha 4801; nunca a produção). Rollback: `backup/2026-10-15-antes-zonas-som`.
- **Branch `feat/zonas-todas` (15/10, manhã; relatório `docs/relatorio-2026-10-15-zonas-todas.md`):**
  **push sempre pronto** (`push.ts`, `ZELO_PUSH_QUENTE`): uma conexão aberta por aparelho de cada
  serviço (a Apple fecha a parada em ~745 s; abrir custa ~0,4 s; os 2 iPhones pagavam juntos), reaberta
  quando fecha; todo push vai ao registro com o tempo e "conexão pronta/aberta agora". **Ponta a ponta de
  todas as zonas** (`scripts/e2e/zonas-todas.mjs`, `--so-estresse`): 8 câmeras × 2 zonas × celular e PC
  + 3 aparelhos juntos com observador do gateway. Push falso com `ATRASO_MS` e `FECHA_OCIOSA_MS` imita a
  Apple; `ab-push-quente.mjs` (2 aparelhos) e `ab-push.sh` (bateria completa). Queda real de 15/10
  07:09–09:30: TV box da chácara não voltou porque o relógio dela não se acertou. Rollback:
  `backup/2026-10-15-antes-zonas-todas`.
- **Branch `feat/aviso-local` (15/10; relatório `docs/relatorio-2026-10-15-aviso-local.md`):** push quando
  um **local inteiro** fica sem câmera > 5 min e quando volta (`gateway/src/locais.ts`,
  `ZELO_LOCAIS="Escritório=1,2,3,4,6,7;Chácara=5,8"`, `ZELO_LOCAL_FORA_S`/`_VOLTA_S`; sem a linha, nada).
  Usa só as fases que o detector já manda; local "fora" = tem conexão aberta e nenhuma transmitindo
  (sem conexão aberta = desconhecido, não avisa). Volta só depois de 60 s de pé (piscada não avisa).
  `PerfilAvisos.locais` (aba Avisos), `locais` na `/saude`. Teste: `scripts/bateria/locais9.mjs` na
  pilha 4801 com prazos curtos. Rollback: `backup/2026-10-15-antes-aviso-local`.
- **Branch `etapa_final` (15/10, tarde; relatório `docs/relatorio-2026-10-15-etapa-final.md`):** os
  quadros de TODAS as câmeras chegam aos pares pela rede (0 e ~130 ms; a câmera os marca certinho):
  **compasso do ao vivo** no painel (`lib/compasso.ts`; `pts` no cabeçalho do quadro/pacote; espera
  adaptativa, teto 250 ms por quadro, passo do relógio de cada câmera por mínimos quadrados;
  `?compasso=0` desliga): travadas na tela 17–21 → 0–6 em 30 s com as 8 ao vivo. **Inferência numa
  thread própria por câmera** (`camera.Canal._laco_deteccao`, `ZELO_DETECCAO_A_PARTE`): a Garagem no
  econômico 4 → 12 q/s, GPU −8 pts; o cão de guarda vê inferência travada. Escada do vídeo só por CPU
  e perda (RAM e latência saíram). **Teto 5** em uso e **prioridade no teto** (zona ligada > avisa >
  ordem). **Carro miúdo** (`porte.e_miudo`, `ZELO_MIUDO`): o objeto ao pé da bandeira do canal 2. Painel
  desta máquina nunca vai ao econômico (`ehLocal`); painel novo recebe as fases. Medidores:
  `scripts/bateria/fluidez.mjs` (+`fluidez-tabela.mjs`), `ab-deteccao.sh`, `avalia_miudo.py`, `ack_rtsp.py`.
  Rejeitado (medido): ACK a cada segmento no RTSP; Huffman otimizado nas fotos dos avisos.
  Rollback: `backup/2026-10-15-antes-etapa-final`.
- **Licença mensal (15/10, noite; branch `etapa_final`; relatório `docs/relatorio-2026-10-15-licenca.md`,
  política `docs/licenciamento.md`):** licença assinada com Ed25519 (`node:crypto`), conferida **só no
  gateway** (`licenca.ts`), em cache (`.zelo-licenca/`), consultada 30 s depois de subir, a cada 24 h e a
  cada 60 s com renovação pendente (ETag; falha = recuo até 1 h). Estados ativa · próxima · tolerância
  (7 d) · suspensa · sem licença; sem internet vale a última válida (cada etapa +3 d). Suspende **por
  etapas assinadas na licença**, só dentro de `SUSPENSIVEIS` (padrão escolhido pelo dono: dia 8
  `video_remoto` — câmera com alerta de zona < 10 min continua; dia 16 `avisos_objeto` + `fotos_remotas`
  — foto de zona sempre abre; dia 31 `ajustes` — ligar zona e alarme continuam). **Nunca:** vídeo nesta
  máquina, detecção, zonas (alerta e push), alarme, local sem câmera. Ferramenta do dono: `tools/licenca-admin` (chave com senha + DPAPI,
  fora do repositório; publica em GitHub Pages). Sem chave pública em `licenca-chave.ts` ou sem
  `ZELO_LICENCA_URL`/`_INSTALACAO` = desligada. Testar sem a produção: `scripts/bateria/licenca-ponta.mjs`,
  `scripts/e2e/licenca-painel.mjs`, `ab-licenca.mjs`; gateway sozinho com `detector-falso.mjs`
  (`ZELO_DETECTOR_CMD`) e `gateway-carga.mjs`. Rollback: commit `0cc8bb1`.
- **Rodada de 16/10 no PC do Zelo (branch `etapa_final`; relatório `docs/relatorio-2026-10-16-otimizacao.md`):**
  licença na máquina real: A/B dentro do ruído (+2–3 MB no gateway); `pilha9.mjs` não herda mais a licença
  de produção (`PILHA_LICENCA_*`). **Zona por toque** validada nas gravações (+3 alertas reais, 0 falsos).
  **Windows (aprovado):** OneDrive era a causa do Explorer a 16–22% de um núcleo (fechado, fora da
  inicialização; Bixby, Copilot, Edge/Firefox fora do boot; estado anterior em `medicoes/2026-10-16_windows-antes`).
  **Som do alerta no iPhone/Android** (registro `[som]` no `servico.log`): WebAudio "running e mudo"
  (WebKit 283419) → reserva por elemento `<audio>` liberado no 1º toque; toque no push não recarrega o
  painel (`sw.js` manda "abrir"); destrava no `touchend`/`click`; sons em fila; sem botão "tocar som". Em
  segundo plano toca sozinho; com o app FECHADO só no 1º toque (regra do Safari; só app nativo resolveria).
  **Caixa que anda** (`ZELO_CAIXA_ANDA`, padrão 1): o detector manda vx/vy e `bts`; o painel anda a caixa
  até 0,4 s; **`ZELO_DETECT_RAPIDO=1,2`** (no `.env`): 10 det/s com veículo andando, trava pela inferência
  média > 60 ms. Caixa que perde o veículo: ~38% → 7–8% (`scripts/bateria/avalia_caixa_canal.py`).
  **Testes pesados só à noite:** de dia derrubam a produção (limite de energia do notebook; 12:35 de 16/10,
  inferência 24–77 → 104–423 ms). **Testar com o usuário um push por vez.** Rejeitado: `ImageDecoder` no
  painel (Edge inteiro igual, RAM +340–970 MB; medir sempre todos os processos do navegador —
  `painel-cpu.mjs --painel`, `ZELO_PAINEL_DIR`). Linha de base da produção: `scripts/bateria/base-producao.mjs`.
  Bateria noturna: `scripts/bateria/noite.sh`. Rollback: tag `backup/2026-10-16-antes-otimizacao`.
- Relatórios: `docs/relatorio-2026-10-08.md`, `docs/relatorio-2026-10-10.md`. Rollback: tags
  `backup/2026-10-08-*`, `backup/2026-10-10-*`.
- Pendências em `TODO.md` (RAM do Edge, noite real com o híbrido, reconexão após queda).

Detalhes e passo a passo completo: `BRIEFING.md`.
