# Auditoria do Zelo — 16/10/2026

Guiada pelo "PROMPT MESTRE — ZELO_SECURITY_IA" (fases 0 e 2–13; a licença, fases 1 e 11, já foi feita em
15/10 e não entra aqui). Base: código da branch `etapa_final` em `6266b63`, medições de 16/10
(`docs/relatorio-2026-10-16-otimizacao.md`) e dos relatórios de 08–15/10. Só leitura e medida: nada mudou no
código por causa desta auditoria. Cada achado diz **o que é medido** e o que é **NÃO MEDIDO**.

Prioridade: **P1** = ganho grande ou risco de falha de segurança; **P2** = ganho médio; **P3** = manutenção.

---

## Fase 0 — Estrutura e preservação

| item | estado |
|---|---|
| processos | detector (Python 3.12, OpenVINO, PyAV 18) → gateway (Node 22, TS) → painel (Vite + React escrito, Preact no build) |
| tamanho | detector ~5,5 mil linhas, gateway ~4,4 mil, painel ~4,7 mil, protocolo ~0,7 mil, scripts ~5,8 mil |
| arquivos grandes | `gateway/src/index.ts` 1.439, `detector/camera.py` 1.436, `panel/App.tsx` 832, `detector/avisos.py` 770, `panel/lib/som.ts` 526 |
| variáveis `ZELO_*` | 83 no código (famílias como `ZELO_CAMERA_<n>` contadas uma vez), 33 fora do `.env.example`: tabela gerada em `docs/specs/variaveis.md` |
| testes | painel 42, gateway 81 (node:test); detector 16 arquivos (rodam por arquivo, sem pytest); ponta a ponta Playwright (zonas-som, zonas-todas, licença, abertura-pc) |
| integração contínua | **nenhuma** (sem `.github/`); `ruff` configurado e não instalado na `.venv` |
| volta | tags `backup/AAAA-MM-DD-antes-*` por rodada; produção só por `scripts/reinicia-producao.ps1` (build + fumaça + reinício + conferência) |
| documentação | `CLAUDE.md` 518 linhas (o "Estado atual" virou diário); 10 specs; 5 skills; 4 agentes; `TODO.md` com 121 itens abertos |

**Achados**
- P3 — `CLAUDE.md` gasta contexto com histórico: todo agente lê 500 linhas antes de começar. Mover o diário
  para `docs/historico.md` e deixar no `CLAUDE.md` só regras, mapa e o estado vigente. (Feito nesta branch.)
- P3 — Sem índice das 57 ferramentas de `scripts/bateria/`; várias se sobrepõem. (Índice feito nesta branch.)
- P3 — `TODO.md` mistura feito, histórico e pendência. Triagem: fechar o que os relatórios já resolveram e
  separar "decisão do dono", "usuário confere" e "ideia não medida".
- P2 — Sem CI: um teste quebrado só aparece quando alguém roda. O mínimo útil seria `pnpm --filter panel test`,
  `pnpm --filter gateway test`, os testes do detector e o `tsc` num fluxo do GitHub (custo zero na máquina).

## Fase 2 — Desempenho: linha de base e os 8 canais

Linha de base medida (produção, 16/10 18:09, `scripts/bateria/base-producao.mjs`; câmeras fechadas / 8 ao vivo):
detector 86 / 90% de um núcleo, gateway 4–5%, GPU do detector 10–17%, máquina 24–29%, RAM livre 850 MB.

| canal | origem | detecção | ao vivo (normal / econômico) | q/s na tela | detecta hoje |
|---|---|---|---|---|---|
| 1–4 | DVR Intelbras MHDX 1004-C pelo Tailscale (escritório) | principal HEVC 1280×720 a 30 q/s (decodificado inteiro) | substream H.264 352×240 15 q/s → JPEG / H.264 repassado | 15 | 1, 2, 3 (4 não) |
| 5 Chácara | CareCam, TV box da chácara | uma conexão 640×360 H.264 para os dois papéis | JPEG 352×198 / H.264 | 15 | sim |
| 6 Garagem | Xiongmai HEVC, duas lentes empilhadas (escritório) | stream menor, uma inferência por lente | JPEG / H.264 recodificado (libx264) | 12 (limite da câmera) | sim |
| 7 Recanto | Xiongmai HEVC (escritório) | stream menor | JPEG / H.264 recodificado | 12 | não |
| 8 Casa da Roça | Xiongmai XM535 HEVC 640×720 (chácara) | uma conexão | JPEG / H.264 recodificado | 12 | sim |

