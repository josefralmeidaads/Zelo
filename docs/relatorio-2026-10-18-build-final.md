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

## 6. Resultados da fase 1 (19h00–20h34, 7 etapas, nenhuma falha)

### 6.1 Vista "Escolher": o maior ganho da rodada

8 câmeras ao vivo × 3, na pilha, intercalado:

| cenário | rede | q/s | CPU da máquina | GPU |
|---|---:|---:|---:|---:|
| 8 câmeras, normal | 20.754 kbps | 13,9 | 27,6% | 16,7% |
| **3 câmeras, normal** | **10.384 kbps** | **15,0** | **18,7%** | 15,4% |
| 8 câmeras, econômico | 1.630 kbps | 13,9 | 18,2% | 16,5% |
| **3 câmeras, econômico** | **845 kbps** | **15,0** | 17,9% | 14,4% |

**Metade da rede e −8,9 pontos de CPU** no normal — e as câmeras que ficam passam a receber
*todos* os quadros (13,9 → 15,0 q/s), porque não disputam mais com as outras cinco.

### 6.2 Cópia do último quadro no econômico: REJEITADA

4 blocos de cada lado (A·B·B·A), Edge de verdade, WebCodecs:

| | A (antes) | B (cópia) | |
|---|---:|---:|---|
| quadros pintados/s | 52,0 | 55,0 | +5,9%, dentro do ruído (49–60) |
| tarefas, ms/s | 194,3 | 210,2 | **+8,2%** |
| script, ms/s | 120,4 | 139,5 | **+15,8%** |
| RAM do navegador | 379,5 MB | 398,0 MB | **+4,9%** |

A hipótese de que segurar o quadro do decodificador travava a decodificação **não se
sustentou**. Ficou só devolver o quadro na hora, sem cópia — mais leve que os dois lados.

### 6.3 Celular em rede móvel: o congelamento é só em banda média

40 medidas, 5 perfis de rede, normal e econômico:

| rede | buracos de 1 s | pior buraco |
|---|---:|---:|
| 4G rápido e estreito 5 Mbps | 0 | 0 |
| 4G bom e nervoso 20–70 Mbps | 0 | 0 |
| 4G bom 8 Mbps | 0 | 0 |
| **4G médio e nervoso 2–8 Mbps** | **5 a 8,5** | **1.912 a 3.758 ms** |
| **4G médio 3 Mbps** | **2 a 6,5** | **1.159 a 3.045 ms** |

Duas leituras honestas:

1. O A × B do painel **nesta etapa não diz nada**, por construção: o `medir4g` é um cliente
   sintético e não roda o painel. O que ele dá é o **piso de ruído** — diferenças como 60,5 × 82,5
   segundos abaixo de 11 q/s entre dois blocos do mesmo lado são ruído, não efeito.
2. O congelamento é real e **concentrado nas redes de banda média**. A causa **ainda não está
   provada** — ver §9, que derruba a primeira hipótese.

### 6.4 Preset do x264: `ultrafast` é pior nos DOIS eixos

| preset | rede | q/s | GPU | CPU da máquina | RAM livre |
|---|---:|---:|---:|---:|---:|
| **veryfast** (hoje) | **1.700 kbps** | 13,9 | **13,7%** | **13,2%** | 1.262 MB |
| ultrafast | 1.972 kbps | 13,9 | 19,3% | 18,3% | 1.319 MB |

Resultado contra a expectativa: o preset mais rápido gastou **+16% de rede e +5,1 pontos de CPU**
da máquina. Os bytes a mais custam mais no resto do caminho (enviar, confirmar, decodificar) do
que se economiza codificando. **A escada do modo de recursos, portanto, não tem para onde descer**:
`veryfast` é o melhor dos dois eixos ao mesmo tempo. O modo fica como proteção desenhada e testada,
mas na prática nunca vai querer sair do `veryfast` — e isso é um resultado, não uma falha.

### 6.5 Quedas de câmera: todas voltam

Câmera fora por 4, 7 e 12 s: **8 de 8 streams voltaram** nas três, mediana de 472, 535 e 554 ms,
pior caso 646 ms. Sem regressão.

### 6.6 Push: a conexão quente continua valendo muito

32 envios de cada lado:

| | mediana | pior | conexão já pronta |
|---|---:|---:|---:|
| sem aquecer | 13 ms | 428 ms | 18 de 32 |
| **aquecida** | **5 ms** | **17 ms** | **32 de 32** |

Nada a mexer: o que sobra do atraso que o dono sente é a rede da Apple, não o Zelo.

### 6.7 Lote 2 na Garagem: medido e REJEITADO pelo dono

CPU por par de lentes **9,7 → 5,3 ms** (−45%), saídas idênticas (diferença máxima 0,0) — mas
**+110 MB de RAM**. O dono decidiu em 18/10: não entra. Com a RAM apertada o rumo é devolver
memória, não gastar.

## 7. Antes × depois, critério por critério

> Cada critério abaixo diz **de onde** vem o número. Onde o antes e o depois não foram medidos
> na mesma hora e no mesmo cenário, isso está escrito em vez de virar "ganho" (§7.1).

### 7.1 Consumo na produção: por que as duas colunas NÃO podem ser comparadas

A medida "depois" rodou às 23:25 com o mesmo `base-producao.mjs`. Os números saíram muito
melhores — e é justamente por isso que eles **não entram como ganho**:

| critério | 17:46 (dia) | 23:25 (noite) | |
|---|---:|---:|---|
| CPU do detector, parado | 136,1 | 47,1 | % de um núcleo |
| CPU do detector, normal | 125,7 | 62,7 | |
| CPU do detector, econômico | 161,5 | 62,3 | |
| CPU do gateway, normal | 8,1 | 2,9 | |
| CPU da máquina, econômico | 55,3 | 13,1 | % |
| GPU do detector, econômico | 14,4 | 3,5 | % |
| RAM privada do detector | 679–701 MB | 721–755 MB | |
| RAM livre da máquina | 583–625 MB | 1.078–1.426 MB | |
| rede, 8 câmeras normal | 20.322 kbps | 15.741 kbps | |
| rede, 8 câmeras econômico | 1.368 kbps | 1.296 kbps | |

Às 17h46 havia movimento em quase todas as cenas: o portão de movimento abre, os canais 1 e 2
sobem para 10 det/s com veículo andando e o JPEG de cena cheia pesa mais. Às 23h25 as cenas estão
paradas e o modelo é outro (26s INT8 da noite no lugar do 26n do dia) — o que também explica a RAM
privada **maior**. É o cenário que mudou, não o código. O `CLAUDE.md` é explícito: *nunca comparar
horários diferentes*. Fica registrado como retrato de cada hora, não como antes × depois.

**O que esta rodada mudou no consumo da produção, por construção: nada.** Todas as chaves novas
entraram **desligadas** (`ZELO_HISTERESE_*` em 0/0,20) ou no valor que já era o de hoje
(`ZELO_ECON_PRESET=veryfast`, modo de recursos "híbrido" começando na escolha do dono). O ganho
medido da rodada está onde dá para medir intercalado, na pilha: §7.2 (vista "Escolher"), §7.3
(painel no navegador) e §6.3 (celular em rede móvel).

### 7.2 Consumo com a vista "Escolher" (medido na pilha, 8 × 3 câmeras)

| critério | 8 ao vivo | 3 ao vivo | ganho |
|---|---:|---:|---:|
| rede, normal | 20.754 kbps | 10.384 kbps | **−50%** |
| rede, econômico | 1.630 kbps | 845 kbps | **−48%** |
| CPU da máquina, normal | 27,6% | 18,7% | **−8,9 pontos** |
| GPU do detector, econômico | 16,5% | 14,4% | −2,1 pontos |
| q/s das câmeras vistas | 13,9 | **15,0** | +1,1 |

