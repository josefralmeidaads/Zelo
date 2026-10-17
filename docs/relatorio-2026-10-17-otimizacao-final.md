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

## 4. Bateria completa

(preenchido ao fim)

## 5. COMO FICOU

(preenchido ao fim)

## 6. Pendências do dono

(preenchido ao fim)
