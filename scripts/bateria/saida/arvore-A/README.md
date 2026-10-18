# Zelo

Painel local de videomonitoramento com detecção de **PESSOA**, **CARRO** e **MOTO**
em 4 câmeras de um DVR Intelbras. Roda inteiro numa máquina (Windows, Intel Iris Xe),
sem nuvem própria. YOLO26n em OpenVINO; overlay desenhado no navegador.

```
RTSP (por canal) ─▶ detector (Python/OpenVINO) ─WS─▶ gateway (Node) ─WS─▶ painel (React)
```

## Requisitos
- Node 22 + pnpm · Python 3.12 + uv · ffmpeg · Microsoft Edge
- Acesso RTSP/TCP ao DVR (domínio DDNS, IP público, ou IP local via Tailscale)

## Primeiros passos
```bash
cp .env.example .env          # preencha DVR_HOST, DVR_PASSWORD, ...
pnpm install
cd apps/detector && uv sync --extra export && uv run zelo-export && cd ../..
pnpm dev                      # painel + gateway + detector em modo dev
```

## Produção (leve)
```bash
pnpm build
powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1
```
Gera na Área de Trabalho:
- **ZELO_SECURY_LEVE(TERMINAL)** — inicia o servidor local.
- **ZELO_SECURY_LEVE(PAINEL_LEVE)** — abre o painel no Edge, modo app.

## Estrutura
```
apps/panel      Vite + React 19 + Tailwind v4 + shadcn/ui
apps/gateway    Node: hub WebSocket, supervisor do detector, estáticos
apps/detector   Python (uv): RTSP -> OpenVINO -> NDJSON
packages/protocol  tipos das mensagens WebSocket
scripts         export de modelo, atalhos
```

Detalhes: [`BRIEFING.md`](BRIEFING.md) · regras para contribuição: [`CLAUDE.md`](CLAUDE.md).

> Segredos (serial, senha, host) ficam só no `.env`, fora do git.
> A central de alarme do DVR está fora do escopo.
