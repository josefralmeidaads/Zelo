# Zelo

Painel local de videomonitoramento com detecção de **PESSOA**, **CARRO** e **MOTO** (caminhão/carreta como
rótulo; cachorro nas câmeras fora do DVR), zonas de invasão/campainha, avisos no celular (Web Push do PWA) e
alarme Intelbras. Até 9 câmeras (o cliente tem 8: 4 de um DVR Intelbras e 4 de endereço RTSP próprio). Roda
inteiro nesta máquina (Windows, i5-1235U, Iris Xe, 8 GB), sem nuvem própria; o celular chega pelo Tailscale.

## Arquitetura (3 processos)

```
RTSP (por câmera) ─▶ detector (Python/OpenVINO) ─stdin/stdout─▶ gateway (Node) ─WebSocket─▶ painel (navegador)
```

- **apps/detector** (Python 3.12, `.venv`): por câmera abre só o que alguém usa — stream de detecção (principal
  720p HEVC do DVR; nas câmeras próprias, o menor) e stream do ao vivo (substream). Decodifica com PyAV, infere
  YOLO26 em OpenVINO (26s 512×320 **sem quantizar** no IR e no Auto com RAM; 26n de dia sem RAM) numa thread por câmera,
  5 det/s (10/s com veículo andando nos canais de `ZELO_DETECT_RAPIDO`). Manda ao gateway, em binário, cada
  quadro com as caixas daquele quadro (+ velocidade para a caixa andar), avisos e zonas.
- **apps/gateway** (Node 22, TypeScript): supervisor do detector (dois cães de guarda), hub WebSocket com
  controle de atraso por painel, push, alarme (vigia), licença, fotos, `/saude`. Serve o painel buildado. É o
  único processo que a tarefa "Zelo" inicia.
- **apps/panel** (Vite + React 19 escrito, **Preact** no build, Tailwind v4): sob demanda; abas Câmeras · Alarme
  · Avisos · Ajustes. Ao vivo normal (JPEG) ou econômico (H.264 por WebCodecs), compasso pelo pts, overlay no
  canvas. Janela oculta = não pede vídeo.
- **packages/protocol**: tipos TypeScript das mensagens. Fonte única da verdade entre gateway e painel.

## Regra nº 1: desempenho e precisão nunca pioram

**Ultra leve, ultra performático, ultra preciso.** Toda mudança mantém ou melhora desempenho **e** precisão, ou
entra com limite explícito e desligável. Antes de mexer: linha de base. Para aceitar: A/B **intercalado**
(A·B·B·A) na pilha de teste e eventos nas gravações, conferindo amostras a olho. Recurso parado = custo ~0.
Pesquise na web (docs oficiais, papers recentes) antes de técnica nova e cite as fontes.
- Método: skill `zelo-desempenho`; ferramentas: `scripts/bateria/README.md` e skill `zelo-bateria`; agente
  `zelo-desempenho` decide se fica.
- Rodada completa de melhoria: **`docs/prompt-melhoria-continua.md`** + skill `zelo-auditoria` + agente
  `zelo-auditor`. Última auditoria: `docs/auditoria-2026-10-16.md`.
- Limites e **rejeitados** (não repetir sem fato novo): `docs/specs/orcamento-desempenho.md`.

## Regras do projeto

- **Segredos só no `.env`** (raiz, fora do git). Nunca commitar serial, usuário, senha ou host. Referência:
  `.env.example`; todas as variáveis: `docs/specs/variaveis.md` (`node scripts/variaveis.mjs`). Nunca imprimir
  senha (mascarar, inclusive o formato Xiongmai `password=`). **Claude não digita senha.**
- Acesso às câmeras por **RTSP sobre TCP**; a origem da URL é externa ao código. Sem túnel P2P nem nuvem.
- **Não mexer** no DVR, na rede Intelbras (nada de varredura), nas rotas do Tailscale (**nunca aprovar
  `10.0.0.30/32` e `10.0.0.31/32` do notebook**), na conta do app CareCam (derruba os usuários). Não gravar a
  câmera da Chácara com o cliente usando. Não armar/desarmar a central real para testar.
- **Windows** (energia, inicialização, serviços, drivers, registro): só com aprovação do dono, mostrando o que
  muda, o ganho e como desfazer; estado anterior salvo em `medicoes/`.