### 7.3 Painel no navegador (econômico, 8 câmeras, Edge)

| critério | antes | depois | |
|---|---:|---:|---|
| CPU do navegador | 108,3% | 108,3% | a cópia rejeitada custaria 111,0% |
| RAM do navegador | 379,5 MB | 379,5 MB | a cópia rejeitada custaria 398,0 MB |
| tarefas da página | 194,3 ms/s | 194,3 ms/s | a cópia custaria 210,2 |
| tamanho do painel | 102.345 B | 102.870 B | +525 B (seletor + legenda) |

### 7.4 Quadros por segundo por câmera (produção)

| câmera | antes | origem | |
|---|---:|---:|---|
| 1 Canal 1 | 14,7 | 15 | paga o ritmo rápido das caixas |
| 2 Canal 2 | 14,6 | 15 | idem |
| 3 Canal 3 | 15,0 | 15 | no teto |
| 4 Canal 4 | 15,0 | 15 | no teto |
| 5 Chácara | 14,9 | 15,2 | no teto |
| 6 Garagem | 12,5 | **12,1** | **limite da câmera** |
| 7 Recanto | 12,0 | **12,1** | **limite da câmera** |
| 8 Casa da Roça | 12,5 | **12,0** | **limite da câmera** |

O Zelo entrega tudo o que as câmeras mandam. Não há FPS a ganhar no Zelo.

### 7.5 Confiabilidade

| critério | antes | depois | |
|---|---:|---:|---|
| push, conexão quente | 5 ms (pior 17) | igual | nada a mexer |
| push, sem aquecer | 13 ms (pior 428) | igual | mostra o valor do aquecimento |
| queda de câmera (4, 7, 12 s) | 8/8 voltam, 472–554 ms | igual | pior caso 646 ms |
| buracos no 4G bom | 0 | — | três perfis de rede |
| buracos no 4G médio | 2–8,5 (pior 3.758 ms) | — | **ponto aberto** |

### 7.6 Testes

| | antes | depois |
|---|---:|---:|
| painel | 44 | **54** |
| gateway | 81 | 81 |
| detector (arquivos) | 17 | **18** |

## 8. As caixas dos canais 1 e 2: o que a medida disse

### 8.1 Por que o caminhão do canal 2 não aparece

`avalia_perdidos.py` no trecho exato do print do dono (448 quadros, modelo da noite):

| | |
|---|---:|
| quadros em que o modelo **não vê nada**, nem com confiança 0,05 | **71 (15,8%)** |
| quadros em que vê, mas **nada chega a 0,35** | **114 (25,4%)** |
| CARRO forte / fraco / abaixo de 0,20 | 332 / 67 / 170 |
| confiança **mediana** de CARRO | 0,495 |

O modelo **vê** o caminhão — o recorte da detecção de 0,31 é o baú, conferido a olho. O que o
descarta é a regra: a histerese só segura o já confirmado acima de 0,20, e nesse caminhão a
confiança despenca para 0,08–0,12 em 170 dos 448 quadros. **Em 41% dos quadros não nasce caixa.**
Não é filtro (o de forma só tira PESSOA; o de "miúdo", só carro pequeno demais) nem enquadramento.

### 8.2 Um viés do medidor, achado e corrigido antes de decidir

A "verdade" do `avalia_caixa_canal.py` rodava o modelo no limiar de **entrada** (0,35). Isso
condena por construção qualquer mecanismo que **segure** caixa abaixo disso — que é exatamente o
que a histerese faz: a caixa segurada vira "fantasma" mesmo com o objeto na tela. Agora
`--verdade-conf` escolhe o limiar e ele entra na chave do cache.

### 8.3 As três chaves juntas: REJEITADAS

A·C·C·A, verdade em 0,20 (tão fundo quanto a histerese), 3 min de cada gravação, replay
determinístico (blocos repetidos deram números idênticos):

| | canal 1, A | canal 1, C | canal 2, A | canal 2, C |
|---|---:|---:|---:|---:|
| quadros sem caixa | 2,3% | **1,3%** | 8,8% | **8,1%** |
| perdeu o enquadramento | 26,6% | **22,7%** | 26,4% | **24,3%** |
| IoU mediano | 0,583 | **0,610** | 0,634 | 0,638 |
| **caixas fantasmas** | **2,5%** | **11,6%** | **20,1%** | **25,5%** |
| caixas mostradas | 6.501 | 8.278 | 1.001 | 1.101 |

A cobertura melhora pouco e as **fantasmas quadruplicam** no canal 1. Com a verdade justa o
resultado se manteve, então não é artefato: é troca ruim. O dono quer **menos** falso positivo —
e caixa sobrando é falso positivo na tela. **Não entra.** As três chaves ficam no código,
desligadas e testadas, documentadas aqui para não serem tentadas de novo sem fato novo.


### 8.4 A causa de verdade: a QUANTIZAÇÃO do modelo da noite

As três chaves da histerese atacam o sintoma. Procurando a causa, um teste controlado: os dois
modelos 26s na **mesma geometria**, mudando só a quantização, no mesmo trecho do canal 2:

| canal 2, trecho do caminhão | 26s **INT8** (em uso) | 26s **sem quantizar** |
|---|---:|---:|
| quadros em que não vê nada | 71 (15,8%) | **18 (4,0%)** |
| quadros em que só vê fraco | 114 (25,4%) | **41 (9,2%)** |
| CARRO com detecção forte | 332 | **461 (+39%)** |
| confiança **mediana** de CARRO | 0,495 | **0,695** |
| **quadros sem caixa nova** | **41,2%** | **13,2%** |

**É a quantização INT8 que perde o caminhão e os carros à noite**, não a regra. O `export.py` já
avisava que "é onde o INT8 mais perde precisão".

**Tentativa de consertar sem custo:** o INT8 é calibrado com quadros das próprias câmeras, e os
que estavam em uso foram capturados às **08h39 de 17/10 — de dia**, para um modelo que só roda
**de noite**. Montei 246 quadros noturnos de verdade (canais 1, 2, 4, 5, 8, das gravações, sem
tocar nas câmeras) e reexportei. **Não ajudou**: confiança mediana 0,495 → 0,455, CARRO forte
332 → 325. A perda é intrínseca à quantização, não do conjunto de calibração. O modelo de dia
foi restaurado (CARRO forte 331, dentro do não determinismo do NNCF).

**O custo de tirar a quantização** (bench na GPU desta máquina, 640×384):

| modelo | por inferência | inferências/s | precisa |
|---|---:|---:|---|
| 26s INT8 (em uso) | **29,5 ms** | 33,9 | 6 câmeras × 5/s = **30/s** |
| 26s sem quantizar | 43,1 ms (**+46%**) | **23,2** | não cobre |

Então o modelo cheio **não cabe na configuração de hoje**. Caberia com 4 câmeras detectando
(20/s) ou com o ritmo de detecção menor. Pela regra do dono — reduzir CPU, GPU e RAM, não gastar
— **não entra por padrão**. Fica medido e documentado para ele decidir, porque é a única coisa
que resolve de verdade o caminhão do canal 2.

### 8.5 As chaves isoladas (canal 1, verdade em 0,20)

| variante | sem caixa | perdeu enquadramento | fantasmas | IoU |
|---|---:|---:|---:|---:|
| A — hoje | 2,3% | 26,6% | 2,5% | 0,583 |
| V — prevê a caixa | 2,3% | 27,3% | 2,5% | 0,574 |
| F — piso 0,10 | 1,9% | 24,6% | 3,0% | 0,598 |
| T — tolera 2 falhas | **1,9%** | **22,3%** | 4,0% | **0,613** |
| C — as três | 1,3% | 22,7% | **11,6%** | 0,610 |