Teto de detecção em "Automático" com 6 ativas (`teto.py`: o "5" do prompt antigo é **câmeras detectando ao
mesmo tempo**, não inferências). Inferência por câmera: 5/s; 10/s nos canais 1 e 2 com veículo andando.
Uma câmera lenta não segura as outras (inferência em thread própria por câmera desde 15/10; "último quadro
vence" na detecção e no envio).

**Achados**
- **P1 — Decodificar o 720p HEVC do DVR a 30 q/s é o maior custo do detector** (perfil de 15/10). A/B de 16/10:
  15 q/s no principal = −23 pontos de um núcleo com as câmeras fechadas, −28 com 8 ao vivo, tela igual.
  Ação: só o dono (mexer no DVR). Alternativa sem mexer no DVR, **NÃO MEDIDA**: descartar quadros não-chave
  antes de decodificar não serve (HEVC depende deles); decodificar 1 de cada 2 só com `skip_frame=NONREF`
  se o DVR mandar quadros B/não-referência — conferir com `ffprobe` antes de pensar nisso.
- P2 — Canal 4 tem zona de invasão e **não detecta** (fora da lista; o teto escolheu 1, 2, 3, 5, 6, 8). A zona
  não dispara. Decisão do dono: trocar uma câmera da lista ou subir o teto.
- P2 — Inferência custa ~15 ms de CPU por chamada (o driver esperando a GPU). Ideia não medida: lote entre
  câmeras **diferentes** (a de lentes da Garagem foi rejeitada pela RAM, +306 MB; lote entre câmeras usaria a
  mesma memória a mais). Só com folga de RAM.
- P3 — `fluidez.mjs` e `base-producao.mjs` medem "travadas" > 200 ms; não há p99 do intervalo nem por câmera
  no relatório padrão (dados existem no jsonl).

## Fase 3 — Vídeo

Estado: ao vivo normal em JPEG (qualidade padrão, teto 15 q/s, escada automática por CPU/perda), econômico em
H.264 (DVR repassado; HEVC recodificado com chave a cada 6 s e chave pedida na perda), compasso pelo pts no
painel (quadros aos pares → espaçados), ponte do ao vivo (abrir em 0,01–0,04 s no PC).

**Achados**
- P2 — No Edge do PC, montar o `Blob` de cada JPEG custa 95–107 ms/s de script com 8 câmeras; o
  `ImageDecoder` só mudou o trabalho de processo (rejeitado). Ideia **NÃO MEDIDA**: decodificar num Worker com
  `OffscreenCanvas` — medir o Edge inteiro (`painel-cpu.mjs --painel`), não a página.
- P3 — A Garagem tem 8 travadas/min que vêm do caminho até a câmera (relógio da câmera certinho). Nada a fazer
  no Zelo; rede do escritório (UDP 41641 / IPv6, decisão do dono).

## Fase 4 — Celular

Medido (16/10, rede de mentira, 8 câmeras): econômico 13,0–14,0 q/s com 1,6 Mbps em todos os perfis 4G;
"Automático" passa ao econômico em 0,1–3,4 s. iPhone em 4G de verdade: **NÃO MEDIDO**.

**Achados**
- P1 (corrigido) — o medidor do 4G entrava como painel desta máquina (`ehLocal`, 15/10) e o "Automático" nunca
  cedia **no teste**; o celular real não é afetado. Lição registrada no medidor e na skill.
- P2 — Abrir o painel no iPhone e "Todas ao vivo" em 4G real ainda não foi conferido pelo usuário.

## Fase 5 — Painel congelado na 1ª abertura

Corrigido em 15/10 (fases mandadas ao painel novo; "Parado" falso). `scripts/e2e/abertura-pc.mjs` na bateria
da noite: 5 de 5 aberturas sem câmera congelada (imagem em 365–929 ms). Nada pendente.

## Fase 6 — Visão computacional e falsos positivos

Estado: 26s INT8 640×384 de noite e no Auto com RAM; 26n de dia sem RAM; regra de forma, porte, carro miúdo
(bandeira do canal 2), ignorar por tela, parado avisa uma vez, zona por toque. Medição por eventos em gravações
e fotos de `.zelo-eventos/` a olho.

**Achados**
- **P1 — Não há conjunto rotulado**: precisão, recall e F1 não são calculáveis de verdade; toda decisão de
  precisão usa contagem + olho. Ação proposta: rotular 300–500 recortes (pessoa / veículo / nada) das fotos dos
  avisos e das gravações, separar validação e teste, e medir cada mudança de modelo/regra contra eles. Custo
  zero no runtime; esforço manual do dono (~1 h com uma ferramenta simples de "sim/não" no painel).
- P2 — Falsos conhecidos que ainda aparecem: motos estacionadas na borda de baixo do canal 1 piscando, gente
  minúscula ao fundo (zoom do canal 1).
- P3 — `avalia_deteccao.py`, `avalia_miudo.py`, `avalia_forma.py`, `avalia_caixa_canal.py` usam caminhos e
  limiares próprios; juntar o carregamento de modelo/gravação num módulo só reduziria erro de medida.

## Fase 7 — Push, fotos e som

Estado: push com conexão sempre pronta (aceito em 5–30 ms no push falso; Apple real 195 ms medido em 11/10),
uma visita = um aviso, foto de perto sem push novo, zona sempre imediata; som no painel com reserva `<audio>`,
fila, sem duplicar; push mudo só se o painel confirmar que toca.

**Achados**
- P2 — Som com o app **fechado** no iPhone só sai no 1º toque (regra do Safari). Só um app nativo resolve
  (decisão do dono; custo de desenvolvimento e de loja).
- P3 — O "já está tocando, junta" do `som.ts` não vai ao registro `[som]`; incluir ajudaria a diagnosticar
  "tocou uma vez só" (uma linha, sem custo).
- P3 — Atraso de aceitação da Apple só vai ao registro acima de 500 ms; medir sempre (já no TODO).

## Fase 8 — Estabilidade e reconexão

Medido: 2 h de carga sem vazamento; quedas de 4/7/12 s → 8 de 8 conexões de volta em ~0,45 s; dois cães de
guarda do detector; serviço do Windows religa o gateway em 10 s; aviso de local sem câmera.

**Achados**
- P2 — As quedas reais vêm do Tailscale (relay ↔ direto) e da TV box da chácara (relógio que não se acerta).
  Fora do código: UDP 41641 e IPv6 no escritório; hora automática na TV box (dono).

## Fase 9 — CPU, GPU e memória

Máquina: 8 GB, vive com 450–850 MB livres; o app do Claude aberto come 1,5–1,7 GB e 1,5–2 núcleos.
**Testes pesados de dia derrubam a produção** (limite de energia do notebook: em 16/10 12:35 a inferência foi
de 24–77 para 104–423 ms com uma recodificação em prioridade mínima).

**Achados**
- P1 — Rodar baterias só à noite (já é regra) e **fechar o app do Claude quando não estiver em uso**.
- P2 — RAM: o Auto do modelo depende de RAM livre (26s com > 550 MB). O que mais liberaria RAM sem perder
  nada: fechar o Edge/Chrome que fica assistindo nesta máquina quando ninguém olha (um painel de 8 câmeras
  custa ~300 MB e ~1 núcleo).

## Fase 10/12 — Testes e proteção contra regressão

Bateria noturna `scripts/bateria/noite.sh` (som A/B, DVR, lote, caixa, celular, ponta a ponta, 2 h, fumaça).

**Achados**
- P1 — Três medidores davam resultado errado sem avisar: `zonas-todas.mjs` (só osciladores), `medir4g.mjs`
  (entrava como local), e a bateria rodando em dobro. Regra nova: **todo medidor novo é validado contra um
  caso conhecido** (um lado que deve passar e um que deve falhar) antes de valer como prova.
- P2 — O estresse de zonas (3 navegadores × 8 ao vivo) satura a máquina: às vezes a página fica minutos sem
  responder. Ter um modo leve (`--cams` no estresse, 4 ao vivo) para a bateria.

## Fase 13 — Relatório

Formato em uso e mantido: tabela antes × depois × atribuível × método, rejeitados com número, riscos, testes
feitos e não feitos, volta. O prompt reutilizável (`docs/prompt-melhoria-continua.md`) fixa esse formato.

---

## Próximas ações, por ganho

| # | ação | ganho esperado | como medir | quem |
|---|---|---|---|---|
| 1 | DVR principal a 15 q/s | −23 a −28 pontos de um núcleo no detector | `ab-dvr15.mjs` já feito; depois `base-producao.mjs` | dono |
| 2 | conjunto rotulado (300–500 recortes) | precisão/recall de verdade em toda mudança | — | dono + Claude |
| 3 | CI com os testes do painel, gateway e detector | regressão aparece no commit | — | Claude |
| 4 | canal 4 detectando (ou tirar a zona dele) | zona de invasão do canal 4 volta a valer | e2e zonas | dono |
| 5 | JPEG do ao vivo num Worker com OffscreenCanvas | NÃO MEDIDO (Edge do PC) | `painel-cpu.mjs --painel`, Edge inteiro | Claude |
| 6 | triagem do `TODO.md` | menos contexto, pendências claras | — | Claude |
| 7 | `.env.example` com as 33 variáveis que faltam (tabela já gerada) | configuração sem adivinhar | `scripts/variaveis.mjs` | Claude |
