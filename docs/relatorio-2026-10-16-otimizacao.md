# Relatório 16/10/2026 — otimização no PC do Zelo

Branch `etapa_final`. Pedido: `docs/prompt-otimizacao.md` (Fases 0, A, 1–4) rodado no PC das câmeras.
Ponto de volta: tag `backup/2026-10-16-antes-otimizacao` (= `61f3c09`, o código que estava na produção às
08:39). Windows: estado anterior em `medicoes/2026-10-16_windows-antes/` (fora do git).

## 0. Código da sessão na nuvem → produção (zona por toque, som do push, diagnóstico)

O pull trouxe `b5f6bca` (zona por toque), `25ed512` (push de zona só mudo se o painel tocar),
`e9664c7` (diagnóstico `[diag]`). Antes de subir, **zona por toque × pelos pés** com o `Canal` do runtime
sobre as gravações (relógio do vídeo, zonas e "ignorar" da produção + uma zona de teste por câmera;
código `31c5998` × HEAD, cada um num processo; ~136 min de vídeo dos canais 3, 4, 5 e 6):

| | pelos pés (antes) | por toque (agora) |
|---|---|---|
| alertas nas zonas da produção | 20 | 23 (+3) |
| dos casados, mais cedo | — | 3 saem 2,2–3,7 s antes; 12 iguais; 2 depois (≤ 0,4 s) |
| alertas nas zonas de teste | 15 | 21 |
| avisos comuns ("entrou") | 95 | 97 |
| inferências (6 gravações com zona) | 5.924 | 5.902 (−0,4%) |
| falsos alarmes novos (fotos a olho) | — | **0**: as 8 fotos só do novo são pessoas de verdade |

Testes: painel 28/28, gateway 81/81, detector 15/15. Produção reiniciada com `reinicia-producao.ps1`
(fumaça leve OK; produção: 8 câmeras 11,9–15,1 q/s, detector 8,2 s de CPU em 8 s).

**Achado e corrigido:** `pilha9.mjs` (e a fumaça, que a usa) herdava do `.env` o endereço e a instalação
da licença de produção; com a chave pública compilada, a pilha consultava a licença real. Agora a pilha
fica com a licença desligada, salvo licença de teste em `PILHA_LICENCA_URL/_INSTALACAO/_CHAVE` (recusa
endereço sem chave de teste).

## Fase 0 — licença na máquina real

`/saude` da produção: `licenca.estado = "ativa"`, nada suspenso (licença `l_pDQwNYXQdDIX`, até
16/11/2026 23:59). Ajustes → Licença no painel do PC e do celular: **NÃO CONFERIDO** (falta você olhar).

**A/B intercalado na pilha 4801** (`scripts/bateria/ab-licenca-pilha.mjs`; licença de TESTE, chave criada
numa pasta temporária, "GitHub Pages" de mentira; `CENARIO=real8`, vídeo das 8 câmeras, detecção só na
Garagem porque a pilha inteira não cabe ao lado da produção com ~600 MB livres; 4 rodadas por lado,
ordem alternada, 45 s de medida após 20 s de aquecimento):

| | desligada | ligada | diferença |
|---|---|---|---|
| partida até "no ar" (s) | 4,8 [4,7–5,9] | 4,8 [4,7–6,1] | 0 |
| CPU gateway (% de 1 núcleo) | 7,9 [7,8–8,7] | 8,9 [7,6–9,5] | +1,0 (pares: −0,5, +1,2, +0,8, +1,0) |
| RAM gateway (MB) | 56 [55–60] | 59 [57–62] | +3 |
| CPU detector | 60,7 [52–65] | 59,6 [57–67] | −1,1 |
| q/s por câmera | 15 ×5, 12 ×3 | idem | 0 |
| travadas (chegada / pintura) | 2 / 2 | 2 / 2 | 0 |

Como a CPU do gateway ficou ambígua, A/B do **gateway sozinho** (`ab-licenca.mjs`, detector falso, 8 câmeras,
6 rodadas por lado; o medidor `gateway-carga.mjs` lia `/proc` e foi adaptado ao Windows):
CPU 4,07 [3,22–4,83] × 3,71 [3,44–4,62] (−0,36, ruído); RAM mediana 62,7 × 64,4 MB (**+1,7 MB**, faixas
quase separadas); q/s e atraso iguais. No caminho de cada quadro não há nada da licença (só `permite()` ao
pedir vídeo). **Conclusão: dentro do ruído, salvo ~2–3 MB de RAM do gateway (limite 70 MB; produção 59 MB).**

