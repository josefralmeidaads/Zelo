---
name: zelo-build
description: Buildar o Zelo, reiniciar a produção com segurança e manter os atalhos/tarefa do Windows. Use para empacotar painel+gateway, subir uma mudança para a produção, recriar atalhos da Área de Trabalho ou a tarefa "Zelo".
---

# Build e produção do Zelo

## Build
```bash
pnpm install                      # deps Node do monorepo
node scripts/build-se-mudou.mjs   # = pnpm build: reconstrói painel e gateway só se mudaram (0,09 s sem mudança)
cd apps/detector && uv sync       # detector; modelos já exportados em apps/detector/models/
```
`turbo` (`pnpm dev`/`pnpm start`) **não roda nesta máquina** (Smart App Control bloqueou o `turbo.exe` em 11/10).
Nunca usar o Vite dev para usar ou medir. Saídas: `apps/panel/dist/`, `apps/gateway/dist/index.js`.

## Subir uma mudança para a produção
```powershell
powershell -File scripts\reinicia-producao.ps1
```
Constrói, roda a fumaça (`scripts/fumaca.mjs`: pilha de teste, 7–8 câmeras, normal e econômico, teto; fumaça
leve com < 1.200 MB livres) e só então reinicia; no fim confere a produção. Depois: `/saude` com o detector
gastando CPU e quadros chegando — não só a porta 4800. Mexeu no detector? Suba a pilha de teste antes (um
`NameError` no leitor de comandos só apareceu ao subir).

## Serviço e atalhos
- Tarefa do Windows **"Zelo"** (`scripts/instala-servico.ps1`; desfaz com `remove-servico.ps1`): sobe ao entrar
  no Windows; `scripts/servico.cmd` religa o gateway 10 s depois de cair. Registro em `logs/servico.log` (não
  separa por dia: conferir a data).
- Atalhos (`scripts/make-shortcuts.ps1`): terminal = `scripts/start.cmd` (build-se-mudou + `node dist`);
  painel = Edge em modo app em `http://localhost:4800`, perfil próprio.

## Invariantes
- Nada de segredo no build; tudo vem do `.env` em runtime.
- O detector roda pela `.venv` (`python -m zelo_detector`), nunca pelos `.exe` do uv (App Control).
