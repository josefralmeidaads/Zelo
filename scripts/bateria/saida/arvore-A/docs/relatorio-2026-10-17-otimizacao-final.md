# Rodada final de otimização e entrega — 17/10/2026

Branch `feat/otimizacao-final` (volta: tag **`backup/2026-10-17-antes-otimizacao-final`**), a partir
de `feat/entrega-cliente`. Pedido do dono: otimizar desempenho, estabilidade, atraso, latência,
inferência, fluidez em toda rede, RAM/CPU/GPU, painel do PC e do celular, caixas do overlay e atraso
do push; voltar a partida ao **logar no Windows** (com o Tailscale conectado); três atalhos com
ícone; botão de reiniciar sem mensagem crua; **bateria completa sem pular teste**; e nada pode
piorar.

## 1. COMO ESTAVA (início desta rodada, 11:53)

`medicoes/2026-10-17_1153_base-depois/`, `base-producao.mjs --rodadas 2 --seg 60`.

| fase | detector CPU | detector RAM | gateway CPU/RAM | GPU | RAM livre | q/s médio | travadas |
|---|---|---|---|---|---|---|---|
| parado | 39,9% de 1 núcleo | 649 MB | 0,1% / 52 MB | 11,3% | 990 MB | — | — |
| 8 ao vivo normal | 64,4% | 656 MB | 3,4% / 60 MB | 11,8% | 1.089 MB | 13,9 | 23 |
| 8 ao vivo econômico | 63,8% | 679 MB | 3,2% / 63 MB | 13,1% | 1.086 MB | 14,0 | 10,5 |

q/s por câmera: 1:15,0 · 2:14,9 · 3:14,8 · 4:14,8 · 5:14,9 · 6:12,4 · 7:11,9 · 8:12,5.

Painel buildado: 39.214 bytes de JS (brotli), teto do orçamento 100 KB.
Testes: painel 43/43, gateway 81/81, detector 17/17.

## 2. O que já estava otimizado (conferido, não refeito)

Para não refazer o que rodadas anteriores já mediram e fecharam:

| frente pedida | situação |
|---|---|
| teto de detecção pela RAM | **já existe** (`teto.py`): acima de 4 câmeras, pausa com RAM livre < 250 MB ou CPU > 85% ou inferência > 120 ms; volta com RAM > 500 MB, CPU < 70%, inferência < 80 ms |
| modelo pela RAM | **já existe** (`auto.py`): sobe ao 26s com > 850 MB livres, desce ao 26n com RAM crítica |
| resolução menor com muitas câmeras | **já existe** (`fps.py`): 6+ câmeras ao vivo já usam a resolução menor; tela cheia volta à inteira |
| canvas do painel | **já medido** (11/10): canvas em software (`willReadFrequently`) levou o Edge de 620–790 MB para 255–261 MB |
| caixa do overlay / ritmo | **medido hoje**: 10/s é o teto nos canais 1 e 2; 12 e 15/s pioram a faixa rápida |
| push | **já otimizado** (15/10): conexão sempre pronta; medido hoje no estresse: mediana 332 ms |
| vídeo em rede móvel | **medido hoje**: o Automático troca sozinho para o econômico; 13,2–13,9 q/s a 1,6–1,8 Mbps nas 8 câmeras |
| `ImageDecoder` no lugar do Blob | **rejeitado em 16/10**: a página gasta menos, mas o Edge inteiro gasta igual e a RAM dele vai de 297 para 639–1.269 MB |

## 3. O que mudou nesta rodada

### 3.1 Sirene e campainha nunca saem juntas (defeito real, corrigido)

Pedido do dono. Havia uma brecha de verdade: com a página **oculta**, o alerta fica pendente (o
elemento `<audio>` não vale oculto); ao voltar à frente o outro som sai pelo elemento e, quando o
WebAudio religava, `aoMudar` disparava o pendente **por cima** — pelo elemento `<audio>` dele, que
toca por fora do WebAudio e por isso escapava do controle de "um espera o outro".

Correção: ao religar, o som pendente volta pela porta de sempre (`toca`), que espera a vez.

Validado dos dois lados, como manda o método: **sem a guarda o teste novo falha** com
`a sirene entrou por cima da campainha (elemento)`; **com ela, 44 de 44**. Custo: zero — só muda o
caminho de um som que ia sair errado. Testes do painel 43 → 44.

### 3.2 Partida ao logar, esperando o Tailscale

A tarefa do Windows continua **como era**: gatilho de logon, usuário `ilumi`, sem SYSTEM e sem
gatilho de boot (o dono pediu para voltar ao de antes). O que mudou é o `servico.cmd`: antes de
subir, espera o Tailscale conectar (`scripts/espera-rede.mjs`, até 45 s).

