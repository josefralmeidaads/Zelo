# Memória do Zelo — licença mensal e rodadas de 15–20/10/2026

Arquivo para **continuar este trabalho em outra máquina ou outra sessão do Claude Code**. Leia também
`CLAUDE.md` (regras e estado vigente). Branches: `etapa_final` (produção), `feat/auditoria` (auditoria,
prompt reutilizável, skills, agentes e specs; volta: tag `backup/2026-10-16-antes-auditoria`) e
**`feat/inferencia-caixa`** (tem tudo: `etapa_final` + auditoria + ritmo rápido medido; volta: tag
`backup/2026-10-17-antes-inferencia-caixa`). **Para a entrega, comece por `feat/inferencia-caixa`.**

## GUIAS PARA O CLIENTE E PARA O DONO (17/10/2026)

| para | arquivo | gerar o PDF de novo |
|---|---|---|
| **cliente: os 3 ícones da Área de Trabalho e em que ordem clicar** | `docs/guia-atalhos-zelo.md` + `.pdf` | `node scripts/md-pdf.mjs docs/guia-atalhos-zelo.md` |
| **dono: licença nova (partes A–C) e renovação mensal (parte D)** | `docs/guia-licenca-completo.md` + `.pdf` | `node scripts/md-pdf.mjs docs/guia-licenca-completo.md` |

Os dois guias trazem a tabela "links para baixar" apontando para a branch `feat/otimizacao-final`
(repositório PRIVADO: abrir logado no GitHub). Se a branch mudar, **atualizar os links nos dois**.

**Pacote com tudo:** `docs/zelo-guias-2026-10-17.zip` (921 KB, 15 arquivos, cada documento em MD e
PDF), em 3 pastas — `1-para-o-cliente`, `2-para-o-dono`, `3-relatorios` — mais um `LEIA-ME.md`.

### Links para baixar (repositório PRIVADO: abrir já logado no GitHub)

| o quê | link |
|---|---|
| **zip com tudo (baixa direto)** | https://github.com/josefralmeidaads/Zelo/raw/feat/otimizacao-final/docs/zelo-guias-2026-10-17.zip |
| zip (página do arquivo) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/zelo-guias-2026-10-17.zip |
| guia dos ícones | `.../blob/feat/otimizacao-final/docs/guia-atalhos-zelo.pdf` e `.md` |
| guia da licença | `.../blob/feat/otimizacao-final/docs/guia-licenca-completo.pdf` e `.md` |
| instalação do zero | `.../blob/feat/otimizacao-final/BRIEFING.md` |

Nesta máquina: `C:\Users\ilumi\Documents\Zelo\docs\zelo-guias-2026-10-17.zip`.
**Se a branch mudar de nome, estes links e os de dentro dos dois guias quebram** — trocar
`feat/otimizacao-final` pelo nome novo em três lugares (este memory.md e os dois guias) e refazer
o zip.
Refazer depois de mexer em qualquer guia: gerar os PDFs com `scripts/md-pdf.mjs`, montar as 3
pastas e `Compress-Archive`. Os guias apontam para o zip, então **o zip precisa ser refeito depois
de regerar os PDFs**, nessa ordem.

**Resumo dos ícones (todos com o escudo verde, `scripts/zelo.ico`):**
- `ZELO SECURY (PAINEL PC)` — o do dia a dia, abre as câmeras;
- `ZELO SECURY (PAINEL CELULAR)` — mesma tela em janela de celular, para conferir no PC;
- `ZELO SECURY (REINICIAR)` — só quando algo está errado; 5 passos em português, ~20 s.
- **Não existe ícone para LIGAR:** o Zelo sobe sozinho ao entrar no Windows. Recriar os três:
  `powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1`.

## REDE LOCAL × TAILSCALE (20/10/2026) — branch `feat/rede-local`

Relatório: `docs/relatorio-2026-10-20-rede-local.md`. Spec: `docs/specs/rede-local.md`.
Volta: tag **`backup/2026-10-20-antes-rede-local`**. Commits: `05f5309` (modo de rede),
`ad36557` (rota automática), `e99113c` + `e3241bc` (permissão da tarefa), `4dc385c` (resultado).

### O relato e as DUAS causas

> "De fora funciona; com o notebook dentro da rede local das câmeras, os canais 1 a 4 não."

1. **Endereço morto no `.env`**: o DVR alterna `.30`/`.31` por DHCP e o `.env` tinha `.30` fixo.
   Os canais 1–4 ficaram 36 min em erro enquanto o DVR respondia em `.31` (porta 554 abria em
   5 ms e entregava vídeo em 225 ms; `.30` não abria nada).
2. **A rota do Tailscale ganha da placa de rede**: interface do túnel tem métrica 5, a placa
   35/40, e um `/32` anunciado por subnet router ganha de qualquer rede local. Medido: DVR em
   28,1 ms pelo túnel contra 14,7 ms preso na placa; as câmeras 6 e 7 (`192.168.1.103/104`),
   na MESMA rede do notebook, também saíam pelo túnel. Efeito: dependiam do PC do escritório
   estar ligado — e ele é desligado à noite.

### O que entrou (software)

- `DVR_HOST` e `ZELO_HOSTS_<n>` aceitam **lista de endereços**; `detector/rede.py` sonda (o
  mesmo DESCRIBE do `busca.py`) e escolhe, preferindo o caminho que não passa pelo túnel.
- Painel: **Ajustes > Rede das câmeras** (Local · Automático · Externa). É **modo da máquina
  que lê as câmeras**, nunca do aparelho que assiste — o celular pode estar em 4G e nada muda
  para ele. Nenhum modo derruba câmera: a regra é de preferência, com reserva para qualquer
  endereço que responda.
- Estado em `.zelo-rede.json` (fora do git, como o `.zelo-estado.json`).
- Custo: nenhuma thread parada, 0,9 KB, URL do stream em 5,96 µs (era 5,97). A sonda só roda em
  falha (2 seguidas), troca de modo, botão do painel e na partida de quem tem mais de um
  endereço: 31 ms de CPU. **Câmera de um endereço só não leva sessão RTSP**, só olhada de porta.

### O que entrou (Windows, aplicado pelo dono em 20/10)

Tarefa **"Zelo rede"**, SYSTEM, privilégio alto, acordada por EVENTO (nada residente):
ao ligar a máquina; eventos 10000/10001 de `Microsoft-Windows-NetworkProfile/Operational`
(rede conecta/cai, ~16 por dia); e quando o Zelo pede (`gateway/src/rota.ts`, `schtasks /run`,
no máximo um por minuto — é a rede de segurança contra rota velha).
Decisor: `scripts/rede-rotas.mjs` (Node: abre em ~40 ms contra ~500 ms do PowerShell; perguntas
em paralelo, 6,6 s → 1,6 s, 45 ms de CPU). Ele só põe rota para endereço que **respondeu direto
agora**, **confere depois de pôr e tira se não entregar**, não deixa rota persistente e desfaz
tudo em qualquer erro.

```
powershell -File scripts\instala-rede-local.ps1 -Instalar -ComMetrica   # administrador
powershell -File scripts\instala-rede-local.ps1 -Remover                # desfaz TUDO
```