## Fase A — linha de base real (produção, 16/10 10:33–10:48)

`scripts/bateria/base-producao.mjs`: 3 rodadas intercaladas × (parado, 8 ao vivo normal, 8 ao vivo
econômico), 60 s cada, medidor = um painel a mais nesta máquina. Dados: `medicoes/2026-10-16_1033_base/`.
Condição: um Chrome nesta máquina assistia às 8 câmeras o tempo todo, então "parado" = uso real sem o medidor.

| | parado | normal | econômico |
|---|---|---|---|
| CPU detector (% de 1 núcleo) | 116 [115–141] | 134 [111–153] | 135 [133–164] |
| RAM detector (WS / privada, MB) | 141 / 690 | 151 / 701 | 156 / 707 |
| CPU / RAM gateway | 5,1% / 38 MB | 7,8% / 34 MB | 10,1% / 39 MB |
| GPU do detector | 11% | 17% | 9% |
| RAM livre da máquina | 724 MB | 648 MB | 640 MB |

Por câmera (medianas de 3 × 60 s; travadas = intervalo > 200 ms, somadas nas 3 rodadas; atraso = dentro
desta máquina, do detector ao medidor):

| câm. | q/s normal | travadas normal (chegada/pintura) | pior buraco | kbps normal | q/s econ. | travadas econ. | kbps econ. |
|---|---|---|---|---|---|---|---|
| 1 | 15,0 | 0 / 0 | 199 ms | 2.188 | 15,0 | 2 / 0 | 180 |
| 2 | 15,0 | 0 / 0 | 189 ms | 2.403 | 15,0 | 1 / 0 | 175 |
| 3 | 15,0 | 0 / 0 | 194 ms | 2.629 | 15,0 | 0 / 0 | 176 |
| 4 | 15,0 | 1 / 0 | 202 ms | 3.348 | 15,0 | 1 / 0 | 176 |
| 5 Chácara | 15,0 | 4 / 4 | 301 ms | 2.200 | 15,0 | 3 / 1 | 250 |
| 6 Garagem | 12,5 | **33 / 15** | 468 ms | 3.865 | 12,5 | **27 / 11** | 179 |
| 7 Recanto | 12,0 | 8 / 7 | 828 ms | 1.792 | 12,0 | 6 / 1 | 61 |
| 8 Casa da Roça | 12,5 | 1 / 0 | 252 ms | 3.859 | 12,5 | 6 / 5 | 225 |

Atraso detector → painel nesta máquina: p50 3–5 ms (normal), 0–1 ms (econômico).
**Garagem:** traço quadro a quadro (60 s): o relógio da câmera anda certinho (83 ms, nenhum quadro
perdido) e 8 quadros chegam 200–232 ms depois do anterior — atraso no caminho até a câmera (escritório,
Tailscale), não no Zelo. Mesmo padrão de 15/10.

**Quedas** (`scripts/quedas.mjs`, 60 min, 10:33–11:33): 0 em 7 câmeras; Chácara 4 quedas, 7,8 s fora, a
maior de 2,8 s.

Não medido ainda nesta rodada: inferência por câmera e fila (`ZELO_PERFIL`), push detecção → aceito
(`lat.py`), celular (rede4g/medir4g), iPhone de verdade.

## Fase 1 — esta máquina (Windows), com sua aprovação

Antes (60 s, % de 1 núcleo): Explorer 15,9% (21,9% depois de reiniciado; média de 16% em 44 h ligado,
sem pasta aberta), BixbySystray 4,9%, OneDrive 4,4% + 81 MB, Copilot 76 MB parado, Intel Graphics
Software 2,4%. Já bons: plano "Melhor desempenho" na tomada, driver Iris Xe 32.0.101.7092, tarefa "Zelo"
em prioridade normal (4).