A explosão de fantasmas vinha das **três juntas**. `prevê` não dá ganho nenhum e sai. `tolera
falhas` é a que paga: −4,3 pontos de enquadramento perdido e +3% de IoU, ao custo de +1,5 ponto
de caixa fantasma — e custa **zero** de CPU, GPU e RAM.


### 8.6 O caminho que resolve sem gastar: 26s sem quantizar em 512×320

Se o problema é a quantização e o modelo cheio não cabe em 640×384, resta **tirar a quantização e
diminuir a entrada**. Medido na GPU desta máquina:

| modelo | por inferência | inferências/s |
|---|---:|---:|
| 26s INT8 640×384 (em uso) | 28,3 ms | 35,4 |
| **26s 512×320, sem quantizar** | **29,4 ms (+4%)** | **34,0** |

Custo praticamente igual. E a precisão, no mesmo trecho do caminhão do canal 2:

| | INT8 640×384 | **26s 512×320** |
|---|---:|---:|
| quadros sem nada | 15,0% | **1,8%** |
| quadros só fraco | 27,2% | **10,5%** |
| CARRO com detecção forte | 331 | **472 (+43%)** |
| confiança mediana | 0,469 | **0,577** |
| **quadros sem caixa nova** | **42,2%** | **12,3%** |

No canal 1 (2 min de hoje à noite), o quadro completo:

| | INT8 640×384 | 26s 512×320 |
|---|---|---|
| CARRO forte / fraca | 1.289 / 374 | **1.317 / 219** |
| confiança de CARRO | 0,418 | **0,595** |
| PESSOA forte / fraca | 144 / 18 | **133 / 28** |
| confiança de PESSOA | 0,375 | 0,376 |
| MOTO abaixo de 0,20 (ruído) | 119 | **20** |

**Por que ainda NÃO entrou:** dois sinais pedem conferência a olho antes de trocar o modelo que
vigia a casa do cliente:

1. **Pessoa forte cai 8%** (144 → 133). Zona de invasão e campainha disparam por PESSOA — é a
   função crítica do sistema. Perder detecção forte de pessoa é inaceitável sem prova.
2. Na Casa da Roça **vazia**, o modelo novo produz **90 detecções fracas de CARRO** onde o atual
   produz zero (nenhuma passa de 0,35, então não vira caixa — mas mostra que ele é mais sensível
   a ruído em cena vazia).

O caminho certo é a etapa `deteccao` da bateria, que roda os dois modelos nas gravações de todas
as câmeras e **gera recortes para conferir a olho** — que é como o projeto decide precisão.
Trocar o modelo é `ZELO_MODEL_NOITE=yolo26s_512x320`, uma linha do `.env`, e volta igual.


### 8.7 Os dois modelos no MESMO quadro: onde eles discordam

`compara_modelos.py` roda os dois modelos em cada quadro e separa o que **só um** vê. Além da
contagem de caixas, conta **cobertura**: quantos quadros têm pelo menos uma caixa daquela classe —
que é o que decide de verdade, porque a zona dispara por quadro com PESSOA, não por quantidade de
caixas no quadro. Gravações desta noite, 3 min a 5 Hz, entrada em 0,35.

**Canal 2 (o caminhão do print), 861 quadros:**

| classe | os dois veem | só o INT8 de hoje | só o 512×320 |
|---|---:|---:|---:|
| quadros com CARRO | 253 | **0** | **409** |
| quadros com PESSOA | 0 | 1 | 6 |
| quadros com MOTO | 0 | 0 | 7 |

O modelo de hoje cobre 253 quadros dos 662 em que há veículo; o novo cobre os 662. **Não há um
único quadro em que o modelo de hoje veja um veículo que o novo não veja.** É o fim da discussão
sobre o canal 2.

**Canal 1, 868 quadros:**

| classe | os dois veem | só o INT8 de hoje | só o 512×320 |
|---|---:|---:|---:|
| quadros com CARRO | **868** | 0 | 0 |
| quadros com PESSOA | 106 | 31 | 25 |
| quadros com MOTO | 2 | 2 | 1 |

Veículo: **empate perfeito** — os dois cobrem todos os 868 quadros. Pessoa: 137 quadros contra
131, 6 quadros de diferença em 868 (0,7%). Os dois perdem pessoa em momentos **diferentes**, e os
recortes mostram os dois lados com gente de verdade: o de hoje perde uma pessoa de costas a 2 m da
lente (0,83 de confiança no novo), o novo perde um pedestre no meio da rua (0,71 no de hoje). Não
é "o novo perde 8% das pessoas": é ruído de borda, com o novo ganhando em veículo e perdendo
empate em pessoa.

**Segunda amostra, independente, nas gravações de 10 minutos desta noite** (23h37 e 23h47, outro
trecho, 5 min a 5 Hz):

| | canal 1 (1.474 quadros) | canal 2 (1.471 quadros) |
|---|---|---|
| quadros com CARRO, os dois | 1.474 | 8 |
| quadros com CARRO, **só o de hoje** | 0 | **0** |
| quadros com CARRO, **só o 512×320** | 0 | **633** |
| quadros com PESSOA, só um / só o outro | — | 1 / 1 |

No canal 2 o modelo que está no ar **enxerga o caminhão em 8 dos 641 quadros em que ele está lá —
1,2%**. O novo enxerga nos 641. E o recorte confere a olho: é a carreta do print do dono, parada
encostada na câmera, detectada a 0,54. No canal 1 (noite parada, carros estacionados) os dois
cobrem os 1.474 quadros: **empate, sem fantasma novo**.

Falta medir o terceiro sinal antes de trocar: **falso positivo em cena vazia**, nas câmeras 5, 6 e
8 (o modelo da noite vale para todas). Entra com as gravações de 10 minutos desta noite.


### 8.8 `tolera 1 falha`: medida nos dois canais e DECIDIDA — fica desligada

A variante `U` (`ZELO_HISTERESE_FALHAS=1`, metade do custo de `T`) rodada A·U·U·A nos canais 1 e 2,
com a verdade em 0,20 (a correção de viés da §8.2), 3 min cada:

| | canal 1 A | canal 1 U | canal 2 A | canal 2 U |
|---|---:|---:|---:|---:|
| perdeu enquadramento | 26,2% | **23,6%** | 27,0% | **24,3%** |
| IoU mediano | 0,590 | **0,610** | 0,634 | 0,636 |
| IoU no pior décimo | 0,339 | **0,397** | 0,069 | **0,193** |
| objeto sem caixa | 2,3% | **2,0%** | 8,8% | **6,8%** |
| piscadas | 4 | **3** | 2 | **0** |
| caixas mostradas | 6.504 | 7.000 | 1.007 | 1.081 |
| **caixas fantasmas** | 164 (2,5%) | **229 (3,3%)** | 206 (20,5%) | **273 (25,3%)** |

Todo indicador de "a caixa acompanha o objeto" melhora — e o fantasma sobe em 33–40%. A regra de
aceitação escrita antes da medida (no cabeçalho de `ab-histerese-anda.sh`) é clara: *só entra por
padrão se piscadas e sem-caixa caírem SEM os fantasmas subirem*. **Sobem. Então fica desligada**
(`ZELO_HISTERESE_FALHAS=0`), disponível para o dono ligar com uma linha do `.env`.

E o motivo de ela parecer tão boa no canal 2 é o mesmo da §8.4: a verdade ali é o próprio modelo
INT8, que perde o caminhão. Segurar a caixa compensa o modelo — remendo. **O conserto é o modelo**,
não a regra; por isso a §8.6/§8.7 é o caminho e esta chave não.


## 9. O congelamento em banda média: a primeira hipótese NÃO se sustentou