- **Licença:** a regra (etapas e o que nunca é suspenso) só muda com o dono. Política: `docs/licenciamento.md`.
- **Teste na pilha 4801** (`scripts/bateria/pilha9.mjs`), nunca na produção. **Pesado só depois das 19h**: de dia
  derruba a produção (limite de energia do notebook).
- **Produção só reinicia com `powershell -File scripts\reinicia-producao.ps1`**; depois conferir que o detector
  gasta CPU e que chega quadro, não só a porta 4800.
- **Teste com o celular do usuário: um push por vez**, esperando a confirmação; zonas reais pausadas e
  religadas como estavam.
- Modelo: PyTorch/Ultralytics só no export (`apps/detector/zelo_detector/export.py`), nunca no runtime.
- Classes: `person`→PESSOA (azul); `car`/`truck`/`bus`→CARRO e `motorcycle`→MOTO (branco). O tipo
  do veículo é só rótulo: `truck`→CAMINHÃO/CARRETA e `bus`→ÔNIBUS, e o `porte.py` só o mantém em
  quem tem porte para isso (a régua de altura por faixa, guardada em `.zelo-porte.json`).
- Overlay desenhado no navegador (canvas), nunca gravado no JPEG.

## Comandos

```bash
pnpm install                      # Node; o detector usa a .venv (cd apps/detector && uv sync)
node scripts/build-se-mudou.mjs   # = pnpm build (turbo.exe é bloqueado pelo Smart App Control)
pnpm --filter panel test          # testes do painel; idem gateway
powershell -File scripts\reinicia-producao.ps1   # build + fumaça + reinício + conferência
```
Detector (dentro de `apps/detector`): `.venv/Scripts/python.exe -m zelo_detector[.bench|.sonda|.baixar]` — os
`.exe` do uv são bloqueados pelo App Control. Testes: cada `tests/test_*.py` roda sozinho.
`pnpm dev`/`pnpm start` (turbo) **não rodam nesta máquina**; nunca usar Vite dev para usar ou medir.

## Convenções de código

- TypeScript estrito em todo o Node e no painel. Sem `any` solto.
- Mensagens sempre tipadas via `@zelo/protocol`. Ao mudar o formato, muda lá primeiro.
- Python com type hints e `ruff`. Nada de PyTorch em caminho de runtime.
- Comentários explicam o *porquê* (decisão de desempenho, limite medido), não o óbvio.
- Commits em português, curtos e no imperativo. Cada rodada numa branch com tag `backup/<data>-antes-<assunto>`.

## Onde está cada coisa

| | |
|---|---|
| specs (comportamento esperado) | `docs/specs/` — zonas, push, som do alerta, caixa no ao vivo, vídeo em rede móvel, câmeras, alarme, orçamento, variáveis |
| relatórios por rodada | `docs/relatorio-AAAA-MM-DD-*.md` (o mais recente: `relatorio-2026-10-16-otimizacao.md`) |
| histórico de cada branch (o antigo "Estado atual") | `docs/historico.md` |
| pendências | `TODO.md` |
| passo a passo de instalação | `BRIEFING.md`, `docs/passo-a-passo-*.md` |
| skills | `.claude/skills/` (zelo-auditoria, zelo-desempenho, zelo-bateria, zelo-build, zelo-detector, zelo-caixa, zelo-som-celular) |
| agentes | `.claude/agents/` (zelo-auditor, zelo-desempenho, zelo-cameras, zelo-conexao, zelo-ui) |

## Estado vigente (29/10/2026)

- **Atalhos (Área de Trabalho): dois**, com o ícone do Zelo — `ZELO SECURY (INICIAR-REINICIAR)`
  (`zelo-servico.cmd`) e `ZELO SECURY (PAINEL)` (`zelo-painel.cmd`, que confere `/saude`, sobe o
  Zelo pela tarefa do Windows se preciso e só então abre o painel em modo app). Recriar:
  `scripts/make-shortcuts.ps1` (`-ComCelular` acrescenta o do tamanho de celular).
- **Partida:** tarefa "Zelo" **ao logar** (sem gatilho de boot, decisão do dono); `servico.cmd`
  espera o Tailscale conectar antes de subir (`scripts/espera-rede.mjs`, até 45 s, nunca bloqueia).