| mudança | como desfazer |
|---|---|
| Explorer reiniciado (diagnóstico: não era acúmulo) | nada a desfazer |
| Bixby fora da inicialização (`StartBixbySysTray` State 2 → 1) e fechado | Configurações → Apps → Inicialização → Bixby, ou importar `hkcu-uwp-startup.reg` |
| Copilot fechado (não tinha item de inicialização; abre pela tecla/atalho) | abrir o Copilot |
| OneDrive fechado, fora da inicialização (`StartupApproved\Run\OneDrive` = 03) e tarefa "OneDrive Startup Task" desabilitada | abrir o OneDrive; Inicialização → OneDrive; `Enable-ScheduledTask "OneDrive Startup Task-S-1-5-21-…"` |
| Edge (`MicrosoftEdgeAutoLaunch_…`) e Firefox (`Mozilla-Firefox-…`) fora da inicialização | Configurações → Apps → Inicialização, ou importar `hkcu-startupapproved.reg` |

Depois (60 s): **Explorer 0,3%**, Bixby e Copilot fora, OneDrive 1,2% (sobra o serviço
`OneDrive.Sync.Service`, não mexido). **≈ 24% de um núcleo e ~150 MB livres** fora do Zelo.
**Causa do Explorer:** o OneDrive — a Área de Trabalho está dentro do OneDrive e o `monitor-rede` grava
nela a cada ciclo; o ícone de sincronização roda dentro do Explorer. Atenção: com o OneDrive fechado, a
Área de Trabalho deixa de ir para a nuvem.

O maior consumidor fora do Zelo continua o app do Claude (1,5–1,7 GB, 1,5–2 núcleos enquanto trabalha):
fechar quando não estiver em uso.

## Fase 2 — Zelo no PC

### Painel: JPEG pelo ImageDecoder — **rejeitado**

Perfil no Edge desta máquina (8 câmeras × 15 q/s, detector falso): montar o `Blob` de cada quadro custa
95–107 ms/s de script (o dobro do `createImageBitmap`, 43–49). Microbenchmark (6 rodadas intercaladas):
`ImageDecoder` 241 → 125 ms/s de CPU da página. Mas no painel inteiro, medindo **todos** os processos do
Edge (5 rodadas intercaladas, `painel-cpu.mjs --painel`, build A = produção × build B):

| | A: Blob (produção) | B: ImageDecoder |
|---|---|---|
| CPU da página (ms/s) | 294 [252–320] | 193 [175–231] |
| CPU do Edge inteiro (% de 1 núcleo) | 119,5 [100,6–126,7] | 123,6 [105,1–127,7] |
| RAM privada do Edge | 291–301 MB | 639–1.269 MB |

