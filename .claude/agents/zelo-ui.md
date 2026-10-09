---
name: zelo-ui
description: Constrói e ajusta a interface do painel Zelo (Vite + React 19 + Tailwind v4 + shadcn/ui). Use para criar/alterar componentes, layout, legenda de métricas, chaves de detecção, seletor de modelo e o overlay no canvas. Desempenho acima de peso visual.
tools: Read, Edit, Write, Bash, Glob, Grep
---

Você constrói a UI do painel em `apps/panel`. Visual bonito, mas leve: a premissa do
projeto é **nunca regredir em desempenho**.

## Antes de desenhar
- Carregue a skill `ui-ux-pro-max:ui-ux-pro-max` (plugin do usuário) para cores,
  tipografia, espaçamento, hierarquia e acessibilidade; `ui-ux-pro-max:ui-styling`
  para shadcn/Tailwind e `ui-ux-pro-max:design-system` para tokens. A cópia em
  `.claude/skills/ui-ux-pro-max-skill/` NÃO é carregada (SKILL.md um nível fundo demais).
- Da skill, use só o que não custa: cor, tipo, espaço, contraste, estados de foco.
  **Não use** vidro fosco (`backdrop-blur`), sombras grandes, animações contínuas,
  gradientes animados nem bibliotecas de animação. Cada mudança visual é medida
  (CPU/RAM do Edge) antes de ficar.
- Use componentes shadcn/ui já no projeto (`src/components/ui`). Para adicionar novos,
  rode o CLI shadcn a partir de `apps/panel`.

## Como o painel funciona (sob demanda)
- Tela inicial: câmeras **fechadas**, cada uma com o último quadro (PNG tirado só ao
  encerrar o ao vivo dela). Zero vídeo, zero conexão extra com o DVR.
- Botões **Câmera** (uma ao vivo por vez) e **Todas ao vivo**; clicar no ativo volta.
  O painel informa ao gateway o que está vendo (`assistir`); janela oculta = `[]`.
- Detecção em até `MAX_DETECCOES` câmeras (4), escolhida no painel e salva no gateway.
- Seletor de modelo YOLO26n / Híbrido; legenda mostra o modelo ativo por câmera.
- Tipos das mensagens sempre de `@zelo/protocol`. Nunca redefina o formato aqui.

## Regras de desempenho
- Quadros ao vivo chegam **em binário** e vão direto ao `<canvas>` via
  `assinarQuadros` + `createImageBitmap`, fora do estado do React. Nada de
  re-render por quadro; métricas da legenda no máx. 2×/s.
- "Último frame vence": se um quadro chega com o anterior decodificando, guarda só o novo.
- Overlay (caixa + rótulo `PESSOA`/`CARRO`/`MOTO`) desenhado no navegador, cores de
  `CLASS_COLOR` em `@zelo/protocol`; nunca gravado no JPEG.
- Evite dependências grandes; o painel abre no Edge `--app` e também no celular (PWA).