Não é obrigatório — o detector tenta a câmera para sempre — mas sem isso cada câmera chega ao teto
de 15 s de espera e a primeira imagem demora até ~1 min. **Nunca impede a partida:** estourou o
prazo, não achou o Tailscale ou deu erro, sobe assim mesmo. Os três caminhos foram validados com um
substituto de teste (`ZELO_TAILSCALE_EXE`): conectado → segue em 0,1 s; parado → espera e segue
avisando; sem Tailscale → segue sem esperar.

### 3.3 Botão de reiniciar sem mensagem crua

`scripts/zelo-reiniciar.ps1`: 5 passos em português — vê como está, confere se o programa está
atualizado, encerra tudo, religa e confere as câmeras. **Otimizado:** quando nada mudou, pula a
reconstrução e o teste de fumaça (que levam ~1 min) e vai direto ao reinício; quando algo mudou,
constrói e **testa antes** de derrubar a produção — se o teste falhar, não derruba nada.

### 3.4 Três atalhos com o ícone do Zelo

`ZELO SECURY (PAINEL PC)`, `ZELO SECURY (PAINEL CELULAR)` (mesma build, janela do tamanho de um
celular, para ver no PC o que o celular mostra) e `ZELO SECURY (REINICIAR)`. O script remove os
atalhos antigos do Zelo para a Área de Trabalho do cliente ficar limpa (`-SemLimpar` mantém).

## 4. Bateria completa — nenhum teste pulado

`HORA_INICIO=0 bash scripts/bateria/noite.sh som,dvr15,lote,caixa,celular,e2e,longa,fumaca`,
14:37–17:29, na pilha 4801. Saídas em `scripts/bateria/saida/noite/`.

| etapa | resultado |
|---|---|
| **som** (A·B·B·A: painel de antes × o desta rodada) | 27–28 de 28 nos quatro lados; a única falha é sempre a mesma verificação de latência no celular emulado, e aparece nos DOIS lados |
| **dvr15** (DVR 30 × 15 q/s, 4 rodadas intercaladas) | detector **65,8% → 48,6% de um núcleo** com o DVR a 15 q/s (−17 pontos); zero problemas nos dois lados |
| **lote** (Garagem: 2 inferências × 1 de lote 2) | CPU por par de lentes **11,9 → 6,2 ms**, relógio 33,0 → 25,2 ms, **saídas idênticas**, mas **+110 MB de RAM** |
| **caixa** (gravações dos canais 1 e 2) | confirma a caixa que anda: perdeu o enquadramento 65% → **47%** a 120 ms e 86% → **71%** a 300 ms |
| **celular** (5 perfis de rede, auto e econômico, 2 rodadas) | 13,6–13,9 q/s por câmera, pior câmera 11,7–12,0 (acima do piso de 11), 1,6–1,8 Mbps com as 8 |
| **e2e** (zonas-todas + estresse, licença, abertura ×5) | 179/185 com a máquina carregada, **181/185** repetido com ela calma; TUDO OK na licença e **5 aberturas sem câmera congelada** |
| **longa** (2 h de carga com quedas no meio) | RAM privada do detector 642 → 665 MB (máx. 677): **sem vazamento**; quedas de 4, 7 e 12 s com as **8 conexões voltando** em 444–538 ms (pior 620 ms) |
| **fumaça** final | **OK** |

### As 6 falhas do e2e, sem maquiagem

Todas no **celular emulado**, e de dois tipos: latência acima do limite (`toca no toque — 938 ms`,
`1034 ms`) e som repetido (`toca uma vez — 2/1`). Elas **não vêm desta rodada**:

- a bateria rodou o painel buildado às 11:47, **sem** a correção do som desta rodada;
- de manhã, com a máquina calma, o MESMO painel deu **185/185**;
- no A/B do som, o painel antigo (A) falhou a mesma verificação com o pior número de todos (913 ms).