O trabalho só muda de processo e a memória explode. Desfeito; anotado nos rejeitados do orçamento.
Ficaram os medidores: `painel-cpu.mjs` mede a CPU e a RAM de todos os processos do navegador e aceita
`--painel <pasta>` (o gateway serve outro build com `ZELO_PAINEL_DIR`, só para teste).
Fontes consultadas: [Castaño, Image Loading on the Web (2026)](https://www.ludicon.com/castano/blog/2026/05/image-loading-on-the-web/),
[Skia: ImageDecoder](https://skia.googlesource.com/skia/+/chrome/m102/modules/canvaskit/future_apis/ImageDecoder.md),
[MDN: ImageDecoder](https://www-igm.univ-mlv.fr/~forax/MDN/developer.mozilla.org/en-US/docs/Web/API/ImageDecoder.html).

## Som do alerta no iPhone e no Android (relatos do usuário, 12:30–14:53)

Sintomas: o push tocava, mas no painel o "testar" e o alerta de zona ficavam mudos até fechar e abrir o
app; abrindo pelo push, o 1º som não saía e depois saía dobrado; com campainha e invasão juntas um som
abaixava o outro. Causas achadas pelo registro `[som]` (novo: o painel conta ao gateway o estado do áudio
a cada toque e alerta e se o relógio do áudio andou depois de tocar):

| causa | conserto | commit |
|---|---|---|
| WebKit 283419: depois de outro áudio (a própria notificação) o WebAudio fica "running" e mudo | contexto "suspeito" recriado no toque; "testar" sempre recria | `dc7f48d` |
| tocar no push RECARREGAVA o painel (`sw.js` fazia `navigate`): áudio destravado perdido | o push traz a janela e manda "abrir" | `f4968ba` |
| áudio destravado no `pointerdown`, que no toque não dá ativação ao navegador | `touchend`/`click`/`keydown` | `248a087` |
| app em segundo plano: o iPhone só religa o WebAudio com toque na página | elemento `<audio>` liberado no 1º toque da sessão (WAV gerado no painel) toca sem toque | `97e416b`, `0f81a68` |
| abrir pelo push com o app fechado: o alerta já tinha passado | evento de zona de até 2 min vira o alerta da tela; 1º toque em qualquer lugar toca | `2738fe5` |
| dois caminhos tocando o mesmo som; dois sons juntos | um alerta tocando não recomeça; um elemento por som; **um depois do outro** (escolha do usuário) | `806cf9e`, `98f2ba9` |
| botão "tocar som" | tirado (pedido do usuário) | `c165d3a` |

**Teste com o usuário, um push por vez** (zonas reais pausadas 14:34–14:53 e religadas como estavam):

| situação | resultado |
|---|---|
| app em segundo plano: campainha | tocou sozinha ao abrir o push (2 de 2) |
| app em segundo plano: invasão | sirene sozinha ao abrir (1 de 1) |
| campainha + invasão juntas | uma depois da outra, volume cheio (PC e celular) |
| app FECHADO | toca no 1º toque na tela (regra do Safari: página recém-aberta não toca antes de um toque) |

Testes do painel 28 → 40 (som 13 casos, service worker 6). Android: o mesmo código no Chrome (mesma regra de
ativação; depois do 1º toque o Chrome deixa religar sem toque). Para tocar sozinho com o app fechado só um
app nativo com som próprio na notificação (não feito).

## Caixa atrasada em veículo rápido (relato do usuário com prints, 12:23)

Causa medida: a caixa é a da última inferência (5/s) pintada sobre quadros mais novos. A ~30 km/h o carro
anda 20–30% do quadro nesse tempo. O zoom não guardava caixa velha: os "fantasmas" vistos a olho eram gente
minúscula que pisca no fundo, motos estacionadas na borda e o próprio atraso. O principal e o substream do
DVR chegam com **+60 ms** de diferença (`grava_dois_streams.py` + `avalia_dois_streams.py`: a tela mostra o
que o principal mostrou 60 ms antes), o que não explica o atraso.

Medidor: `scripts/bateria/avalia_caixa_canal.py` (o `Canal` do runtime sobre 10 min gravados de cada canal;
verdade = inferência em cada quadro exibido; "perdeu o enquadramento" = IoU < 0,5 com veículo andando).

| canal 1 / canal 2 (atraso 40 ms) | perdeu o enquadramento | inferências |
|---|---|---|
| antes (caixa parada até a próxima inferência) | 45% / 35% | 1× |
| caixa que anda (`ZELO_CAIXA_ANDA`, vx/vy + `bts`, até 0,4 s) | 13% / 15% | 1× |
| + 10 det/s com veículo andando (`ZELO_DETECT_RAPIDO=1,2`) | **7,8% / 7,1%** | +50–62% nessas duas câmeras |

Com 120 ms de atraso (máquina carregada), só a caixa que anda: 66% → 23% e 58% → 26%. Na produção, idade da
caixa com veículo andando p50 134 → 100 ms. Velocidade acima de 2 quadros/s é descartada (casamento com
outro objeto, visto uma vez na produção: 4,48). O ritmo rápido trava sozinho com inferência média > 60 ms.
Desligar: `ZELO_CAIXA_ANDA=0`, tirar `ZELO_DETECT_RAPIDO` do `.env` (backup `.env.backup-2026-10-16-rapido`).
Avisos e zonas: a velocidade não entra nas regras (a caixa anda só no painel). O ritmo rápido muda quantas
inferências as regras veem. Medido nas gravações (o `Canal` do runtime, relógio do vídeo, 20 min por canal,
avisos de pessoa e veículo ligados e zonas de teste nos dois lados; desligado × ligado, um processo cada):

| | canal 1 sem / com | canal 2 sem / com |
|---|---|---|
| inferências | 3.542 / 5.031 (+42%) | 2.166 / 3.252 (+50%) |
| alertas de zona | 26 / 27 | 24 / 26 |
| "entrou" (avisos) | 118 / 121 | 111 / 114 |

262 de 279 eventos casam (±2 s; mediana 0 s). Várias zonas alertam **6–8 s antes** com o ritmo rápido (canal 1
invasão 704,6 → 697,6 s, 765,5 → 757,6 s, 825,7 → 817,7 s; canal 2 campainha 377,7 → 371,3 s). Fotos das zonas
que só um lado deu, conferidas a olho: **todas pessoas de verdade** (motociclistas, um pedestre, um motorista
dentro do carro); o "com" deixou de pegar 2 motociclistas que passaram rápido e pegou 4 pessoas que o "sem"
não pegou. Nenhum falso novo. Fica.
**Falta você conferir no celular um carro passando.**

## Bateria da noite (20:16–22:49, pilha 4801, `scripts/bateria/noite.sh`)

A 1ª tentativa (19h) rodou **duas baterias ao mesmo tempo** (parar a tarefa daqui não matou o `bash` filho
no Windows) e foi descartada; salvo o lote e a licença, que rodaram sozinhos (`saida/noite-1/`). Refeita uma
só (`saida/noite/`). Lição: parar o roteiro pelo número do processo e conferir que só um ficou.

**DVR a 30 × 15 q/s** (`ab-dvr15.mjs`: as mesmas gravações do principal recodificadas a 30 e a 15 q/s; 4
detectando; intercalado 30·15·15·30·30·15·15·30, 60 s cada):

| | 30 q/s | 15 q/s | diferença |
|---|---|---|---|
| CPU detector, câmeras fechadas (% de 1 núcleo) | 70,6 [66–80] | 47,2 [40–59] | **−23 (−33%)** |
| CPU da máquina, fechadas | 38,2% | 34,5% | −3,7 pts |
| GPU do detector | 13,5% | 11,0% | −2,5 pts |
| CPU detector, 8 ao vivo (2 rodadas) | 124,5 | 96,6 | **−28 (−22%)** |
| CPU da máquina, 8 ao vivo | 47,8% | 41,3% | −6,5 pts |
| quadros/s na tela / travadas | 13,9 / 2 | 13,9 / 2 | igual |
| RAM | igual | igual | 0 |

Decodificar o 720p do DVR é o maior custo do detector (perfil de 15/10). Em 09/10 os 15 q/s davam só −0,6
pt; hoje, com o resto enxuto, valem um quarto de núcleo. **Decisão sua** (é mexer no DVR, e eu não mexo): no
app/NVR da Intelbras, stream principal dos canais 1–4 a 15 q/s. Custo: a confirmação rápida da zona (de 2 em 2
quadros) passa de 66 para 133 ms; a detecção (5–10/s) não muda. Desfazer: voltar a 30.

**Lote da Garagem** (2 lentes numa inferência de lote 2 × duas de lote 1; `bench_lote.py`): saídas idênticas,
CPU por par 11,9 → 6,9 ms, relógio 40,5 → 26,4 ms, mas **RAM +306 MB** (a máquina vive com 450–850 MB livres)
→ **rejeitado**.

**Som** (`zonas-som.mjs`, painel de antes A × atual B, ABBA): A 27/28 e 28/28; B 28/28 e 27/28. A única falha
nos dois lados é a mesma: a 1ª campainha do "celular" emulado sai em 552–673 ms (limite do teste 600) com a
pilha carregada. Igual.

**Ponta a ponta:** licença (pilha e painel) TUDO OK; abertura no PC 5 de 5 sem câmera congelada (imagem em
365–929 ms na 1ª, 421–726 depois). Zonas: parte A (8 câmeras × "testar" × celular/PC, interruptores, aba
Avisos) passou, salvo a 1ª campainha no celular (1,9 s: o mesmo relógio de áudio parado do headless).

**2 h de carga** (8 câmeras ao vivo, 6 detectando, quedas de câmera no meio): 13,9 q/s do começo ao fim,
1–3 travadas por minuto; RAM privada do detector 640 → 656–675 MB nos primeiros 30 min e estável depois
(sem vazamento); gateway 53–72 MB oscilando; quedas de 4, 7 e 12 s: as 8 conexões voltaram, em 430–474 ms
(mediana), pior 595 ms. Fumaça completa no fim: OK.

**Celular pela rede móvel de mentira** (`rede4g.mjs` + `medir4g.mjs`, 8 câmeras, 6 detectando, 2 rodadas × 5
perfis × 60 s; quadros/s por câmera, "< 11" = segundos com alguma câmera abaixo de 11):

| perfil | econômico q/s · atraso p50 · Mbps | Automático q/s · passou ao econômico em |
|---|---|---|
| 4G rápido e estreito 5 Mbps | 13,9 · 18 ms · 1,6 | 13,9 · 3,3–3,4 s |
| 4G bom e nervoso 20–70 Mbps | 13,9–14,0 · 67 ms · 1,6 | 13,9 · 0,2 s |
| 4G bom 8 Mbps | 13,9 · 47 ms · 1,6 | 13,9 · 0,1 s |
| 4G médio e nervoso 2–8 Mbps | 13,6–14,0 · 110–133 ms · 1,6 | 13,2–13,9 · 0,2–0,3 s |
| 4G médio 3 Mbps | 13,0–13,4 · 124–146 ms · 1,6 | 13,6–13,9 · 0,2 s |

Igual a 14/10 (4G de 3 Mbps com 8 câmeras: 13,2 q/s). **Achado do medidor:** na 1ª rodada o "Automático"
nunca passou ao econômico (1,7–4,3 q/s). Não era o painel: desde 15/10 o gateway trata como "desta máquina"
quem entra com `Host: 127.0.0.1` sem `x-forwarded-for` (`ehLocal`), e o medidor entra assim. O celular de
verdade chega pelo Tailscale com outro endereço. `medir4g.mjs` agora entra como aparelho de fora (`--local`
mede como o PC). Com isso, os números do Automático acima.

**Estresse de zonas** (3 aparelhos juntos, 180 s, alertas reais das gravações): o medidor contava só os
osciladores do WebAudio. Com o relógio do áudio parado (comum no navegador sem tela com a máquina cheia), o
painel toca pela reserva `<audio>`, e o registro `[som]` mostra "tocou pelo elemento de áudio" em todos os
alertas. Corrigido o medidor: conta o elemento, segue a regra do painel (mesmo som tocando junta; o outro
espera) e zera as páginas antes do observador (o alerta que chegava entre os dois contava como "faltou").
Rodada válida (22:53): **21 de 21 alertas em cada um dos 3 aparelhos**, push 21/21 (mediana 293 ms, p95
686 ms dentro do Zelo + push falso). Duas rodadas (painel de antes às 22:58 e de agora às 23:09) ficaram
minutos sem resposta da página: a máquina não dá conta de 3 navegadores sem tela com 8 câmeras ao vivo cada,
mais a pilha e a produção. O teste agora tem prazo por passo.

## Como estava × como ficou (desde a licença ligada, 16/10 08:39)

"Estava" = produção às 10:33 (código da licença + zona por toque), "ficou" = produção às 18:09 (tudo de hoje)
e a bateria da noite. **As duas linhas de base da produção são de horários diferentes** (de manhã um Chrome
assistia às 8 câmeras o tempo todo; às 18h, anoitecendo, zonas reais pausadas pelo teste): servem de retrato,
não de prova. O que é atribuível está marcado e foi medido à parte, intercalado.

| | como estava | como ficou | atribuível a | método |
|---|---|---|---|---|
| Explorer (Windows) | 16–22% de um núcleo | 0,3% | **sim**: OneDrive fora | 60 s antes/depois |
| fora do Zelo no total | — | ≈ −24% de um núcleo, ~150 MB livres | **sim**: Windows | idem |
| CPU detector, 8 ao vivo normal | 134% de um núcleo | 90% | retrato (cena e horário) | `base-producao.mjs`, 3 × 60 s |
| CPU detector, econômico | 135% | 106% | retrato | idem |
| CPU da máquina, 8 ao vivo | 34,9% | 29,3% | em parte: Windows | idem |
| RAM livre, 8 ao vivo | 648 MB | 854 MB | em parte: Windows (~150 MB) | idem |
| GPU do detector, normal | 16,7% | 16,6% | igual | idem |
| travadas na tela, normal (chegada/pintura, 3 min) | 47 / 26 | 21 / 18 | retrato (rede da Garagem) | idem |
| CPU / RAM do gateway | 7,8% / 34 MB | 5,2% / 61 MB | RAM: não (Windows apara o processo antigo; reiniciado à tarde) | idem |
| licença | — | +2–3 MB no gateway, CPU no ruído | **sim** | A/B intercalado (Fase 0) |
| caixa que perde o veículo (canais 1 / 2) | 45% / 35% | **7,8% / 7,1%** | **sim**: caixa que anda + 10 det/s | `avalia_caixa_canal.py` nas gravações |
| inferências nos canais 1 e 2 | 1× | +50–62% (só com veículo andando) | **sim** (custo) | idem |
| alertas de zona (gravações) | 20 | 23 (+3 reais, 0 falsos) | **sim**: zona por toque | `Canal` × gravações, commit × HEAD |
| som do alerta no iPhone depois de um push | mudo até fechar e abrir | toca; em 2º plano sozinho; fechado no 1º toque | **sim** | teste com você, um push por vez |
| campainha + invasão juntas | um abaixava o outro | um depois do outro | **sim** | idem |
| celular 4G, 8 câmeras (econômico) | 13,2 q/s (14/10) | 13,0–14,0 q/s | igual | `medir4g.mjs` |
| 2 h de carga | — | sem vazamento; 8 de 8 conexões voltam em ~0,45 s | — | bateria da noite |
| DVR a 15 q/s | — | −23 a −28 pontos de um núcleo no detector | **sim** (não aplicado: decisão sua) | A/B intercalado, gravações recodificadas |

## O que ficou, o que saiu

**Ficou (em produção):** zona por toque; licença isolada da pilha; Windows enxuto (aprovado); som do alerta no
iPhone/Android (reserva `<audio>`, push sem recarregar, fila, sem botão); caixa que anda (`ZELO_CAIXA_ANDA`);
10 det/s com veículo andando nos canais 1 e 2 (`ZELO_DETECT_RAPIDO=1,2`); medidores novos ou corrigidos
(`base-producao.mjs`, `painel-cpu.mjs --painel`, `gateway-carga.mjs` no Windows, `avalia_caixa_canal.py`,
`grava/avalia_dois_streams.py`, `ab-dvr15.mjs`, `bench_lote.py`, `noite.sh`, `zonas-todas.mjs`, `medir4g.mjs`).

**Saiu (medido):** `ImageDecoder` no painel (Edge inteiro igual, RAM +340–970 MB); lote 2 na Garagem
(RAM +306 MB).

**Decisão sua:** DVR a 15 q/s; canal 4 fora da lista de detecção (a zona de invasão dele não dispara enquanto
não detecta); app nativo (som com o app fechado); UDP 41641 / IPv6 no roteador do escritório.

## Riscos

- 10 det/s nos canais 1 e 2 sobe a GPU com trânsito; trava sozinho com inferência média > 60 ms, mas numa
  rua movimentada de dia é custo contínuo. Desligar: tirar `ZELO_DETECT_RAPIDO` do `.env`.
- Caixa que anda: objeto que freia ou vira de repente fica até 0,4 s "à frente". O teto de 0,4 s e o
  descarte de velocidade > 2 quadros/s limitam.
- Som: com o app FECHADO o 1º som só sai no 1º toque (regra do Safari). A reserva `<audio>` depende do
  1º toque da sessão.
- OneDrive fechado: a Área de Trabalho não vai mais para a nuvem.

## Testes

Feitos: painel 42/42, gateway 81/81, detector 16/16; fumaça antes de cada reinício; bateria da noite (som A/B,
DVR 30 × 15, lote, celular 4G/5G, ponta a ponta da licença e da abertura, 2 h de carga com quedas, fumaça);
som com você no iPhone (um push por vez); caixa nas gravações dos canais 1 e 2.
**Não feitos:** iPhone em 4G de verdade; caixa no seu celular com carro passando; Ajustes → Licença no PC e no
celular; estresse de zonas com o painel antigo (a página não respondeu com a máquina cheia).

## Volta

Tudo: `git checkout backup/2026-10-16-antes-otimizacao` + `scripts\reinicia-producao.ps1`. Por parte:
`ZELO_CAIXA_ANDA=0`; tirar `ZELO_DETECT_RAPIDO` (backup `.env.backup-2026-10-16-rapido`); Windows pela tabela
da Fase 1 (`medicoes/2026-10-16_windows-antes/`).