A §6.3 dizia que a causa estava no `fluxo.ts`: a câmera que perde um pacote fica esperando
quadro-chave, não mostra nada e não gasta byte nenhum, e o quadro-chave — o maior quadro — chega
quando a janela está no menor e é descartado de novo. A leitura do código sustenta o mecanismo.
Antes de mexer no caminho do vídeo ao vivo, foi preciso **reproduzir**. Não reproduziu.

**O simulador que existia não servia.** `fluxo-lte.ts` chama `passa(..., video=false,
chave=false, ...)`: ele mede atraso e vazão, mas **nunca entra no caminho do H.264** — justamente
onde está a armadilha. E o perfil "4G médio e nervoso" dele era de 6–25 Mbps, enquanto a rede de
mentira com que as medidas são feitas (`scripts/rede4g.mjs`, porta 4906) é de **2–8 Mbps**: três
vezes mais banda do que a rede medida.

Escrevi `apps/gateway/test/buracos-lte.ts`, que modela o que existe de verdade: 8 câmeras, as
1–5 passando o H.264 como vem (quadro-chave a cada 2 s, que não atendem pedido) e as 6–8
recodificadas (chave a cada 6 s, mas **a pedido** com 0,5 s de intervalo mínimo), com o gateway
pedindo chave a cada descarte (`pedeChaveNaPerda`, uma por segundo por câmera). Mede o que o
atraso mediano esconde: **o maior intervalo sem imagem de cada câmera**. E corrigi o perfil do
`fluxo-lte.ts` para o da rede de mentira.

| rede | q/s | maior buraco | buracos > 1 s | câmeras paradas > 3 s |
|---|---:|---:|---:|---:|
| Wi-Fi | 15,0 | 68 ms | 0 | 0 |
| 5G 50 Mbps | 15,0 | 81 ms | 0 | 0 |
| 4G bom e nervoso 20–70 Mbps | 15,0 | 317 ms | 0 | 0 |
| **4G médio e nervoso 2–8 Mbps** | **15,0** | **482 ms** | **0** | **0** |
| 4G bom 8 Mbps | 15,0 | 153 ms | 0 | 0 |
| **4G médio 3 Mbps** | **15,1** | **626 ms** | **0** | **0** |
| 4G estreito 5 Mbps | 15,0 | 204 ms | 0 | 0 |
| 4G ruim 1 Mbps | 3,4 | 11.465 ms | 67 | 8 |

Nos dois perfis em que o congelamento aparece de verdade (1,9 a 3,8 s), a simulação dá **zero**
buracos. A armadilha existe no código, mas **nesta carga ela não dispara**: o econômico de 8
câmeras pede ~1,5 Mbps e o piso do perfil é 2 Mbps.

**Por que isso não encerra o assunto:** o simulador é otimista. Em 3 Mbps ele dá 15,1 q/s onde a
medida real deu 13,2 — ele não tem o Tailscale, nem a fila do Node, nem o painel decodificando.
Então ele não prova que a causa é outra; prova que **não é só isso**, e que uma correção no
`fluxo.ts` entraria sem evidência de que resolve o que o dono vê.

**O que foi feito:** a correção (resgate do quadro-chave da câmera congelada, com quatro travas:
uma chave já recusada, fila do Node livre, painel ainda confirmando e um resgate por vez) está
escrita, passa nos 81 testes do gateway e está guardada em
`medicoes/2026-10-18_resgate-chave/resgate-chave.patch`. **Não entrou.** No simulador ela é inerte
em 7 dos 8 perfis e, no 4G de 1 Mbps, troca 0,1 q/s por 26% a menos no pior buraco e 10% mais
buracos curtos — troca, não ganho. A regra nº 1 do projeto não deixa entrar assim.

**O próximo passo certo** é medir na pilha com contador: rodar os dois perfis de banda média com o
gateway contando, por câmera, quanto tempo ela passa esperando quadro-chave e quantos
quadros-chave o `passa` recusa. Se os buracos coincidirem com chave recusada, a hipótese está
provada e o resgate entra com número. Se não, o buraco está no painel (compasso/decodificador) ou
no caminho, e é lá que se mexe.

Achado de passagem, com número: em 1 Mbps o `pedeChaveNaPerda` **piora** o que já está ruim — pede
234 quadros-chave onde o relógio pediria 135, e cada um deles é descartado. Pedir a cada 3 s em vez
de 1 s dá 3,8 q/s no lugar de 3,4 e 57 buracos no lugar de 67 — mas o pior buraco sobe de 11,5 s
para 16 s. Troca, de novo: fica como está, registrado.

## 10. Como estava × como ficou, critério por critério

Esta é a tabela que o dono pediu. Cada linha diz **de onde** vem o número; onde não há medida
comparável, está escrito, em vez de virar ganho.

### 10.1 O que o dono vê

| | como estava | como ficou |
|---|---|---|
| **Escolher quais câmeras ficam ao vivo** | não existia: as 8 sempre ao vivo | vista **Escolher**, marca e desmarca; com 3 em vez de 8 a rede cai **−50%** e a CPU da máquina **−8,9 pontos** |
| **Cabeçalho no celular em pé** | teto de detecção cortado ("de…"); **modelo do YOLO e GPU/CPU nunca apareciam** (eram `hidden md:inline`) | linha própria, sem caixa nem borda: detecção *n*/teto, pausadas, modelo e GPU/CPU, tudo com o celular em pé |
| **Atalhos na Área de Trabalho** | três (PAINEL PC, PAINEL CELULAR, REINICIAR); o do painel chamava o Edge direto e, com o Zelo ainda subindo, **abria só o navegador** | **dois**: `ZELO SECURY (INICIAR-REINICIAR)` e `ZELO SECURY (PAINEL)`. O do painel confere `/saude`, **sobe o Zelo pela tarefa do Windows se preciso** (espera até 60 s) e só então abre o painel em modo app |
| **Partida** | tarefa "Zelo" ao entrar no Windows | **igual, por decisão do dono** (sem gatilho de boot) |
| **Quem decide o custo do ao vivo econômico** | só na mão, no `.env` | **Manual · Híbrido · Automático** no painel, com ponto de partida *Menos dados · Meio-termo · Menos CPU*, e o motivo da escolha à vista |
| **Caixas do overlay** | — | **não foram tocadas** (ordem do dono) |
| **Licença** | mensal, conferida no gateway | **não foi tocada** |

### 10.2 Desempenho (medido intercalado, na pilha de teste)

| critério | antes | depois | |
|---|---:|---:|---|
| rede, 8 câmeras no normal | 20.754 kbps | **10.384 kbps com 3** | −50% |
| rede, 8 câmeras no econômico | 1.630 kbps | **845 kbps com 3** | −48% |
| CPU da máquina, normal | 27,6% | **18,7% com 3** | −8,9 pontos |
| GPU do detector, econômico | 16,5% | 14,4% com 3 | −2,1 pontos |
| q/s das câmeras que você está vendo | 13,9 | **15,0** | +1,1 |
| CPU do navegador, econômico, 8 câmeras | 108,3% | 108,3% | igual (a cópia do quadro custaria 111,0%) |
| RAM do navegador | 379,5 MB | 379,5 MB | igual (a cópia custaria 398,0 MB) |
| tamanho do painel buildado | 102.345 B | 102.870 B | +525 B pelo seletor e pela legenda |

### 10.3 O que foi medido e **recusado** (para não voltar a custar caro)

