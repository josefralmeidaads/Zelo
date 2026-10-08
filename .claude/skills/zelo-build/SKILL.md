---
name: zelo-build
description: Buildar o Zelo e gerar os atalhos da Área de Trabalho. Use para empacotar painel+gateway, preparar a versão leve de produção e criar/atualizar ZELO_SECURY_LEVE(TERMINAL) e ZELO_SECURY_LEVE(PAINEL_LEVE).
---

# Build e atalhos do Zelo

## Build
```bash
pnpm install          # deps Node do monorepo
pnpm build            # turbo: painel estático + gateway empacotado
# detector (Python):
cd apps/detector && uv sync && uv run --extra export zelo-export   # 1x p/ o modelo
```
Saídas: `apps/panel/dist/`, `apps/gateway/dist/index.js`, `apps/detector/models/`.

## Rodar buildado
```bash
pnpm start            # turbo run start: build com cache -> gateway (serve painel + sobe detector)
```
O gateway serve o painel em `http://localhost:${ZELO_PORT}` (padrão 4800) e inicia
o detector Python automaticamente.

## Atalhos (Windows, na Área de Trabalho)
Gere com `scripts/make-shortcuts.ps1`:
- **ZELO_SECURY_LEVE(TERMINAL)** — roda `scripts/start.cmd` -> `turbo run start` (build com cache + gateway buildado). É o
  processo único que sobe tudo.
- **ZELO_SECURY_LEVE(PAINEL_LEVE)** — abre o Edge em modo app
  (`msedge --app=http://localhost:4800`), perfil próprio, sem abas nem extensões.

## Invariantes
- Produção não usa `turbo dev` nem Vite dev server; só os estáticos + gateway.
- Nada de segredo embutido no build; tudo vem do `.env` em runtime.
- O atalho do painel só abre; quem serve é o do terminal. Abrir o painel sem o
  gateway no ar mostra "painel aguardando gateway".
