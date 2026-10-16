# Relatório 16/10/2026 — otimização no PC do Zelo (em andamento)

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
