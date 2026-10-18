# Rodada `build_final` — 18/10/2026

Branch `build_final`, saindo de `feat/otimizacao-final` (576b700).
Volta atrás com: `git reset --hard backup/2026-10-18-antes-build-final`.

Pedido do dono: otimizar tudo (CPU, GPU, RAM, rede, atraso, falsos positivos), sem quebrar nada;
confiabilidade do ao vivo no celular em rede móvel; escolher quais câmeras ver; dois atalhos na
Área de Trabalho; e **não mexer nas caixas do overlay, que estão ótimas**.

## 1. Como estava: linha de base da produção (17:45–17:56, 8 câmeras, 6 detectando)

`node scripts/bateria/base-producao.mjs --rodadas 3 --seg 60` (só assiste, como mais um painel).
Saída em `medicoes/2026-10-18_1745_antes-build-final/base.jsonl`.

| | parado | normal (JPEG) | econômico (H.264) |
|---|---:|---:|---:|
| CPU do detector (% de um núcleo) | 133,3 | 130,2 | **163,8** |
| CPU do gateway | 6,2 | 8,0 | 11,5 |
| RAM privada do detector (MB) | 684 | 681 | 701 |
| GPU do detector (%) | 14,3 | 10,4 | 14,1 |
| RAM livre da máquina (MB) | 661 | 649 | **579** |
| quadros/s médios | — | 13,9 | 13,9 |
| travadas na chegada (soma das 8) | — | 22,7 | 18,3 |
| travadas de pintura | — | 3,0 | **7,0** |
| rede, 8 câmeras | — | **20.304 kbps** | **1.363 kbps** |

Por câmera (q/s | travadas | kbps):

| câmera | normal | econômico |
|---|---|---|
| 1 Canal 1 | 14,7 \| 5,7 \| 1.913 | 15,0 \| 4,7 \| 188 |
| 2 Canal 2 | 14,6 \| 12,3 \| 1.954 | 15,0 \| 6,0 \| 182 |
| 3 Canal 3 | 15,0 \| 0 \| 2.645 | 15,0 \| 0 \| 179 |
| 4 Canal 4 | 15,0 \| 0 \| 3.212 | 15,0 \| 0 \| 175 |
| 5 Chácara | 14,9 \| 1,0 \| 1.621 | 14,1 \| 2,3 \| 173 |
| 6 Garagem | 12,5 \| 2,3 \| 3.744 | 12,5 \| 3,0 \| 187 |
| 7 Recanto | 12,0 \| 1,3 \| 1.581 | 12,0 \| 0,7 \| 63 |
| 8 Casa da Roça | 12,5 \| 0 \| 3.633 | 12,3 \| 1,7 \| 215 |

O que a linha de base já diz:

- **O econômico custa CPU, não rede**: 15× menos rede (1,4 contra 20,3 Mbps) e **+33,6 pontos de
  um núcleo** no detector, mais 70 MB de RAM livre a menos. O preço é a recodificação das três
  câmeras HEVC.
- **As travadas de pintura dobram no econômico** (7,0 contra 3,0): é o sintoma que o dono relata
  no celular, e ele aparece **aqui no PC também**, sem rede móvel nenhuma.
- **Os canais 1 e 2 são os que mais travam no normal** (5,7 e 12,3 travadas contra 0 nos canais 3
  e 4). São os dois que correm a 10 detecções/s com veículo andando. É o preço das caixas que o
  dono quer manter; nada foi mexido ali.

## 2. FPS: o limite é das câmeras, não do Zelo (medido)

Pendência antiga do TODO ("câmeras 6, 7 e 8 presas em 12–12,5 q/s, teto 15"). Medido nos próprios
arquivos de gravação, sem tocar em câmera nenhuma (intervalo entre pacotes na origem):

| câmera | intervalo na origem | q/s da câmera | q/s que o Zelo entrega |
|---|---:|---:|---:|
| 6 Garagem | 83,0 ms | 12,1 | 12,5 |
| 7 Recanto | 83,0 ms | 12,1 | 12,0 |
| 8 Casa da Roça | — (`avg_rate`) | 12,0 | 12,3–12,5 |
| 5 Chácara | 67,0 ms | 15,2 | 14,9–15,0 |

**O Zelo entrega tudo o que as câmeras mandam.** Não há ganho de FPS a tirar do Zelo nessas três:
as Xiongmai estão configuradas em 12 q/s na própria câmera. Subir para 15 é mexer na configuração
delas (ONVIF/app do fabricante) — equipamento do cliente, decisão do dono, e custaria CPU de
decodificação proporcional. A única perda de q/s que é do Zelo são os ~0,3–0,4 q/s dos canais 1 e
2, que pagam o ritmo rápido das caixas.

## 3. O que mudou nesta rodada

### 3.1 Quadro do decodificador devolvido na hora (econômico)