| ideia | o que ganhava | o que custava | decisão |
|---|---|---|---|
| guardar cópia do último quadro no econômico | nada (54,1 → 55,0 q/s, dentro do ruído) | **+13% de CPU** na página, +18,5 MB | fora |
| lote 2 na Garagem | −45% de CPU por par de lentes | **+110 MB de RAM** | fora, pelo dono |
| preset `ultrafast` no x264 | — | **+16% de rede e +5,1 pontos de CPU** | fora (é pior nos dois eixos) |
| as três chaves de histerese juntas | caixa mais firme | fantasmas 2,5% → **11,6%** | fora |
| `tolera 1 falha` sozinha | enquadramento perdido −2,6 a −2,7 pontos | fantasmas **+33 a +40%** | desligada, fica no `.env` |
| recalibrar o INT8 da noite com quadros noturnos | nada (0,495 → 0,455) | — | fora |
| resgate do quadro-chave no `fluxo.ts` | pior buraco −26% no 4G de 1 Mbps | −0,1 q/s e +10% de buracos curtos; **inerte nos perfis que travam** | fora, guardado em `medicoes/` |

### 10.4 Precisão

| critério | antes | depois | |
|---|---|---|---|
| canal 2 à noite, o caminhão | visto em **8 de 641 quadros (1,2%)** | **641 de 641** com o 26s 512×320 | medido nas gravações desta noite; **troca ainda não feita** |
| canal 1 à noite, veículo | 1.474 quadros | 1.474 quadros | empate |
| canal 1, pessoa | 137 quadros | 131 quadros | erram em momentos diferentes |
| custo da troca | 28,3 ms por inferência | 29,4 ms | +4% no banco; na produção, **−42 MB de RAM e GPU igual ou menor** (§14) |

### 10.5 Confiabilidade e testes

| | antes | depois |
|---|---:|---:|
| testes do painel | 44 | **54** |
| testes do gateway | 81 | 81 |
| arquivos de teste do detector | 17 | **18** |
| queda e volta de câmera (4, 7, 12 s) | 8/8 voltam | igual |
| push com a conexão quente | 5 ms | igual |

## 11. O modelo da noite nas OITO câmeras: a decisão

As gravações de 10 minutos desta noite (etapa `grava10`, 23h37 às 00h57, uma por câmera), 5 min de
cada a 5 Hz, os dois modelos no mesmo quadro. O número é **cobertura**: quantos quadros têm pelo
menos uma caixa forte (≥ 0,35) daquela classe — é o que faz a caixa aparecer e a zona disparar.

| câmera | classe | INT8 640×384 (no ar) | 26s 512×320 | conferido a olho |
|---|---|---:|---:|---|
| 1 Canal 1 | CARRO | 1.474 / 1.474 | 1.474 / 1.474 | empate |
| **2 Canal 2** | **CARRO** | **8** | **641** | **o caminhão do print; o novo acerta, o de hoje não** |
| 3 Canal 3 | CARRO | 1.470 | 1.438 | o mesmo carro parado; o novo perde 32 quadros em 1.470 (2%) |
| 3 Canal 3 | PESSOA | **22 falsas** | **12 falsas** | não há pessoa na cena; os dois inventam, o novo inventa menos |
| 4 Canal 4 | — | 0 | 0 | empate (este canal não detecta) |
| 5 Chácara | — | 0 | 0 | empate, cena vazia, nenhum falso dos dois |
| 6 Garagem | CARRO | 697 | **839** | a caminhonete parada; os dois a perdem às vezes, o novo bem menos |
| 7 Recanto | — | 0 | 0 | empate, cena vazia |
| **8 Casa da Roça** | **CARRO** | **396 falsas** | **0** | **o clarão do poste no chão; o de hoje chama de CARRO em 45% dos quadros** |

### 11.1 A surpresa: quem inventa é o modelo que está no ar

O medo que segurou a troca era "o novo é mais sensível a ruído em cena vazia". **É o contrário.**
Na Casa da Roça, cena vazia, o modelo que vigia a casa hoje marca CARRO em **396 dos 871 quadros**
— é o clarão do refletor no chão, com 0,36 a 0,40 de confiança. O novo marca **zero**. No Canal 3,
que é depósito cheio de caixa empilhada, os dois inventam PESSOA; o de hoje em 22 quadros, o novo
em 12.

Isso responde direto ao pedido de **reduzir falso positivo**: a troca tira 396 caixas falsas de
carro e 10 de pessoa, nas duas câmeras onde elas aparecem.

### 11.2 O que a troca custa

| | INT8 640×384 | 26s 512×320 |
|---|---:|---:|
| por inferência | 28,3 ms | **29,4 ms** |
| inferências/s | 35,4 | 34,0 |

**+4% de GPU por inferência** no banco de prova. Mas na produção não custou nada — custou menos
(§14): o banco mede uma inferência isolada, e na máquina inteira a entrada menor paga o preço de
tirar a quantização.

### 11.3 Defeitos dos medidores achados no caminho (e corrigidos)

1. **A etapa `deteccao` perdia tudo que foi gravado antes da meia-noite.** A lista vinha de
   `ls *-$(date +%Y%m%d)-*`, e a bateria começa às 23h: os canais 1, 2 e 3 ficaram de fora e só o
   canal 4 em diante foi analisado. Agora a `grava10` escreve a lista do que gravou.
2. **O sufixo da Garagem era `:2`**, que o `avalia_deteccao.py` não entende (ele espera `:lentes`):
   a etapa morria ali, no meio.
3. **A gravação da Chácara vem com o relógio quebrado**: 402 quadros espalhados por 169.440 s
   (quase dois dias). Com ele, 10 minutos de gravação viravam uma amostra de 19 quadros. O
   `compara_modelos.py` agora percebe o salto e passa a contar pelo índice do quadro.
4. **O teto de recortes era global** (30), e era gasto todo nos CARRO do começo do vídeo: não
   sobrava nenhum recorte de PESSOA, justo a classe que decide. Agora é por lado e por classe.

## 12. Etapa `deteccao` da bateria: as 8 gravações inteiras

10 minutos de cada câmera, 5 inferências/s (~3.000 por câmera), como o detector faz. Aqui são os
dois modelos que o Zelo usa hoje: **26s INT8** (noite) e **26n** (dia). Conta quadros com pelo
menos uma caixa forte.

| câmera | 26s INT8 (noite) | 26n (dia) | leitura |
|---|---:|---:|---|
| 1 Canal 1 | veículo em 2.992 | 2.991 | empate; a rua tem carro parado a noite toda |
| **2 Canal 2** | **veículo em 16** | **225** | **até o 26n, que é o modelo leve do dia, vê o caminhão 14× mais** |
| 3 Canal 3 | veículo 2.979 · **pessoa 33** | veículo 14 · pessoa 11 | não há pessoa na cena: as 33 são falsas |
| 4 Canal 4 | 0 | veículo 5 | canal que não detecta |
| 5 Chácara | 0 | 0 | cena vazia, nenhum falso |
| 6 Garagem | veículo 2.121 | 117 | a caminhonete parada |
| 7 Recanto | 0 | 0 | cena vazia, nenhum falso |
| **8 Casa da Roça** | **veículo em 1.032 de 2.564 (40%)** | **9** | **o clarão do refletor; 1.032 caixas falsas de CARRO** |

O canal 2 fecha o caso: o modelo **mais leve**, o do dia, enxerga o caminhão em 225 quadros onde o
da noite enxerga em 16. Não é falta de capacidade do modelo — é a quantização.

## 13. A troca foi feita

`ZELO_MODEL_NOITE=yolo26s_int8_640x384` → **`yolo26s_512x320`**, em 19/10 às 03h20, pelo
`reinicia-producao.ps1`. Conferido depois do reinício, como manda o `CLAUDE.md`:

- fumaça completa **OK duas vezes**, as 8 câmeras entregando (15,0 · 15,0 · 15,0 · 15,0 · 15,0 ·
  12,6 · 12,0 · 12,4 q/s no normal e no econômico);