### Três armadilhas que custaram rodadas (não repetir)

1. **FFmpeg/PyAV ignoram `localaddr` no RTSP** (testado com endereço sem rota: abriu assim
   mesmo). Não dá para o programa escolher a saída; só rota resolve.
2. **Tarefa de SYSTEM é fechada**: o gateway levava "Acesso negado" no `schtasks /run`. Precisa
   de `SetSecurityDescriptor` na tarefa (`D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGX;;;<SID do dono>)`).
   `RegisterTaskDefinition` espera OBJETO, não XML — para XML é `RegisterTask`. E **pôr SYSTEM
   como DONO dá `0x8007051B`**: não mexa no dono, só na lista de permissões.
3. **Rota de host não resolve `/32`**: ganha de `/24` (o caso do DVR), mas contra o `/32` que o
   Tailscale anuncia para as câmeras 6 e 7 empata no tamanho e decide a métrica. Só baixando a
   métrica das placas (`-ComMetrica`: Ethernet 2, Wi-Fi 3; originais em `.zelo-metricas.json`).
   Rodar o instalador 2× não sobrescreve a métrica de origem (guarda só na primeira).

### Antes × agora (produção, medido)

| | manhã (antes) | tarde (depois) |
|---|---|---|
| câmeras com imagem | 4 de 8 | **8 de 8** |
| média do ao vivo | 6,5 q/s | **14 q/s** |
| canais 1–4 | erro há 36 min | 15,0 q/s, **caminho direto** |
| câmeras 6 e 7 | pelo túnel | **caminho direto** |
| 5 e 8 (chácara) | pelo túnel | pelo túnel (é o único caminho delas) |
| desvios na `/saude` | — | **0** |

### Pendente

- A·B·B·A na pilha 4801 **depois das 19h** (o dono agenda) para o número de CPU com o mesmo
  conjunto de câmeras dos dois lados. O custo do recurso já está medido acima; falta o carimbo.

## RODADA FINAL DE OTIMIZAÇÃO (17/10/2026, tarde) — branch `feat/otimizacao-final`

Relatório: `docs/relatorio-2026-10-17-otimizacao-final.md`.
Volta: tag **`backup/2026-10-17-antes-otimizacao-final`**.

- **Defeito real corrigido: a sirene saía POR CIMA da campainha.** Com a página oculta o alerta fica
  pendente; ao voltar à frente o outro som sai pelo elemento `<audio>` e, quando o WebAudio religava,
  `aoMudar` disparava o pendente pelo elemento dele — que toca por fora do WebAudio. Agora o pendente
  volta por `toca()`, que espera a vez. Teste validado dos dois lados (sem a guarda ele FALHA).
- **Partida ao logar (como o dono pediu, sem gatilho de boot)**, agora esperando o Tailscale:
  `scripts/espera-rede.mjs` (até 45 s, nunca impede a partida; 3 caminhos validados).
- **3 atalhos** com o ícone do Zelo: PAINEL PC, PAINEL CELULAR (janela de celular) e REINICIAR.
  O botão de reiniciar leva **21 s**, fala português e confere câmeras e licença.
- **Bateria completa, nada pulado** (14:37–17:29): som A·B·B·A, dvr15, lote, caixa, celular, e2e,
  2 h de carga e fumaça. **Sem vazamento de RAM** (642 → 665 MB em 2 h); quedas de 4/7/12 s com as
  8 conexões voltando em 444–538 ms.
- **Ganhos grandes que dependem do dono:** DVR a 15 q/s = **−17 pontos de um núcleo**; lote 2 na
  Garagem = CPU por par 11,9 → 6,2 ms com saídas idênticas, mas **+110 MB de RAM** (era +306).
- **ATENÇÃO:** o dono pôs o **canal 4 para detectar** às 16:02 pelo painel (o CLAUDE.md diz que não
  detecta). É 720p do DVR, o maior custo do detector — explica a CPU mais alta no fim do dia.
- **Não acreditar em comparação de CPU entre horários diferentes nesta máquina:** mudou quem detecta
  e quantos streams estão abertos. O que vale comparar é o q/s por câmera (igual) e as travadas
  (23 → 10 no normal).

## RODADA DE ENTREGA AO CLIENTE (17/10/2026, manhã) — branch `feat/entrega-cliente`

Relatório: `docs/relatorio-2026-10-17-entrega-cliente.md`. Volta: tag `backup/2026-10-17-antes-entrega`.
Saiu de `feat/inferencia-caixa` (que continua sendo a branch com os DADOS desta máquina).

- **Ritmo dos canais 1 e 2: 10/s é o TETO** (`caixa-teto.sh`, 7 ritmos × 2 canais). 12/s piora a
  faixa rápida (canal 1 18,5 → 24,1%; canal 2 6,2 → 13,8%) e 15/s perde no total. Produção sem
  mudança. A escolha de ritmo no painel ficou **proposta, não feita**: acima de 10 nada passa e
  abaixo de 10 piora a caixa.
- **Entrega:** favicon de verdade no painel, ícone do Zelo nos três atalhos e atalho novo
  INICIAR-REINICIAR. O atalho TERMINAL não sobe mais um 2º gateway (`scripts/porta-livre.mjs`).
- **Som na ordem de criação do alerta:** fila pelo `ts`. A janela de espera de 150 ms foi medida e
  **rejeitada** (atrasava a zona e quebrou 3 testes do som do iPhone de 16/10).
- **Máscara da credencial Xiongmai agora cobre `user=`**, não só `password=`.
- **PENDENTE (precisa de administrador):** `scripts\instala-servico.ps1 -AoLigar` faz o Zelo subir
  AO LIGAR a máquina (hoje só sobe quando o usuário entra). O UAC foi cancelado em 17/10, a tarefa
  está como antes. Volta: `medicoes6-10-17_tarefa-zelo-antes\Zelo.xml`.
- **Armadilha nova:** `scripts/bateria/saida/noite/celular.jsonl` ACUMULA rodadas — ler só as
  últimas 20 linhas, senão a conclusão sai errada (aconteceu nesta rodada).
- Testes: painel 43/43, gateway 81/81, detector 17/17, zonas-todas 185/185, licença OK, 5 aberturas
  sem câmera congelada, celular 13,2–13,9 q/s em 1,6–1,8 Mbps nas 8 câmeras.

### Pontos de volta (tags)

| tag | o que é |
|---|---|
| `backup/2026-10-17-antes-entrega` | o estado **antes** desta rodada (= `feat/inferencia-caixa` em 06c85e2) |
| `entrega/2026-10-17` | o estado **entregue**, no fim desta rodada |

Voltar tudo: `git checkout feat/entrega-cliente && git reset --hard backup/2026-10-17-antes-entrega`
(na pasta da produção, lembrar de rodar `powershell -File scripts
einicia-producao.ps1` depois).
Voltar só um arquivo: `git checkout backup/2026-10-17-antes-entrega -- <arquivo>`.
Nenhuma mudança desta rodada toca o caminho quente do detector nem o do gateway: o que dá para
desfazer é painel (som, favicon), scripts e registros.