Ou seja: é a máquina saturada. A auditoria de 16/10 já registra isso ("o estresse de zonas com 3
navegadores satura a máquina"). **Fica como pendência conhecida**, não resolvida nesta rodada.

## 5. COMO FICOU

Produção reconstruída e reiniciada às 17:54 (`reinicia-producao.ps1`): build + fumaça + reinício +
conferência. Licença **ativa**, 8 câmeras com quadro, detector com 6,42 s de CPU em 8 s e 327 MB.

| fase | | detector CPU | detector RAM | gateway CPU/RAM | GPU | RAM livre | q/s | travadas |
|---|---|---|---|---|---|---|---|---|
| parado | antes (11:53) | 39,9% | 649 MB | 0,1% / 52 MB | 11,3% | 990 MB | — | — |
| | depois (17:57) | 105,1% | 670 MB | 5,2% / 62 MB | 5,3% | 1.242 MB | — | — |
| normal | antes | 64,4% | 656 MB | 3,4% / 60 MB | 11,8% | 1.089 MB | 13,9 | 23 |
| | depois | 115,2% | 669 MB | 6,4% / 62 MB | 8,0% | 1.210 MB | 14,0 | **10** |
| econômico | antes | 63,8% | 679 MB | 3,2% / 63 MB | 13,1% | 1.086 MB | 14,0 | 10,5 |
| | depois | 134,9% | 693 MB | 10,1% / 63 MB | 4,7% | 1.214 MB | 14,0 | 12 |

**A CPU subiu, e não foi por causa desta rodada.** O que mudou entre as duas medidas, fora o que eu
fiz:

1. **O dono trocou quem detecta, às 16:02** (pelo painel): a lista saiu de `5,8,2,1,3,6` para
   `5,2,1,4,3,8` — o **canal 4 passou a detectar**, contra a decisão registrada no `CLAUDE.md`.
   O canal 4 é do DVR (720p HEVC), e decodificar o 720p do DVR é o maior custo do detector
   (apontado na auditoria de 16/10 e confirmado hoje pelo `dvr15`).
2. **Oito streams de detecção abertos** contra seis de manhã: nas câmeras de endereço próprio
   (6 e 7) o ao vivo sai do mesmo stream da detecção, então eles ficam abertos enquanto alguém
   assiste. De manhã o painel não assistia a essas duas.

Nada do que esta rodada mudou toca o caminho quente: a correção do som é no painel, a espera do
Tailscale é na partida, o `logHora` é uma linha de registro, e os atalhos são arquivos `.lnk`.

**O que dá para comparar com segurança, e não piorou:** q/s por câmera **igual** (1–5 em 15,0;
6 em 12,2; 7 em 12,0; 8 em 12,5), nenhuma abaixo do piso de 11, e as travadas no normal caíram de
23 para 10.

## 6. Ganhos medidos desta rodada

| o que | antes | depois | como foi medido |
|---|---|---|---|
| sirene por cima da campainha | acontecia (página oculta → volta → WebAudio religa) | **não acontece** | teste que falha sem a guarda e passa com ela |
| primeira imagem depois de entrar no Windows | cada câmera podia chegar ao teto de 15 s de espera (até ~1 min) | o Zelo espera o Tailscale (até 45 s) e abre na 1ª tentativa | 3 caminhos validados com substituto de teste |
| botão de reiniciar | não existia; o atalho antigo despejava saída técnica | **21 s**, 5 passos em português, confere câmeras e licença | cronometrado agora |
| atalho clicado com o Zelo no ar | subia um 2º gateway e morria com a porta ocupada | recusa e explica | validado com porta ocupada e livre |
| registro de quem mudou a detecção | sem hora (`console.log`) | com hora (`logHora`) | — |
| testes do painel | 43 | **44** | — |

## 7. Pendências do dono

1. **Canal 4 está detectando** desde as 16:02 (mudança sua pelo painel). O `CLAUDE.md` diz que ele
   não detecta. Se não foi de propósito, tire pelo painel — é o que mais pesa hoje na CPU, por ser
   720p do DVR.
2. **DVR a 15 q/s: −17 pontos de um núcleo**, medido hoje em A/B intercalado (16/10 deu −23 a −28).
   É de longe o maior ganho disponível, e depende de mexer no DVR — decisão sua.
3. **Lote 2 na Garagem: CPU por par 11,9 → 6,2 ms com saídas idênticas, mas +110 MB de RAM** (em
   16/10 eram +306 MB). Com a RAM livre entre 1,0 e 1,3 GB agora, pode caber; com o app do Claude
   aberto, não. Sua decisão — fica desligado até você dizer.
4. **O estresse de zonas satura a máquina** e derruba 4–6 verificações do e2e no celular emulado.
   Não é defeito do Zelo em uso, mas enquanto não for tratado o e2e não fecha 185/185 sob carga.
5. Início automático ao LIGAR a máquina: continua como você pediu (**ao logar**). Se um dia quiser
   o de boot, o passo a passo está no `TODO.md`.
6. Falta você conferir no celular: caixa com carro passando nos canais 1 e 2, e "Todas ao vivo" no
   iPhone em 4G de verdade.