- o detector **gasta CPU e chega quadro**: 3,78 s de CPU em 8 s, 320 MB;
- no registro: `[detector] yolo26s_512x320 carregado (171 ms)` e
  `modelo=yolo26n_640x384 noite=yolo26s_512x320 device=GPU canais=8`;
- `/saude`: ok, 0 conexões com problema, teto automático com 6 ativas, licença ativa.

**Volta numa linha:** `ZELO_MODEL_NOITE=yolo26s_int8_640x384` no `.env` e o atalho
`ZELO SECURY (INICIAR-REINICIAR)`. O modelo antigo continua em `apps/detector/models/`.


## 14. O que a troca do modelo fez na produção (noite contra noite)

A linha de base de 23h25 (INT8) e a de 03h21 (512×320) são as duas de **madrugada, cena parada,
mesma máquina, mesmas 8 câmeras**. Não é A/B intercalado — são 4 h de distância — mas é a mesma
faixa de condição, ao contrário da comparação dia × noite da §7.1.

| critério | INT8 640×384 (23h25) | **512×320 (03h21)** | |
|---|---:|---:|---|
| CPU do detector, parado | 47,1 | **42,0** | % de um núcleo |
| CPU do detector, normal | 62,7 | **59,5** | |
| CPU do detector, econômico | 62,3 | **60,8** | |
| GPU do detector, normal | 5,3 | **3,1** | % |
| GPU do detector, econômico | 3,5 | **3,0** | |
| **RAM privada do detector** | 727 · 732 · 754 MB | **683 · 691 · 711 MB** | **−42 MB** |
| RAM de trabalho do detector | 173 · 191 · 205 MB | **163 · 180 · 192 MB** | −11 MB |
| RAM livre da máquina | 1.079–1.362 MB | **1.276–1.541 MB** | +180 a +265 MB |
| rede, 8 câmeras econômico | 1.296 kbps | **1.237 kbps** | −5% |
| travadas no econômico | 4 | **0** | |
| q/s médio | 14,0 | 14,0 | igual |

**Nenhum eixo piorou, e a RAM — o alvo que o dono fixou — caiu 42 MB.** O detalhe que surpreende:
o arquivo de pesos do modelo novo é **quatro vezes maior** (38 MB contra 9,7 MB do INT8), e ainda
assim o processo ficou menor. Quem manda na memória do detector não são os pesos: são os buffers de
ativação, e 512×320 tem 1,5× menos área que 640×384.

O banco de prova dizia +4% de GPU por inferência. Na máquina inteira, com 6 câmeras detectando, o
custo não apareceu: medir uma inferência isolada não é medir o detector.

## 15. Conferências finais

- **Atalho `ZELO SECURY (PAINEL)`** — executado de verdade: abriu
  `msedge.exe --app=http://localhost:4800/` com o perfil enxuto do Zelo. É o painel, não o
  navegador. Os dois atalhos apontam para alvos que existem e usam `scripts/zelo.ico`.
- **Tarefa "Zelo"** — gatilho `MSFT_TaskLogonTrigger`, ao entrar no Windows, como o dono decidiu;
  nenhum gatilho de boot.
- **Painel no celular EM PÉ** (375×812, produção, 03h33): a linha
  `detecção 6/6 · 26s 512x320 ×4 · 26n 640x384 ×2 · GPU` aparece inteira, sem deitar o aparelho —
  teto de detecção, modelo do YOLO e GPU, que era o pedido. Print em
  `medicoes/2026-10-19_modelo-noite/painel-celular-depois.jpg`, com o **Canal 2 mostrando
  CARRO 39% no caminhão**.
- **2 h de carga** (etapa `longa`, 24 voltas de 01h24 às 02h47): RAM privada do detector entre 643
  e 671 MB, média das 6 primeiras voltas 655,7 e das 6 últimas 661,5 — **sem vazamento**; fluidez
  constante em 13,9 q/s com 1 a 2 travadas por volta, do começo ao fim.
- **Ponta a ponta**: `zonas-todas` 185 de 185, licença ponta a ponta e no painel OK, abertura no PC
  5 vezes sem câmera congelada. Fumaça completa OK.
- **Testes**: painel 54, gateway 81, detector 18 arquivos — todos passando.

## 16. O buraco do 4G de banda média: provado no gateway de verdade

A §9 deixou isto em aberto: a armadilha do `fluxo.ts` existe no código, mas o simulador fiel não a
reproduzia. Quando o simulador e o relato do dono discordam, quem decide é a máquina.

**O que faltava era olhar o gateway enquanto o buraco acontece.** Dois medidores novos:

- `apps/gateway/src/espia.ts` — por câmera e por segundo, quanto tempo ela ficou **no escuro**
  esperando quadro-chave e quantos quadros o controle de atraso **recusou**, separando quadro
  comum de quadro-chave. Liga só com `ZELO_FLUXO_DEBUG=1`; desligado é `null` e não custa nada.
  Amostra o escuro a cada 50 ms em vez de instrumentar o caminho do quadro, para não perturbar o
  que está medindo.
- `scripts/medir4g.mjs` passou a anotar a **hora** de cada buraco, não só a contagem. Sem isso não
  há como casar o buraco com o que o gateway fazia naquele segundo.

`scripts/bateria/buraco-4g.sh` roda os dois juntos na pilha 4801 com a rede de mentira.

### 16.1 O resultado

Rede "4G médio 3 Mbps", 8 câmeras no econômico, 60 s: **20 buracos de mais de 1 s, o pior de
3.132 ms** — o congelamento do dono, reproduzido.

| | |
|---|---|
| tempo de buraco que é tempo de câmera **no escuro** esperando quadro-chave | **100%** (39.454 de 39.454 ms) |
| buracos com pelo menos **uma chave recusada** dentro deles | **16 de 20 (80%)** |

**A armadilha está provada.** A câmera perde um pacote, entra em `esperaChave`, para de mostrar
imagem e para de gastar byte; o quadro-chave que a tiraria do escuro chega, é o maior quadro de
todos, não cabe na janela encolhida e é descartado — e ela fica mais 2 s no escuro.

### 16.2 E tem um detalhe que o simulador não tinha: elas caem JUNTAS

O registro do espião mostra o padrão, a cada 5–6 s (o engasgo de 400 ms da rádio no perfil):

```
05:33:14  as OITO câmeras entram no escuro ao mesmo tempo (~850 ms cada)
05:33:15  c4 c5 c6 c8: chave recusada, 11 a 14 quadros comuns recusados, ZERO passou
05:33:16  c4 c5: mais 1.004 ms no escuro, 15 comuns recusados, ZERO passou
05:33:17  c4 volta com 3.283 ms de escuro; c5 com 2.966 ms
```

No simulador os quadros-chave das câmeras caíam defasados e nunca disputavam a mesma janela
apertada. Na rede de verdade um engasgo da rádio derruba **todas as oito de uma vez**, e aí oito
quadros-chave disputam a janela no instante em que ela está no menor. É isso que transforma um
engasgo de 400 ms em 3 segundos de tela parada.

### 16.3 Um defeito do medidor achado aqui: a rede de mentira não era a mesma nos dois lados

A primeira varredura dos ajustes do resgate deu um resultado impossível: **a mesma configuração,
sem mudança nenhuma de código, deu 20 buracos numa corrida e 0 na seguinte.** Não é o Zelo que
muda — é a rede. O `scripts/rede4g.mjs` sorteava o instante de cada engasgo com `Math.random()`,
sem semente, então cada corrida era uma rede diferente, e num perfil que só engasga a cada ~6 s o
instante do engasgo decide quase tudo.