### COMO ESTAVA × COMO FICOU (resumo; tabelas inteiras no relatório)

- **Retrato dos processos** (08:59 × 11:53): detector parado 102,6% → 39,9% de um núcleo; normal
  120,5% → 64,4%; econômico 134,7% → 63,8%. **NÃO é ganho desta rodada** — de manhã o app do Claude
  consumia ~230% de um núcleo e a RAM livre estava em 565–827 MB; à tarde sobrava ~1 GB. Nada que
  mudou aqui toca o caminho quente.
- **q/s por câmera: igual** (1–5 em 14,8–15,0; 6 e 8 em 12,4–12,5; 7 em 11,9), nenhuma abaixo do
  piso de 11. É o que prova que não piorou.
- **Painel buildado:** JS brotli 39.140 → 39.214 bytes (**+74 bytes**, +0,19%) — a fila do som por
  hora de criação custou isso. Teto do orçamento: 100 KB. Mais o favicon.ico (7.878 B) e o PNG de
  32 (1.576 B), servidos uma vez e guardados pelo navegador.
- **Testes:** painel 42 → 43 (o novo trava a volta da janela de espera no som).
- **Ritmo 1 e 2:** 10/s confirmado como teto; 12 e 15/s rejeitados; produção sem mudança.

### PENDENTE COM O DONO (17/10): início automático ao LIGAR a máquina

A tarefa "Zelo" tem só gatilho de **logon** — se o PC do cliente reiniciar por falta de luz e parar
na tela de bloqueio, **o Zelo não sobe**. O aviso de elevação do Windows foi cancelado em 17/10 e a
tarefa ficou **exatamente como estava** (logon, usuário ilumi, Interactive/Limited, Running).

1. PowerShell **como administrador**, na pasta do projeto:
   `powershell -ExecutionPolicy Bypass -File scripts\instala-servico.ps1 -AoLigar`
2. Reiniciar o PC **sem entrar no Windows**; conferir do celular que o painel abre.
3. Conferir com `powershell -ExecutionPolicy Bypass -File scripts\confere-apos-reinicio.ps1`
   (só lê: tarefa, Tailscale, processos, /saude, câmeras; sai com 0 se tudo certo).
4. Risco não testado: como SYSTEM o detector usa a GPU na **sessão 0**. Se não subir, voltar com
   `schtasks /create /tn Zelo /xml medicoes6-10-17_tarefa-zelo-antes\Zelo.xml /f`.

**O Zelo NÃO precisa esperar o Tailscale para subir** (analisado em 17/10, pergunta do dono):

- serviço do Tailscale é **automático e LocalSystem** → sobe no boot sem ninguém entrar;
- o detector **nunca desiste** da câmera: `camera.py` repete com espera de 0,3 s crescendo até no
  máximo 15 s, e `_espera_caminho()` fica na sonda até a câmera aceitar conexão;
- a licença só consulta a rede **30 s depois** de subir, com cache em disco (`licenca.ts`);
- `busca.py` (a única coisa que varreria rede) só roda em câmera com `ZELO_BUSCA_<n>` — **nenhuma
  câmera tem**, então não há risco de varredura no boot;
- o painel do PC é servido do localhost; o Tailscale só é necessário para o CELULAR chegar.

Mesmo assim o gatilho de boot leva **30 s de espera** (`$boot.Delay = "PT30S"`), para não disputar o
boot do Windows nem encher o registro enquanto o Tailscale fecha o caminho.

## COMECE AQUI (17/10/2026, manhã)

**Branch de trabalho: `feat/inferencia-caixa`.** Ela tem tudo: `etapa_final` + auditoria + ritmo rápido + os
DADOS desta máquina (gravações, modelos, fotos, medições, registros) + as senhas cifradas. A `etapa_final` é a
que a produção roda, mas NÃO tem os dados.

**ATENÇÃO no PC do Zelo:** nesta pasta NUNCA troque para a `etapa_final` (nem outra branch sem os dados). Os dados da
instalação (modelos, estado do painel, licença, gravações, fotos) só existem na `feat/inferencia-caixa`: trocar de
branch faz o git apagá-los da pasta com a produção rodando (em 17/10 voltaram ao retornar, por sorte). Para mexer em
outra branch use uma pasta à parte: `git worktree add ../zelo-outra etapa_final`.

### Rodar o prompt novo (outra conta do Claude, no PC do Zelo)

1. Abra o Claude Code na pasta `C:\Users\ilumi\Documents\Zelo`.
2. Cole esta mensagem:

```text
Leia o memory.md e o CLAUDE.md. Depois rode: git fetch origin e git checkout feat/inferencia-caixa.
Em seguida execute o prompt de docs/prompt-zelo-completo.md inteiro (o bloco entre as cercas ```text),
com FOCO = tudo, seguindo todas as regras dele. Lembre a regra do dono no memory.md: antes de qualquer
teste pesado, me mostre a lista com a duração estimada e me pergunte quais rodar, em que ordem e em que
horário. Comece pela Fase 0 e me mostre a tabela COMO ESTÁ antes de mudar qualquer coisa.
```

O que esperar: varredura e tabela "como está" (sem mexer em nada) → testes leves → pergunta sobre os testes
pesados (quais, ordem, horário) → otimizações medidas → "como estava × como ficou".

### Usar em OUTRO computador (sem esta máquina)

1. Instalar: Node 22 (https://nodejs.org/pt-br/download), Git para Windows (https://git-scm.com/download/win;
   traz o Git LFS e o gpg), pnpm (`npm install -g pnpm`), Python 3.12 + uv
   (https://docs.astral.sh/uv/getting-started/installation/).
2. Baixar tudo, com os arquivos grandes:
   ```bash
   git clone https://github.com/josefralmeidaads/Zelo.git
   cd Zelo
   git checkout feat/inferencia-caixa
   git lfs install
   git lfs pull
   ```
3. Senhas: `segredos/LEIA-ME.md` (gpg -d com a senha do dono; extrair o `.env` e o `.zelo-push.json` para a
   raiz). Sem o `.env` o Zelo não acha as câmeras nem o alarme.
4. Montar: `pnpm install`, `node scripts/build-se-mudou.mjs`, `cd apps/detector && uv sync`. Câmeras e rede
   (Tailscale, DVR) seguem `BRIEFING.md`; licença, `docs/guia-licenca-completo.md`.
5. A skill de terceiros, se quiser:
   `git clone https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git .claude/skills/ui-ux-pro-max-skill`.

## Dados desta máquina salvos no repositório (17/10/2026, o dono não terá mais acesso a ela)

- **Senhas cifradas:** `segredos/zelo-segredos.tar.gpg` (gpg AES-256, senha do dono): `.env` e backups,
  chaves do push, backup do DVR, certificados de teste. Como abrir: `segredos/LEIA-ME.md`. Nunca abertos no git.
- **Git LFS** (`.gitattributes`): gravações (`apps/detector/gravacoes/`), modelos (`apps/detector/models/`,
  `*.pt`), calibração INT8 (`apps/detector/calib/`), fotos e eventos (`.zelo-fotos/`, `.zelo-eventos/`).
  Depois de clonar: `git lfs install` e `git lfs pull`.
- **Git normal:** medições (`medicoes/`), registros (`logs/`), resultados das baterias
  (`scripts/bateria/saida/`), estado do painel (`.zelo-estado.json`), backup diário (`.zelo-backup/`), licença
  da instalação (`.zelo-licenca/`: cache, estado e auditoria; a licença em si é pública).
- **Fora do repositório** (recriável): `.edge-profile/` (perfil do Edge com cookies; o atalho recria),
  `node_modules`, `.venv`, `dist`, caches. A skill de terceiros `ui-ux-pro-max-skill` se baixa de novo:
  `git clone https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git .claude/skills/ui-ux-pro-max-skill`
  (versão usada: `1a2c459`).
- Varredura antes do commit: nenhum valor de senha do `.env` nem a chave do push em nenhum arquivo aberto
  (a senha do alarme tem 4 dígitos: os "achados" eram números de medidas).
- **Licenças:** o repositório `josefralmeidaads/zelo-licencas` é **PÚBLICO** (GitHub Pages grátis exige; só ids
  pseudônimos, datas, plano e contato). A **chave privada nunca esteve nesta máquina**: fica no PC do dono e no
  backup do pendrive.

## REGRA DO DONO: a bateria pesada é ele quem agenda (17/10/2026)

Antes de rodar qualquer teste PESADO (pilha cheia, recodificação, 3 navegadores sem tela, 2 h de carga,
simulação nas gravações, `noite.sh`, `caixa-teto.sh`, `ab-ritmo.sh`, estresse de zonas, celular com
`rede4g`/`medir4g`), o Claude **mostra a lista dos testes pesados com a duração estimada de cada um e pergunta
ao dono QUAIS rodar, EM QUE ORDEM e EM QUE HORÁRIO**. Só roda o que ele escolher, na ordem e no horário que ele
disser. Sem resposta, não roda o pesado: segue com o leve (leitura, código, testes unitários, medidas que só
assistem a produção). Vale também para o agente autônomo do futuro.

## PRÓXIMO PASSO: prompt completo v2 (17/10/2026) — USE ESTE

Cole no Claude Code do PC do Zelo o bloco de **`docs/prompt-zelo-completo.md`** (também em PDF), depois de
`git fetch origin` e `git checkout feat/inferencia-caixa`. Reutilizável em qualquer rodada e em outra conta.
Para baixar (repositório privado: abrir logado no GitHub; os arquivos também estão na pasta `docs/`):

- MD: https://github.com/josefralmeidaads/Zelo/blob/etapa_final/docs/prompt-zelo-completo.md
- PDF: https://github.com/josefralmeidaads/Zelo/blob/etapa_final/docs/prompt-zelo-completo.pdf

O que ele faz, além do prompt da bateria final: varredura "COMO ESTÁ" antes de mexer e "como estava × como
ficou" no fim; nunca perde desempenho (se perde, fica o de antes); ritmo dos canais 1 e 2 testado em 5, 6, 7,
8, 10, 12 e 15/s (`caixa-teto.sh`) e escolha no painel Automático · 5 · 6 · 7 · 8 · 10 com limite de inferência;
duas lentes da Garagem; câmera em foco faz as outras voltarem para foto (medir antes); rede Wi-Fi, cabo, 4G e
5G; push na hora e **sons na ordem de criação do alerta** (hoje a fila do `som.ts` segue a ordem de chegada);
painel leve e atalho da Área de Trabalho com o Edge limpo (medido); processos do Windows (com aprovação);
pesquisa de libs; pode criar agentes, skills, specs e mudar o CLAUDE.md; pendências do dono com passo a passo.

## Para o futuro: agente autônomo para as baterias (decidido deixar para depois, 17/10)

Ideia combinada com o dono, ainda NÃO feita. O agente roda sozinho só a parte que não depende do dono
(unitários, tipos, build, pilha de teste, baterias pesadas, gravações e medidas, ajustes de código,
relatório, commit e push da branch). O que precisa do dono fica numa lista para o dia seguinte: celular (um
push por vez), Windows, DVR, roteador, reinício da máquina, junção na `etapa_final`. O pesado roda de noite.

1. **Permissões** em `.claude/settings.json` (liberar só o seguro, proibir o perigoso; nada de
   `bypassPermissions` na máquina de produção):
   - liberar: `Bash(node scripts/*)`, `Bash(bash scripts/bateria/*)`, `Bash(pnpm --filter *)`,
     `Bash(git add:*)`, `Bash(git commit:*)`, `Bash(git push origin feat/*)`,
     `PowerShell(powershell -File scripts/bateria/*)`;
   - proibir: `Bash(git push origin etapa_final*)`, `Bash(git push --force*)`, `Read(.env)`, `Bash(cat .env*)`.
   Conferir com um teste curto que libera e bloqueia o que deve.
2. **Agente** `.claude/agents/zelo-bateria-autonoma.md`: o prompt v2 (`docs/prompt-zelo-completo.md`) +
   ferramentas permitidas + regra extra "o que precisar do dono vai para a lista de pendências e você continua
   o resto, sem parar para perguntar".
3. **Sem janela, de noite:**
   `claude -p "$(cat docs/prompt-zelo-completo.md)" --permission-mode acceptEdits --max-turns 300 > logs/bateria-noturna.log`
   disparado por uma tarefa do Agendador do Windows às 19h (mudança no Windows: só com o sim do dono). De manhã:
   relatório em `docs/` e `claude --continue` para seguir a conversa.
4. Acompanhar pelo app do Claude no celular (aprovar o que pedir) e aviso ao terminar.

## Prompt anterior: bateria final e entrega ao cliente (17/10/2026)

Cole no Claude Code do PC do Zelo o bloco de **`docs/prompt-bateria-final.md`** (também em PDF), depois de
`git fetch origin` e `git checkout feat/inferencia-caixa`. Para baixar:

- MD: https://github.com/josefralmeidaads/Zelo/blob/etapa_final/docs/prompt-bateria-final.md
- PDF: https://github.com/josefralmeidaads/Zelo/blob/etapa_final/docs/prompt-bateria-final.pdf
  (os mesmos arquivos estão na `feat/inferencia-caixa`)

Ele roda TODOS os testes (unitários, tipos, ponta a ponta, celular, quedas, locais, licença, push, precisão,
2 h de carga, fumaça), busca o **maior ritmo rápido dos canais 1 e 2** em que a caixa acompanha carro rápido
(`scripts/bateria/caixa-teto.sh`: 5/10/12/15 det/s, caixa por faixa de velocidade + custo com as 6 câmeras
detectando), mede a **velocidade em km/h estimada** de veículo e pessoa (`scripts/bateria/ritmo-producao.mjs`),
faz o checklist de entrega e o relatório "como estava × como ficou". O pesado pede ao dono a janela em que a
produção pode ficar lenta.

## Situação em 17/10/2026, madrugada

- **Licença ligada e ativa** no PC do Zelo desde 16/10 08:39 (instalação `i_jVKt-gti`, licença
  `l_pDQwNYXQdDIX`, **válida até 16/11/2026 23:59 de Brasília**). A chave fica no PC do dono (a pasta
  `%APPDATA%\zelo-licenca` do PC do Zelo está vazia, como deve).
- **Rodada de otimização de 16/10 no PC do Zelo: concluída e em produção** (relatório
  `docs/relatorio-2026-10-16-otimizacao.md`, com o "como estava × como ficou"): som do alerta no
  iPhone/Android (reserva `<audio>`, sem botão, fila), caixa que anda + 10 det/s com veículo andando nos
  canais 1 e 2 (caixa que perde o veículo 45/35% → 7,8/7,1%; ritmo rápido sem falso novo nas gravações),
  Windows enxuto (OneDrive era o Explorer a 16–22%), bateria da noite (DVR 15 q/s medido: −23 a −28
  pontos de um núcleo, decisão do dono), medidores corrigidos (`zonas-todas.mjs`, `medir4g.mjs`).
- **Auditoria** em `docs/auditoria-2026-10-16.md` (achados P1–P3 e próximas ações).

## Guias e prompts prontos

| para | arquivo |
|---|---|
| **licença: 1ª licença, cliente novo e renovação**, no PC do dono e no do cliente, com links e prompts para colar | `docs/guia-licenca-completo.md` e **`.pdf`** |
| **prompt completo v2: varredura, testes, otimização e entrega** (17/10, o principal) | **`docs/prompt-zelo-completo.md`** e `.pdf` |
| **bateria final e entrega ao cliente** (17/10) | **`docs/prompt-bateria-final.md`** e `.pdf` |
| **rodada de auditoria, testes, otimização, leveza, atraso e inferência** (reutilizável) | `docs/prompt-melhoria-continua.md` (na `feat/auditoria`) + skill `zelo-auditoria` + agente `zelo-auditor` |
| gerar PDF de qualquer .md | `node scripts/md-pdf.mjs <arquivo.md> [saida.pdf]` |
| ferramentas de medida | `scripts/bateria/README.md` (na `feat/auditoria`) |

**Renovar todo mês** (no PC do dono, cmd): `doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*` →
`zl vencimentos` → `zl pagamento --instalacao i_jVKt-gti --ref "pix ..."` →
`zl renovar --instalacao i_jVKt-gti` (pede a senha: o dono digita) → `zl publicar --git`. O Zelo
reconhece sozinho (até 24 h; ~1 min se já estiver perto do vencimento) ou na hora com "Já paguei:
verificar agora" (Ajustes → Licença). Detalhes: Parte D do guia.

## Rodada de 17/10 madrugada: ritmo rápido × caixa (branch `feat/inferencia-caixa`)

Relatório `docs/relatorio-2026-10-17-inferencia-caixa.md`. Os 10/s com veículo andando nos canais 1 e 2
custam **+6,6 pontos de um núcleo** (pilha, A·B·B·A): não crítico. Todo corte medido nas gravações (8/s, 7/s,
acelerar a partir de 0,2, proporcional à velocidade, zoom no ritmo normal, velocidade suavizada) faz a caixa
perder mais o veículo (~1,5 ponto a cada −15% de inferências). **Produção não mudou.** Ajustes novos desligados
no `.env.example`: `ZELO_RAPIDO_V`, `_SEGURA_S`, `_V_CHEIO`, `_INF_MAX_MS`, `ZELO_ZOOM_HZ`, `ZELO_VEL_SUAVE`.
Medidores: `avalia_caixa_canal.py --verdade cache.pkl` (validado; perdeu por faixa lento/médio/rápido),
`ab-ritmo.sh` (CPU, GPU, RAM livre; `DET=` outras câmeras), `ritmo-producao.mjs` (só assiste; km/h estimado),
`caixa-teto.sh`; pilha com `PILHA_ARQUIVO_<n>`. Poucos carros rápidos nas gravações (65 casos no canal 2).

## Como retomar (cole no Claude Code do PC do Zelo)

> Leia `memory.md` e `CLAUDE.md`. `git pull origin etapa_final`. Para uma rodada de melhoria, cole o
> bloco de `docs/prompt-melhoria-continua.md` (branch `feat/auditoria`) com o FOCO. Regra nº 1 (medir
> antes e depois, A/B intercalado), pesado só depois das 19h, um push por vez no celular do usuário,
> aprovação antes de mexer no Windows, não mudar a regra da licença, reiniciar só com
> `scripts\reinicia-producao.ps1`.

**Falta o usuário:** caixa no celular com carro passando; Ajustes → Licença no PC e no celular; iPhone
em 4G. **Decisões do dono:** DVR a 15 q/s, canal 4 detectando, app nativo (som com app fechado), UDP
41641/IPv6 no roteador, CI no GitHub (cartão de tarefa proposto).

Numa sessão **na nuvem** só dá para mexer no código e testar com o detector falso (sem câmeras).

Na máquina nova, antes de tudo: `git pull origin etapa_final`, `pnpm install`, `pnpm build`; para o
detector, `cd apps/detector && uv sync`.

## Rodada de 16/10 (otimização; sessão na nuvem, sem câmeras)

Pedido do usuário: otimizar tudo (PC e celular), zonas por toque, som no celular, "parado" na 1ª
abertura do PC, mostrar antes × depois, validade da licença e como renovar.

**Feito e enviado (com testes):**
1. **Zona por toque** (`b5f6bca`): qualquer parte da caixa da **pessoa ou do cachorro** encostando no
   polígono alerta (era só o ponto dos pés). `avisos.toca()` (retângulo × polígono); raspão (< 0,015)
   confirma na 2ª inferência; perto da borda continua acelerando a detecção. Cachorro: só nas câmeras
   com a detecção de cachorros ligada; push "Cachorro na área de invasão", faixa do painel com
   "Cachorro". `ZELO_ZONA_TOQUE=0` volta aos pés. Medido na câmera simulada (`test_rapido`): alerta
   em 0,933 s × 1,067 s pelos pés (−134 ms), 13 × 15 inferências. Testes: detector 15/15 arquivos
   (novos: geometria, corpo × pés, raspão, cachorro, tempo), gateway 81/81.
   **Falta medir na produção:** alertas a mais/falsos nas gravações (`avalia`/`zelo_detector.avaliar`,
   código anterior `31c5998` × atual) e conferir a olho; zonas desenhadas em paredes/portas podem
   alertar mais (era o pedido). Texto do editor de zona já diz "qualquer parte".
2. **Som do alerta no celular** (`25ed512`): o service worker mandava o push de zona MUDO sempre que
   achava o painel "visível" — e a página do celular só toca se o áudio foi liberado por um toque (e o
   iPhone pode dar "visível" com o app em segundo plano) → **nenhum som**. Agora o SW pergunta à
   página ("somPronto?", prazo 250 ms) e só cala o sistema se ela confirmar que toca; senão o push sai
   com o som e a vibração do aparelho. `som.somPronto()`, `public/sw.js` (`algumaToca`), teste
   `apps/panel/test/sw.test.ts`. **Falta conferir no iPhone/Android de verdade** (alerta de teste com o
   painel aberto sem tocar na tela, com a tela bloqueada e com o app em segundo plano). Se ainda não
   tocar com o app fechado: é o ajuste de notificações do aparelho (Ajustes → Notificações → Zelo → Sons;
   Foco/Não perturbe) — a web não escolhe o som do push.
3. **"Parado" na 1ª abertura do PC** (`e9664c7`): **não reproduzido** em 9 aberturas simuladas no
   Chromium (`scripts/e2e/abertura-pc.mjs`: 8 câmeras, imagem em 0,16–0,45 s, "Abrindo…" some em
   ≤ 0,78 s, nenhuma congelada; com e sem compasso). Para achar a causa na máquina real: **diagnóstico
   no painel** (`apps/panel/src/lib/diag.ts`): câmera aberta ao vivo > 2 s sem pintar → linha
   `[diag] Edge (nesta máquina): câmera N não pintou nada / parou de pintar há X s; último quadro
   chegou há Y s (ou nenhum quadro chegou); fase ao vivo …, detecção …` no `logs/servico.log`.
   **Próximo:** reproduzir no PC, ler essas linhas e corrigir a causa (chegou e não pintou = painel;
   nada chegou = detector/rede).
4. **Medidores novos:** `scripts/e2e/abertura-pc.mjs` (1ª abertura câmera a câmera; `FALSO_MUDO=8`
   testa o diagnóstico), `scripts/e2e/painel-cpu.mjs` (CPU/memória do painel com 8 ao vivo, `--celular`,
   `--perfil` mostra as funções mais caras), `detector-falso.mjs` com `FALSO_REAL=1` (JPEG de verdade,
   ponte, pts, quadros aos pares).

**Medido no painel (Chromium na nuvem, 8 câmeras × 15 q/s, detector falso):** PC 165–190 ms de CPU
da página por segundo (script 92–114), celular 154–206; 118–120 quadros/s na tela; heap 2–5 MB.
Perfil: **`Blob` 40 ms/s** (montar o Blob de cada JPEG) e `createImageBitmap` 27 ms/s são os maiores
custos de script.

**Próximos passos (em ordem):**
- [ ] Painel: decodificar o JPEG com `ImageDecoder` (WebCodecs) quando existir, sem `new Blob` por
  quadro (40 ms/s no perfil); `Blob` só como reserva (Safari). A/B com `painel-cpu.mjs` (PC e
  `--celular`), mesma quantidade de quadros na tela.
- [ ] Caixas atrasadas no ao vivo ("overlay se perdendo"): as caixas são as da última inferência (5/s,
  e desde 15/10 numa thread à parte) pintadas em quadros mais novos; medir o atraso caixa × quadro na
  produção antes de mudar (ideia: mandar o instante da inferência e só deslocar a caixa pela velocidade
  da trilha, com limite).
- [ ] No PC: Fase 0 (licença ligada × desligada com as câmeras), linha de base real e as fases de
  `docs/prompt-otimizacao.md`; relatório antes × depois em `docs/relatorio-AAAA-MM-DD-otimizacao.md`.
- [ ] Conferir no celular: som (item 2) e zona por toque com pessoa e cachorro (item 1).

## O que esta sessão fez

1. **Linha de base** do gateway sozinho (detector falso, sem câmeras): `docs/baseline-2026-10-15-licenca.md`.
2. **Licença mensal** implementada e testada (detalhes abaixo). Relatório com antes × depois:
   `docs/relatorio-2026-10-15-licenca.md`.
3. **Roteiro de otimização** para rodar no PC do Zelo: `docs/roteiro-desempenho-local.md`.
4. As fases de desempenho com câmeras reais (2–9) **não** foram feitas: a sessão rodou num contêiner na
   nuvem, sem DVR, câmeras, GPU, Tailscale ou celular. Decisão do usuário: fazer no Claude Code do PC.

Ponto de rollback: commit `0cc8bb1` (o último antes da licença). A tag `backup/2026-10-15-antes-licenca`
no GitHub é de outra sessão (aponta para `300c48e`); este ambiente não deixou enviar tag nova.

## Como a licença funciona (resumo)

- **Quem roda o quê:** a licença é conferida só no **gateway** (`apps/gateway/src/licenca.ts`), nunca no
  detector nem por quadro. O dono emite as licenças no **próprio PC** com `tools/licenca-admin`
  (no Windows: `tools\licenca-admin\zelo-licenca.cmd`, apelido `zl` na documentação).
- **Cripto:** Ed25519 (`node:crypto`). Chave privada só no PC do dono, em `%APPDATA%\zelo-licenca\`
  (senha + cofre do Windows/DPAPI), nunca no Git. Chave pública em `apps/gateway/src/licenca-chave.ts`
  (hoje **vazia** = licença desligada).
- **Distribuição:** pasta estática no GitHub Pages, um arquivo por instalação com nome imprevisível
  (`l/<id>.json`). O `.env` do cliente tem `ZELO_LICENCA_URL` e `ZELO_LICENCA_INSTALACAO`.
- **Consulta:** 30 s depois de subir, a cada 24 h, e a cada 60 s quando há renovação pendente; botão
  "Já paguei: verificar agora" no painel (Ajustes → Licença). Sem internet vale a última licença válida.
- **Estados:** ativa → próxima do vencimento (7 dias antes, faixa discreta) → tolerância (dias 1–7 depois
  do vencimento, tudo funciona, 1 aviso/dia no celular) → suspensa por etapas → renovada (volta tudo sem
  reiniciar).
- **Etapas escolhidas pelo dono** (assinadas na licença, mudam por cliente com `zl instalacao etapas`):
  - dia 8: ao vivo no celular (`video_remoto`);
  - dia 16: + avisos de pessoa/veículo (`avisos_objeto`) e fotos/histórico no celular (`fotos_remotas`);
  - dia 31: + mudanças de ajustes (`ajustes`).
- **Nunca suspenso (garantido no código):** vídeo no computador do local, detecção, zonas de
  invasão/campainha (com push e foto), alarme, aviso de local sem câmera, painel de regularização, dados.
  Câmera com alerta de zona volta ao celular por 10 min; foto de zona sempre abre; com ajustes bloqueados,
  ligar zona e armar/desarmar continuam.
- **Contrato:** avisos e fotos no celular estão na apresentação ao cliente → suspender exige cláusula.

## Para ligar a licença (passo a passo completo em `tools/licenca-admin/README.md`)

1. `zl chaves criar` → backup com `zl chaves exportar --para E:\backup\zelo-chave.pem` (guardar a senha à parte).
2. Criar repositório vazio `zelo-licencas` no GitHub, clonar em `C:\zelo-licencas`, ativar Pages.
3. `zl config --contato "WhatsApp ..." --base https://USUARIO.github.io/zelo-licencas --publicar-dir C:\zelo-licencas`
4. `zl chaves gravar-no-gateway` → commit → `powershell -File scripts\reinicia-producao.ps1`.
5. `zl cliente novo --nome "..."` → `zl instalacao nova --cliente c_...` → colar as 2 linhas no `.env` do cliente.
6. `zl emitir --instalacao i_... --ate AAAA-MM-DD` → `zl publicar --git`.
7. Todo mês: `zl vencimentos`, `zl pagamento --instalacao i_...`, `zl renovar --instalacao i_...`, `zl publicar --git`.

Conferir depois de reiniciar: `/saude` tem o campo `licenca`; no painel, Ajustes → Licença.

## Números medidos (gateway, na nuvem; detalhes no relatório)

- CPU do gateway: desligada 2,37% × ativa 2,47% (dentro do ruído) × pendente consultando a cada 15 s 2,60%.
- Uma consulta: 1,1–2,6 ms de CPU. Renovação reconhecida sozinha em 52–67 s; "verificar agora" em ~20 ms.
- Bug achado e corrigido: gravação síncrona do estado causava picos de 86/233 ms → assíncrona, máx. 12 ms.
- Painel: +448 B no carregamento inicial (+1,6%).
- Testes: gateway 80/80 (29 da licença), painel 26/26, detector 15/15, ponta a ponta 22/22, navegador 7/7.

## Como testar sem a produção

```bash
pnpm --filter @zelo/gateway build && pnpm --filter panel build
pnpm --filter @zelo/gateway test                     # unitários (inclui test/licenca.test.ts)
node scripts/bateria/licenca-ponta.mjs               # ponta a ponta (porta 4811, pastas temporárias)
node scripts/e2e/licenca-painel.mjs                  # painel no Chromium/Edge (porta 4812)
node scripts/bateria/ab-licenca.mjs --rodadas 8      # A/B ligada × desligada (porta 4810)
node scripts/bateria/gateway-carga.mjs               # gateway sozinho com o detector falso
```
No Windows, o `e2e/licenca-painel.mjs` precisa de `CHROMIUM=<caminho do msedge.exe ou chrome.exe>`.

## Pendências

- [x] 16/10, no PC do dono (DESKTOP-I14MVFG): chave criada (senha + DPAPI), repositório público
  `josefralmeidaads/zelo-licencas` com Pages em `C:\zelo-licencas`, chave pública gravada no gateway
  (`754bc9c`), cliente `c_uo3EySQ6` e instalação `i_jVKt-gti` (etapas padrão), 1ª licença até
  16/11/2026 publicada com `publicar --git` e conferida pelo endereço real (Pages: ~40 s).
- [ ] Dono: backup da chave num **pendrive** (`zl chaves exportar --para F:\...`; o `E:` daqui é disco interno).
- [x] 16/10, 08:39, no PC do Zelo (iluminar): `git pull` (`0cc8bb1` → `61f3c09`, chave pública presente),
  2 linhas da instalação no fim do `.env` (cópia anterior em `.env.backup-2026-10-16`),
  `reinicia-producao.ps1` com fumaça OK. Registro: `licença l_pDQwNYXQdDIX aceita: mensal, até
  2026-11-17T02:59:59Z` (16/11/2026 23:59 de Brasília), `sem_licenca -> ativa` 31 s depois de subir.
  `/saude`: `licenca.estado = ativa`, nada suspenso; 16/16 conexões `streaming`, 0 com problema; locais
  Escritório e Chácara online; gateway 65 MB. Conferência do script: 8 câmeras com quadros (normal
  12,0–15,0 q/s, econômico 12,0–15,1), detector 7,91 s de CPU em 8 s logo após subir (330 MB), teto
  `auto` com 6 detectando; vigia do alarme lendo a central. Zonas como antes (5 desenhadas, todas
  desligadas no estado salvo de 15/10). Ajustes → Licença no painel do PC e do celular: não conferido.
- [ ] Dono: cláusula no contrato (etapas, tolerância, contato).
- [x] Testados no Windows (16/10): DPAPI, `publicar --git` no GitHub de verdade, `licenca-ponta.mjs` 22/22.
- [ ] Não testado: painel da licença no iPhone.
- [ ] Fases 2–9 de otimização e a Fase 11 com as câmeras reais: `docs/roteiro-desempenho-local.md`.
- [ ] Não explicado: +0,2 ponto de CPU no estado pendente além do custo das consultas (hipótese: o
  cliente HTTP do Node mantendo conexão e timers). Só ocorre nos dias de renovação pendente.

## Arquivos da licença

| Arquivo | Para quê |
|---|---|
| `apps/gateway/src/licenca.ts` | formato, verificação, estados, etapas, cache, consulta |
| `apps/gateway/src/licenca-chave.ts` | chave pública (vazia = desligada) |
| `apps/gateway/src/index.ts` | onde a licença bloqueia vídeo de fora, fotos e ajustes |
| `apps/gateway/src/avisos.ts` | onde bloqueia os avisos de pessoa/veículo |
| `packages/protocol/src/index.ts` | `LicencaMsg`, `LicencaVerificarMsg`, `RecursoLicenca` |
| `apps/panel/src/components/LicencaPainel.tsx` | faixa e seção Licença (carregados sob demanda) |
| `tools/licenca-admin/` | ferramenta do dono + README |
| `docs/licenciamento.md` | política completa |
| `apps/gateway/test/licenca.test.ts`, `scripts/bateria/licenca-ponta.mjs`, `scripts/e2e/licenca-painel.mjs` | testes |

---

# Garagem "Sem sinal" (23/10/2026) — diagnóstico e solução definitiva no local

## O que foi descoberto (sem ir lá)

- **O IP `192.168.1.104` não é mais da Garagem.** Responde a ping (TTL 64), mas está com 554, 8899 e
  34567 fechadas. A Recanto (`.103`) tem as três abertas. Ou a Garagem travou nesse IP (ping vivo,
  programa de vídeo caído) ou outro aparelho pegou o `.104`.
- **Os IPs das Xiongmai já trocaram duas vezes** (DHCP sem reserva): Garagem `.109` → `.104`, Recanto
  `.104` → `.103`. A reserva no roteador estava pendente no TODO.
- **MACs** (`docs/passo-a-passo-escritorio.md`): Garagem `7C:AA:DE:0B:17:A5`, Recanto `48:9A:5B:CB:CC:1A`.
- **De fora não dá para achar o IP novo:** o `DESKTOP-MGICTV7` anuncia no Tailscale só
  `10.0.0.0/24, 192.168.1.103/32, 192.168.1.104/32` (o `BTV-B13`, `10.0.0.137/32, 10.0.0.155/32`). O
  resto da `192.168.1.x` é invisível pelo túnel, e o ARP não atravessa o Tailscale.
- **Compartilhar máquina no Tailscale não leva as sub-redes.** Por isso o dono (josefr) foi convidado como
  **Member** da tailnet do Mateus (23/10). No PC do dono: `tailscale login` → escolher a tailnet do Mateus;
  `tailscale set --accept-routes`. Voltar à própria: `tailscale switch --list` / `tailscale switch <conta>`.
  O Funnel da porta 10000 do PC do dono fica fora do ar enquanto estiver na tailnet do Mateus.
- Área de trabalho remota no `desktop-mgictv7` está desligada (ou Windows Home): `mstsc` não conecta.
- Porta 80 testada na `10.0.0.x` (sem o DVR `.30/.31` nem o `.9`): só `10.0.0.1` (título "Intelbras"),
  `10.0.0.137` (Chácara) e `10.0.0.155` (Casa da Roça, "Web Viewer"). Nenhum Tenda respondeu.
- O `.env` fica fora do git: **push não troca o IP da câmera**. Não existe atualização automática no
  iluminar (só `git pull` + `reinicia-producao.ps1` lá). O canal da licença só puxa a licença assinada:
  não mexe no `.env` nem reinicia.

## Solução definitiva (fazer no local, nesta ordem)

1. **Achar a Garagem** (PowerShell no iluminar ou no desktop-mgictv7):
   ```powershell
   1..254 | % { $null = (New-Object Net.NetworkInformation.Ping).SendPingAsync("192.168.1.$_", 300) }; Start-Sleep 3
   arp -a | findstr /i "7c-aa-de-0b-17-a5 48-9a-5b-cb-cc-1a"
   ```
   Não apareceu `7c-aa-de…`: conferir energia, religar a câmera; se ainda não aparecer, refazer o Wi-Fi
   dela pelo app (iCSee/XMEye). Conferir com `ipconfig` se o iluminar está na `192.168.1.x`.
2. **Reserva de DHCP pelo MAC** no roteador do Wi-Fi das câmeras (o "Gateway Padrão" do `ipconfig`):
   Garagem `7C:AA:DE:0B:17:A5` → IP achado no passo 1; Recanto `48:9A:5B:CB:CC:1A` → `192.168.1.103`.
   Também pendente: reservar o DVR (`.31`) no roteador `10.0.0.9`.
3. **Zelo** (iluminar): trocar o host do `ZELO_RTSP_6` no `.env`. Se a senha da Garagem for diferente da
   senha da Recanto (comparar `user=…_password=…` do `ZELO_RTSP_6` e do `_7`), acrescentar a rede de segurança:
   ```
   ZELO_BUSCA_6="192.168.1.0/24"
   ZELO_BUSCA_7="192.168.1.0/24"
   ```
   (Senhas iguais: não colocar; a busca acha as duas e responde "varias".) Reiniciar:
   `powershell -File scripts\reinicia-producao.ps1`.
4. **Rota no Tailscale** (desktop-mgictv7, PowerShell como administrador; manter o `10.0.0.0/24`):
   ```powershell
   tailscale set --advertise-routes=10.0.0.0/24,192.168.1.103/32,192.168.1.<garagem>/32
   ```
   Aprovar só a rota nova no console. As `10.0.0.30/32` e `.31/32` do iluminar continuam **sem aprovar**.
5. **Acesso remoto ao iluminar para não precisar voltar** (PowerShell como administrador):
   ```powershell
   Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
   Set-Service sshd -StartupType Automatic; Start-Service sshd
   Set-NetFirewallRule -Name OpenSSH-Server-In-TCP -RemoteAddress 100.64.0.0/10
   ```
   Ligar **Run unattended** no Tailscale do iluminar. Testar do PC do dono antes de sair:
   `ssh <conta-admin-do-dono>@100.64.135.122` (não a conta do cliente, que fica sem administrador).
   Vale repetir o SSH no desktop-mgictv7 (ARP e rotas de casa).
6. **Conferir antes de sair:** painel → Ajustes → "Testar os endereços agora" (Garagem com o IP novo e ms)
   e a imagem na grade; do PC do dono, `ping <ip da garagem>` e o SSH.

Se sobrar tempo: IPv6 ou UDP 41641 no roteador do escritório (quedas de 5–8 s das câmeras).

Sem ir lá, o atalho é a **Assistência Rápida** do Windows com o Mateus no iluminar (passos 1, 3 e 5) e o
app da câmera no celular dele (iCSee/XMEye → Garagem → Configurações → Sobre: mostra IP e MAC).

---

# PC do Jose (DESKTOP-I14MVFG) rodando o Zelo pelo Tailscale (03/11/2026, branch `computador_jose`)

Máquina de desenvolvimento do dono: i5-13400F, 32 GB, **NVIDIA RTX 5070** (sem Intel Iris Xe), rede de
casa `192.168.2.x`. Partiu de `feat/partida-sem-janela`. Rollback: tag `backup/2026-11-03-antes-computador-jose`.

- **Montagem:** `python -m pip install --user uv` (o `uv` não estava no PATH) → `cd apps/detector &&
  python -m uv sync`; `pnpm install --frozen-lockfile`; `node scripts/build-se-mudou.mjs`; gateway com
  `cd apps/gateway && node dist/index.js`; painel em dev com `pnpm --filter panel dev` (5173 → `/ws` 4800).
  O `pnpm install` derruba o Vite que estiver rodando.
- **Modelo da noite `yolo26s_512x320`** nunca tinha entrado no git (foi exportado só na produção): refeito
  aqui com `python -m uv run --extra export python -m zelo_detector.export --modelo yolo26s --imgsz 512x320`
  e posto no LFS. **Depois do export, `uv sync` apaga o `cv2`** (o ultralytics traz `opencv-python`, que
  divide a pasta com o headless): `python -m uv sync --reinstall-package opencv-python-headless`.
- **OpenVINO na NVIDIA:** o plugin GPU enxerga a RTX 5070 e funciona; `ZELO_DEVICE=AUTO` vai à GPU.
  26n 640×384: GPU 5,9 ms × CPU 9,4 ms; 26s INT8: CPU 10,9 × GPU 16,2 ms.
- **Garagem e Recanto de fora do escritório:** só chegam pelos `/32` que o `DESKTOP-MGICTV7` anuncia. Em
  03/11: **Garagem = `192.168.1.187`**, Recanto = `192.168.1.104` (e `.10` dentro do escritório). Rotas
  aprovadas pelo dono no console do Tailscale do Mateus: `.10/32` e `.187/32`. No `.env`:
  `ZELO_HOSTS_6="192.168.1.187"` e `ZELO_HOSTS_7="192.168.1.104"` (a sonda do `rede.py` testa cada
  endereço com a credencial da própria câmera e fica com o que responder). Achar câmera de fora: olhar
  em **Edit route settings** do desktop-mgictv7 as rotas anunciadas e não aprovadas, aprovar o `/32` e
  sondar com `rede.sonda(cfg.urls[n][0], "<ip>")`. Reserva de DHCP pelo MAC continua pendente.
- **Alarme "não respondeu" em 03/11 de manhã:** `amt.intelbras.com.br:9015` perdendo conexões (4 de 6
  sem resposta; as que entram levam 1 s/3 s = reenvio do SYN), com a internet daqui normal. MAC e senha
  do `.env` conferidos iguais aos do app AMT. A vigia voltou a ler sozinha às 10:33.
- **Painel no celular (03/11):** `tailscale serve --bg 4800` ligado pelo dono neste PC →
  **https://desktop-i14mvfg.tail0e007e.ts.net** (só tailnet, não é Funnel; HTTPS é o que o PWA, o push e
  o WebCodecs exigem). O celular precisa do Tailscale com a conta josefr.almeidaads **na tailnet do
  Mateus**. Desligar: `tailscale serve --https=443 off`. Só abre com o gateway rodando aqui.