- **Som:** sirene e campainha **nunca** saem juntas — uma espera a outra, pela hora de criação.

- **Entrega ao cliente:** os **dois** atalhos acima, com o ícone do Zelo (`scripts/zelo.ico`,
  gerado por `scripts/gera-icones.py`); o painel tem `favicon.ico` de verdade. O Zelo sobe pela
  tarefa "Zelo" **ao entrar no Windows**, e **fica assim**: o dono decidiu em 18/10 não usar
  gatilho de boot.
- **Ritmo dos canais 1 e 2: 10/s é o teto** (medido em 17/10 com 7 ritmos nas gravações): 12 e 15/s
  pioram a faixa rápida. Não oferecer escolha de ritmo no painel sem fato novo.

- **Rede das câmeras (20/10):** `DVR_HOST` e `ZELO_HOSTS_<n>` aceitam vários endereços; o
  detector sonda e fica com o que responde, preferindo o caminho que não passa pelo
  Tailscale. Painel: Ajustes > Rede das câmeras (Local · Automático · Externa), **modo da
  máquina que lê as câmeras**, não do aparelho que assiste. Nenhum modo derruba câmera.
  Dentro da rede local, as rotas do Tailscale ganhavam da placa de rede e tudo dava a volta
  pelo túnel. **Aplicado em 20/10** (pelo dono, com administrador): tarefa do Windows
  "Zelo rede" acordada por evento (ligar a máquina, rede conecta/cai) + pedido do gateway
  quando câmera cai ou dá a volta; `scripts/instala-rede-local.ps1 -Instalar -ComMetrica`
  (`-Remover` desfaz tudo). Métricas das placas: Ethernet 35 → 2, Wi-Fi 40 → 3 — é o que
  desempata a câmera que o Tailscale anuncia em /32; as originais estão em
  `.zelo-metricas.json`. Resultado: canais 1–4 e câmeras 6 e 7 **direto**, 0 desvios;
  Chácara e Casa da Roça seguem pelo túnel (é o único caminho delas).
  Spec: `docs/specs/rede-local.md`.
- **Câmeras do escritório sem precisar ir lá (29/10):** Garagem e Recanto trocaram de IP pela
  terceira vez (`.68` e `.10`; o `.104` virou a Recanto, daí o 401 na Garagem). Agora as duas têm
  `ZELO_BUSCA_<n>="192.168.1.0/24"` e `ZELO_MAC_<n>`: o Zelo acha a câmera sozinho quando ela
  muda de endereço (provado em rede real — `.env` apontado para um IP morto, voltou em 33 s).
  O MAC desempata a câmera que responde em dois endereços e o atalho pela tabela ARP deixou a
  busca em 1,3 s (era 12,7 s). Painel: Ajustes > **Endereço das câmeras** (Procurar, Procurar
  todas, chave "Procurar sozinho"); terminal: `node scripts/busca-camera.mjs`. **Esta máquina
  está na mesma rede das câmeras** (`192.168.1.102/24`), por isso enxerga o MAC.
  Relatório: `docs/relatorio-2026-10-29-cameras-escritorio.md`.
- **8 câmeras no ar:** 1–4 DVR Intelbras MHDX 1004-C (escritório, pelo subnet router do Tailscale; o DVR alterna
  `10.0.0.30`/`.31` por DHCP — desde 20/10 os dois estão no `DVR_HOST`), 5 Chácara (CareCam pela TV box da chácara), 6 Garagem (duas
  lentes) e 7 Recanto (Xiongmai HEVC, escritório), 8 Casa da Roça (Xiongmai XM535, chácara). Xiongmai: usuário
  e senha vêm do ONVIF (porta 8899, sem senha) — nunca `admin`.
- **Detecção:** teto "Automático" (hoje 6 ativas: 1, 2, 3, 5, 6, 8; o canal 4 não detecta e a zona
  dele não dispara — decisão do dono); modo Auto do modelo; portão de movimento; caixa que anda
  (`ZELO_CAIXA_ANDA`) e 10 det/s com veículo andando nos canais 1 e 2. **Modelo da noite trocado
  em 19/10 para `yolo26s_512x320` sem quantizar**: o INT8 via o caminhão do canal 2 em 1,2% dos
  quadros e marcava CARRO no clarão do refletor da Casa da Roça em 40% deles. Custa +4% de GPU
  por inferência. Volta numa linha do `.env` (`ZELO_MODEL_NOITE`).