`apps/panel/src/components/CameraTile.tsx`. O painel guardava um `VideoFrame` do decodificador
como "último quadro" (para repintar quando a zona muda ou a janela redimensiona). O decodificador
de vídeo tem **poucos quadros de saída**; segurar um tira-o do rodízio e trava a decodificação — o
próprio código já dizia isso no outro caminho ("ele tem poucos quadros de saída; segurá-los
travaria a decodificação"), mas o caminho do quadro que já está na hora fazia exatamente isso.

Agora o painel desenha, guarda uma **cópia** (`createImageBitmap`, ~0,1 ms em 352×240) e devolve o
quadro ao decodificador na hora. A ordem das cópias é conferida para o último quadro nunca andar
para trás.

Medido no A/B intercalado A·B·B·A desta noite (etapa `quadro`) — ver §5.

### 3.2 Vista "Escolher": só as câmeras marcadas ao vivo

`apps/panel/src/App.tsx` + `apps/panel/src/lib/vista.ts` (puro, testado). Terceira opção ao lado
de "Fotos" e "Ao vivo": uma fileira de botões com o nome de cada câmera; as marcadas correm ao
vivo, as outras ficam na foto, **na mesma grade**. A escolha fica no aparelho (o celular costuma
querer 2–3 câmeras; o PC, todas).

Por que é ganho de verdade e não enfeite: o gateway **só manda vídeo das câmeras que o painel diz
estar vendo**, e o detector **só abre o ao vivo do que alguém pediu**. Escolher 3 em vez de 8 corta
rede, CPU do painel, CPU do gateway e CPU do detector de uma vez. Medido na etapa `escolher` — §5.

10 testes novos (`apps/panel/test/vista.test.ts`): janela oculta, cada vista, câmera marcada que
não existe mais, lixo no armazenamento, aba privada. Painel: 44 → **54 testes**.

### 3.3 Atalhos da Área de Trabalho: dois, e o do painel abre o painel

O atalho antigo do painel chamava o Edge direto com `--app=http://localhost:4800`. Se o Zelo ainda
não tinha subido (a tarefa do Windows sobe ao entrar e leva alguns segundos, e o cliente clica
antes), o Edge abria uma janela de erro — o "só abriu o navegador" que o dono relatou.

Agora o atalho chama `scripts/zelo-painel.cmd`, que: confere `/saude` (não só a porta — em 13/10 a
porta respondia com o gateway ainda subindo); se não estiver no ar, **sobe o Zelo pela tarefa
"Zelo"** do Windows (o mesmo caminho da partida automática) e espera até 60 s; e só então abre o
Edge em modo app no perfil enxuto do Zelo. Sem Edge, cai no Chrome; sem Chrome, no navegador
padrão. Testado com o Zelo no ar: abriu a janela do painel e o gateway passou de 2 para 3 painéis
conectados.

Os dois atalhos, ambos com o ícone do Zelo:

| atalho | o que faz |
|---|---|
| `ZELO SECURY (INICIAR-REINICIAR)` | `scripts/zelo-servico.cmd` → analisa, derruba e religa, em português simples (5 passos) |
| `ZELO SECURY (PAINEL)` | `scripts/zelo-painel.cmd` → garante o Zelo no ar e abre o painel em `http://localhost:4800/` |

`scripts/make-shortcuts.ps1 -ComCelular` acrescenta o terceiro (janela do tamanho de um celular),
que é ferramenta de teste e não vai para a Área de Trabalho do cliente.

### 3.4 Preset do x264 do econômico virou variável medível

`ZELO_ECON_PRESET` (padrão `veryfast`, o de hoje; lista fechada de valores). Serve ao A/B do custo
de CPU da recodificação, que é o maior item do econômico (+33,6 pontos de núcleo). **Nada mudou no
padrão.**

### 3.5 Medidor novo: o painel econômico num navegador de verdade

`scripts/e2e/painel-cpu.mjs --externo <url> --econ`. O medidor de fluidez (`fluidez.mjs`) **simula**
a pintura rodando o mesmo código do compasso — ele não decodifica H.264 e não segura `VideoFrame`
nenhum, então **não enxergaria** a mudança de §3.1. O novo caminho mede o Edge de verdade
(WebCodecs) contra uma pilha que serve H.264 real. Validado contra a produção antes de entrar na
bateria.

## 4. O que NÃO foi mexido (de propósito)

- **Caixas do overlay, velocidade da caixa, ritmo rápido dos canais 1 e 2**: o dono disse que estão
  ótimas. Nenhuma linha tocada.
- **Licenciamento**: nenhuma linha tocada.
- **Regras de zona e de aviso**: a regra do toque (16/10) e o teto de avisos são escolha do dono.
- **Push**: já estava otimizado (conexão sempre quente, mediana 332 ms em 17/10). Vai ser medido
  nesta bateria antes de qualquer mexida — mudança no envio só vale com teste real na Apple.
- **DVR, rede Intelbras, rotas do Tailscale, central do alarme**: nada.

## 5. Bateria da noite (em andamento)

`bash scripts/bateria/build-final.sh` — espera as 19h (de dia derruba a produção). Toda contra a
pilha 4801, menos as gravações, que só leem a produção.

| etapa | o que mede | duração |
|---|---|---|
| `quadro` | A/B A·B·B·A do §3.1 no econômico, Edge de verdade | ~20 min |
| `escolher` | 8 câmeras ao vivo × 3 (CPU, GPU, RAM, rede) | ~15 min |
| `celular` | rede móvel de mentira (4G/5G), 8 câmeras, normal × econômico, painel A × B | ~25 min |
| `quedas` | queda e volta de câmera (4, 7 e 12 s) | ~8 min |
| `push` | atraso do push com a conexão quente (push falso) | ~3 min |
| `grava10` | 10 minutos de gravação de cada câmera | ~70 min |
| `deteccao` | falsos positivos e 26s × 26n nas gravações | ~20 min |
| `e2e` | zonas-todas, licença, abertura no PC | ~20 min |
| `longa` | 2 h de carga, RAM a cada 5 min (vazamento) | ~120 min |
| `fumaca` | fumaça completa | ~3 min |

A **Chácara (câmera 5) fica de fora da gravação**: o CLAUDE.md proíbe gravá-la com o cliente
usando. `GRAVA_CAMS="1 2 3 4 5 6 7 8"` inclui, se o dono liberar.

> Resultados e o antes × depois fechado entram aqui quando a bateria terminar.