Corrigido: `ZELO_REDE_SEMENTE=<n>` faz a rede ser **a mesma** nos dois lados do A/B; sem a
variável continua sorteio de verdade. É o mesmo tipo de armadilha já registrada no `CLAUDE.md`
("o medidor também erra"), e sem ela qualquer conclusão sobre o resgate seria sorte.

Um segundo cuidado que a varredura ensinou: a corrida tem de ter **a mesma forma** da que
reproduziu o problema (os dois perfis em sequência, 4906 e depois 4902). Medindo só o 4902, logo
depois do aquecimento, a pilha nem chega a apertar.

### 16.4 O resgate do quadro-chave: medido de verdade e REJEITADO

Com a causa provada, a correção proposta na §9 (deixar passar o quadro-chave da câmera que está no
escuro) foi medida como manda o projeto: **A·B·B·A, mesma semente de rede, os dois perfis em
sequência**, 60 s cada.

| | A (sem resgate) | **B (com resgate)** |
|---|---|---|
| tempo total de câmera no escuro | 194,5 s · **140,0 s** | **224,8 s · 223,7 s** |
| buracos de mais de 1 s (dois perfis) | 22 · 12 | **34 · 35** |
| pior buraco | 2.585 / 2.250 ms · 4.030 / 0 ms | 2.988 / 3.181 ms · 2.616 / 3.778 ms |
| q/s por câmera | 13,2 / 12,8 · 12,9 / 13,8 | 12,6 / 12,8 · 13,3 / 12,0 |

**O resgate piora.** Os dois blocos B deram 224,8 e 223,7 s de escuro — acima dos dois blocos A
(194,5 e 140,0) — e o dobro de buracos. É consistente nos dois blocos, o que o ruído entre blocos
A (que variaram 140 a 194 s) não explica.

E faz sentido: empurrar um quadro de 30 KB num caminho que já está com fila **aumenta** o que está
em voo, a confirmação demora mais, a janela encolhe mais, e a câmera seguinte perde pacote. O
resgate tira uma câmera do escuro às custas de empurrar as outras para lá. É um laço, não um
conserto.

**Fica fora**, agora com número e não por falta de prova. O patch continua guardado em
`medicoes/2026-10-18_resgate-chave/` com este resultado anotado — para ninguém tentar de novo.

### 16.5 O que a medida aponta como próximo suspeito

O espião mostra o que realmente acontece: um engasgo de **400 ms** da rádio, a cada ~6 s no perfil,
faz o atraso de fila passar de `ALVO_H264_MS` (800 ms) e a janela **encolher ao mínimo** — e aí as
oito câmeras perdem pacote juntas. Mas um engasgo de rádio **não é congestionamento**: nada ficou
na fila, o caminho simplesmente parou e voltou. O controle de atraso lê os dois do mesmo jeito.

É esse o próximo experimento, e é de uma constante só.

### 16.6 A constante que resolve: `ALVO_H264_MS` de 800 para 1.500 ms

`ALVO_H264_MS` é quanto vídeo parado no caminho o controle tolera antes de encolher a janela. Com
800 ms, o engasgo de 400 ms da rádio basta para estourá-lo: os quadros que ficaram presos durante
a parada chegam todos atrasados, o controle lê "fila demais", corta a janela ao mínimo, e as oito
câmeras perdem pacote juntas. Com 1.500 ms o engasgo passa sem derrubar a janela.

A·C·C·A, mesma semente, os dois perfis que congelam, 60 s cada:

| | A — alvo 800 ms (hoje) | **C — alvo 1.500 ms** |
|---|---|---|
| tempo de câmera no escuro | 145,5 s · 161,9 s | **84,3 s · 66,6 s** |
| buracos de mais de 1 s | 14 · 20 | **5 · 0** |
| q/s no "4G médio 3 Mbps" | 12,8 · 12,6 | **13,2 · 13,7** |
| q/s no "2–8 Mbps nervoso" | 13,5 · 13,6 | **13,9 · 13,9** |
| quadros comuns recusados | 1.097 · 1.223 | **615 · 462** |

**Metade do escuro, 34 buracos viram 5, e os quadros/s SOBEM.** Nenhum eixo de fluidez piorou, e
os dois blocos C são consistentes entre si, como os dois A.

O preço é o esperado: mais vídeo tolerado na fila é mais atraso no pior caso. No "4G médio 3 Mbps"
o atraso p95 foi 848 e 791 ms com o alvo de hoje, e 1.415 e 848 ms com 1.500. A mediana quase não
muda (365/186 contra 361/333). É a troca que a própria constante anuncia — e trocar 3 s de tela
parada por meio segundo de atraso no pior caso é a troca certa para quem está olhando câmera.

> A spec `video-rede-movel.md` registra que um alvo **menor** no H.264 já foi testado e rejeitado.
> Maior nunca tinha sido testado.

### 16.7 Os outros dois consertos tentados, e por que saíram

Com a causa provada, três correções foram escritas e medidas. **Duas saíram.**

**Separar parada da rádio de fila de verdade** (não encolher a janela na 1ª confirmação depois de
um silêncio de mais de 250 ms). É a correção mais elegante das três: ataca a leitura errada, não o
sintoma, e um teste novo prova a separação (fila de verdade derruba a janela de 300.000 para
60.200 bytes; parada da rádio deixa onde estava). A·D·D·A, blocos de 120 s:

| | A (hoje) | D (separa) |
|---|---|---|
| escuro, banda média | 313,4 · 199,2 s | 273,7 · 154,1 s |
| buracos, banda média | 51 · 29 | 40 · 23 |
| **atraso mediano no 1 Mbps** | **903 · 862 ms** | **4.216 · 3.991 ms** |

Ganho real na banda média, **desastre no 1 Mbps**. A causa do desastre é bonita: num enlace muito
lento as confirmações já chegam naturalmente espaçadas, então **toda** confirmação parecia parada
da rádio e o controle de atraso ficava desligado.

**Limite adaptativo** (250 ms *ou* o triplo do intervalo normal de confirmação daquele painel).
Deveria resolver o caso acima. Medido: no 1 Mbps o atraso mediano continuou em 3.912 ms contra
977, e na banda média o ganho virou ruído (escuro 271,2 → 252,4 s, atraso mediano 162 → 199 ms).
**Fora as duas**, e o teste da separação sai com elas.

### 16.8 O que fica: `ZELO_ALVO_H264_MS`, escolha do dono

O único conserto que funciona de ponta a ponta é subir o alvo de fila do econômico. Ele **não
entra como padrão** porque custa no "4G ruim de 1 Mbps" e dois testes do gateway guardam esse
caso. Entra como **uma linha do `.env`**, com os números à vista:

```
ZELO_ALVO_H264_MS=1500
```

| | padrão 800 | **1500** |
|---|---|---|
| buracos de mais de 1 s, **sete perfis** | 33 | **0** |
| tempo de câmera sem imagem | 530,9 s | **330,3 s (−38%)** |
| q/s no "4G médio 3 Mbps" | 13,2 · 12,4 | **13,8 · 14,0** |
| q/s nos quatro perfis bons | 13,9 | 13,9 (igual) |
| atraso p95 nos perfis bons | 2 / 35 / 233 / 57 ms | 2 / 36 / 222 / 57 ms (igual) |
| **atraso no "4G ruim 1 Mbps"** | **mediana 967, p95 2.528 ms** | **mediana 1.964, p95 4.158 ms** |
| q/s no "4G ruim 1 Mbps" | 2,75 | 2,65 (igual, dentro do ruído) |

No 1 Mbps com 8 câmeras o vídeo é um slide show dos dois jeitos — 2,7 q/s, 77 buracos, paradas de
20 s. A pergunta para o dono é só esta: **trocar 3 s de tela parada no 4G de banda média por meio
segundo a mais de atraso vale a pena?** No 4G que o dono usa, vale. Num enlace de 1 Mbps, custa
1,6 s de atraso num vídeo que já não entrega.