- **Rótulo de veículo grande (19/10):** ônibus passou a ter rótulo (era `bus` no COCO e só
  `truck` ganhava um) e a régua do `porte.py` é guardada por câmera e completada por reta — sem
  isso, numa câmera por onde só passa caminhão a régua nunca enchia e o rótulo sumia de todos à
  noite. Piso de confiança do rótulo em 0,35 (medido: baixar só acrescenta onde é caminhão).
- **Histerese da caixa:** `ZELO_HISTERESE_ANDA`, `_FICA` e `_FALHAS` existem e ficam **desligadas**
  (medidas em 18/10: melhoram o enquadramento, mas sobem as caixas fantasmas 33–40%).
- **Modo de recursos:** Manual · Híbrido · Automático no painel, valendo para **duas** trocas: o
  preset do x264 (`recursos.py`; `veryfast` continua o melhor medido) e o **alvo de fila do
  econômico** (`gateway/src/alvo.ts`, "Vídeo no celular": 1.500 ms tira as travadas do 4G que
  engasga, 800 ms tira o atraso). O alvo é **por painel**, decidido pelo ritmo que o caminho
  aguenta (abaixo de 7 q/s por câmera é aperto, acima de 9 é folga; desce em 15 s, volta em 45 s).
  Ponto de partida do dono: `ZELO_ALVO_H264_MS=1500` desde 19/10.
- **Vídeo:** normal JPEG até 15 q/s com escada automática; econômico H.264 (DVR repassado, HEVC recodificado);
  painel desta máquina nunca vai ao econômico; celular escolhe pelo caminho medido.
- **Avisos e zonas:** zonas sempre imediatas (por toque, cedo), push com conexão sempre pronta; som no painel
  com reserva `<audio>` e fila (spec `som-do-alerta.md`). Avisos de pessoa/veículo desligados em todas as
  câmeras (escolha do usuário). Aviso de local sem câmera (`ZELO_LOCAIS`).
- **Licença mensal ativa** (`/saude`), conferida só no gateway.
- **Produção:** tarefa do Windows "Zelo" (religa em 10 s), registro em `logs/servico.log` (não separa por dia),
  backup diário do estado em `.zelo-backup/` (o arquivo começa com ponto: `ls -a` para vê-lo).
- **Estado (zonas, agendamentos, avisos):** `.zelo-estado.json`, **fora do git** (rastreado, um
  `checkout`/`stash` o revertia). Gravação **atômica** e leitura com reserva — arquivo, cópia
  anterior, backups diários (`gateway/src/estado.ts`). A fumaça da produção compara o que o
  gateway carregou com o que está no arquivo e **reprova o build** se não bater; `/saude` mostra
  as contagens.
- **Decisões do dono em aberto:** DVR principal a 15 q/s (medido: detector −23 a −28 pontos de
  um núcleo); canal 4 detectando; app nativo para som com o app fechado; UDP 41641/IPv6 no
  roteador do escritório.

## Lições que custaram caro

- Smart App Control bloqueia binário novo: PyAV fixado em 18.0.0, scipy < 1.16, `turbo.exe` e `.exe` do uv
  bloqueados. Se o detector não abrir: eventos 3077 em CodeIntegrity/Operational.
- `create_infer_request()` com outra thread inferindo congela o Python: `model._Passagem`.
- **`catch` mudo apaga dado.** Em 19/10 as zonas do dono sumiram porque `carregaEstado()` roda
  antes de um validador declarado com `const` (zona morta temporal), estourava, e o `catch` sem
  mensagem devolvia o padrão vazio — que o primeiro ajuste gravava por cima. Validador usado na
  carga do estado é `function`, nunca `const`, e todo `catch` diz o porquê.
- Medidor também erra: validar contra um caso conhecido; medir o processo inteiro (o navegador todo); nunca
  comparar horários diferentes; medidor de vídeo confirma os quadros (`recebi`) e entra como aparelho de fora.
- No Windows, parar uma tarefa em segundo plano não mata o `bash` filho: matar pelo PID.
- Mudança no push só vale depois de um aviso de teste real aceito pela Apple (o push falso não pega tudo).
