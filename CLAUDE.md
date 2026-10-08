# Zelo

Painel local de videomonitoramento com detecção de **PESSOA**, **CARRO** e **MOTO** em 4 câmeras de um DVR Intelbras. Roda inteiro nesta máquina (Windows, i5-1235U, Iris Xe, 8 GB). Sem nuvem própria, sem servidor externo.

## Arquitetura (3 processos)

```
RTSP (por canal) ─▶ detector (Python/OpenVINO) ─WebSocket─▶ gateway (Node) ─WebSocket─▶ painel (React)
```

- **apps/detector** (Python 3.12, uv): lê cada canal RTSP pelo substream, decodifica (PyAV), roda YOLO26n em OpenVINO, envia por WebSocket cada frame em JPEG **já com as caixas daquele frame**. Vídeo e overlay nunca dessincronizam.
- **apps/gateway** (Node 22, TypeScript): hub WebSocket, supervisor do processo Python, servidor dos estáticos do painel buildado. É o único processo que os atalhos iniciam.
- **apps/panel** (Vite + React 19 + Tailwind v4 + shadcn/ui): grade 2×2, loading por etapa, legenda (resolução, FPS, codec, decode, encode, inferência, det/s, device) e chaves liga/desliga de Pessoas e Veículos por câmera.
- **packages/protocol**: tipos TypeScript das mensagens WebSocket. Fonte única da verdade entre gateway e painel.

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
pnpm build              # painel estático + gateway empacotado + modelo exportado
pnpm start              # roda a versão buildada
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

- Fase 0 concluída: o túnel P2P reimplementado da comunidade **não** alcança este DVR (registra em nuvem Intelbras própria). Decisão: acesso por **RTSP/TCP** (rota C, DDNS+porta). Falta o host e a porta no `.env`.
- Próximo: preencher `DVR_RTSP_*` no `.env`, validar com `ffprobe`, seguir Fases 2→6 do BRIEFING.md.

Detalhes e passo a passo completo: `BRIEFING.md`.