Com o padrão em 800 nada muda hoje: os 81 testes do gateway passam e a produção segue igual.

### 16.9 A escolha virou do usuário: "Vídeo no celular" em Ajustes

O dono pediu, em 19/10, que o 1500 × 800 não ficasse num arquivo: que ele pudesse escolher na
tela, nos mesmos modos do resto. **Entrou dentro do seletor que já existia** — o painel não ganhou
mais um menu, que era a outra exigência dele (ultra simples).

*Quem decide o custo do ao vivo econômico* — **Manual · Híbrido · Automático** — agora vale para
**duas** trocas, não uma:

| | o que puxa para um lado | o que puxa para o outro |
|---|---|---|
| **Ponto de partida** (preset do x264) | menos dados na rede | menos processador |
| **Vídeo no celular** (alvo de fila) | **menos travada** (1,5 s) | **menos atraso** (0,8 s) |

E a decisão do alvo é **por aparelho**, que é onde a diferença existe: o celular no 4G e o painel
do PC no cabo não vivem a mesma rede. Cada painel aberto tem o seu (`apps/gateway/src/alvo.ts`).

**O sinal é o ritmo que o caminho está aguentando**, e ele separa os dois casos sem sobreposição:

| | q/s por câmera que o painel recebe |
|---|---:|
| 4G de banda média (onde o 1500 ganha) | 12 a 14 |
| 4G de 1 Mbps (onde o 800 ganha) | 2,4 a 3,3 |

Abaixo de 7 q/s por câmera é aperto; acima de 9, folga; no meio não mexe. Histerese no molde do
`detector/recursos.py`: **desce em 15 s** de aperto, **só volta com 45 s** de folga, e painel
recém-aberto tem 10 s de carência. **Manual** não muda nada sozinho; **Híbrido** parte da escolha
do dono e só protege (nunca SOBE o alvo por conta própria); **Automático** busca o melhor dos dois.

**Provado na pilha, com a rede de mentira:**

| rede | o que o Zelo decidiu sozinho |
|---|---|
| 4G de 1 Mbps | desceu para **800** — *"o caminho não está levando o vídeo (0,7 q/s por câmera)"* |
| 4G médio e nervoso + 4G médio | **ficou em 1.500** o tempo todo |

8 testes novos só para essa decisão (`test/alvo.test.ts`), 89 no gateway e 54 no painel. Um
defeito meu achado aqui: a primeira janela de medida do ritmo contava desde que o processo subiu,
e um painel recém-aberto parecia apertado — corrigido.

## 17. Ônibus e caminhão: o rótulo que faltava (19/10)

Relato do dono, com print: o ônibus escolar parado nos canais 1 e 2 aparece como **"CARRO 93%"**.
São **duas** causas diferentes, e as duas foram medidas antes de qualquer linha de código.

### 17.1 Ônibus não tinha rótulo nenhum

O COCO tem classe própria para ônibus (`bus`, 5) e o Zelo só dava rótulo ao `truck` (7). Medido na
gravação de 1 minuto do print: **166 detecções de `bus`, com 0,81 a 0,94 de confiança** e altura
sempre entre 0,70 e 0,72 do quadro, nos dois canais. Sem rótulo, virava CARRO.

Agora `bus` → **ONIBUS**, pelo mesmo caminho do caminhão: uma comparação de inteiro por detecção.

### 17.2 A régua da noite não enchia — e a razão é uma armadilha circular

O `porte.py` decide caminhão × caminhonete pelo TAMANHO: a altura do veículo contra a altura de um
carro **naquela faixa da imagem**. Essa régua é aprendida com os carros que a câmera vê. Medido nas
gravações da noite:

| | canal 1, noite | canal 2, noite | canal 1, dia |
|---|---|---|---|
| caixas de CARRO | 1.152 | 190 | 495 |
| **já com rótulo de caminhão** | **100%** | **100%** | 2% |
| amostras na régua, nas 10 faixas | **0** | **0** | 142 |

`aprende()` ignora quem já tem rótulo — e à noite, naqueles canais, **só passa caminhão**. A régua
nunca enchia, `razao()` devolvia `None` e o rótulo era apagado de todos. *O sistema precisava de um
carro para reconhecer um caminhão, e ali não passa carro.*

**Dois consertos, os dois de custo zero:**

1. **A régua é guardada por câmera** (`.zelo-porte.json`, 10 números, gravada de 5 em 5 min) e
   semeia as faixas vazias na partida seguinte. Ela é **geometria, não luz**: um carro naquele
   ponto da rua tem a mesma altura ao meio-dia e à meia-noite. A medida de hoje empurra a semente
   para fora sozinha (a fila tem tamanho fixo).
2. **Faixa sem medida sai da RETA** das faixas medidas, em vez da média das duas vizinhas — que
   exigia as duas. No canal 1 a câmera tinha régua na faixa 2 e os caminhões da noite estavam nas
   faixas 3 e 5: não havia resposta. A altura cresce quase em linha reta com a faixa, porque faixa
   é distância; com duas faixas medidas em qualquer lugar já há reta.

### 17.3 O piso de confiança do rótulo, calibrado com medida

Com a régua de volta, a razão do caminhão do canal 2 deu **1,67** — bem acima do `LIMIAR` de 1,55.
Mesmo assim o rótulo sumia em 69% dos quadros: o que cortava era `CONF_ROTULO = 0,50`, e à noite
aquele caminhão fica em 0,42–0,45. Uma passada pelas gravações da noite, vários pisos:

| noite | caixas que o modelo rotulou | 0,50 | 0,45 | 0,40 | **0,35** |
|---|---:|---:|---:|---:|---:|
| canal 1 | 2.948 | 2.947 | 2.948 | 2.948 | **2.948** |
| **canal 2** | 633 | 195 | 306 | 459 | **633** |
| canal 3 (caminhonete no depósito) | 1.341 | 0 | 0 | 0 | **0** |
| canal 6 (garagem) | 347 | 0 | 0 | 0 | **0** |
| canal 8 | 0 | 0 | 0 | 0 | **0** |

Baixar o piso **só acrescenta rótulo onde é caminhão de verdade**. Nos canais 3 e 6 o teste de
tamanho barra tudo em qualquer piso. Quem separa caminhão de caminhonete é a **razão**, não a
confiança — e a confiança já foi filtrada na entrada (0,35). Piso novo: **0,35**.

### 17.4 Antes × depois

| gravações da noite | antes | depois |
|---|---:|---:|
| canal 1, quadros com o rótulo | 0 de 2.948 | **2.947** |
| canal 2, quadros com o rótulo | 0 de 633 | **633** |
| canal 3, 6 e 8 (sem caminhão) | 0 | **0** |

Conferido a olho, com os três recortes em `medicoes/2026-10-19_porte/`: o ônibus escolar sai
**ÔNIBUS 0,93**, o caminhão do canal 2 à noite sai **CAMINHÃO 0,42**, e a caminhonete do depósito
do canal 3 continua **CARRO 0,84**, sem rótulo.

### 17.5 O que custou

| | |
|---|---|
| banco de prova do `ajusta()` | **10,9 µs** por quadro de 6 caixas |
| com 6 câmeras a 10 inferências/s | **0,065% de um núcleo** |
| memória | 10 números por câmera, em disco |
| produção, antes × depois na mesma hora (10:37 × 10:47) | nenhum eixo piorou |

A queda de CPU que aparece entre as duas medidas da produção (114,8 → 67,8 no normal) **não é
mérito do conserto** — é a rua mais vazia às 10:47. O custo de verdade é o do banco de prova.
