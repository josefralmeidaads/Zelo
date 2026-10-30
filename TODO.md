# TODO

## Zelo caía e só voltava com alguém na máquina (30/10) — spec em docs/specs/partida.md

- [x] **Causa achada e provada**: a tarefa "Zelo" chamava `cmd.exe` e o Windows abria uma janela de
  console **visível e sem título** na Área de Trabalho do cliente (PID 9388, classe
  `PseudoConsoleWindow`). Fechar aquela janela mata gateway + detector + o laço de religar de uma
  vez — em 83 partidas o registro nunca teve a linha `gateway saiu com codigo`. E o único gatilho
  era "ao entrar no Windows": fechada a janela, ficava fora até alguém ir até lá.
- [x] **Sem janela**: a tarefa passa a chamar `wscript.exe //B scripts\zelo-oculto.vbs` (binário do
  Windows, o Smart App Control não barra), que roda o `servico.cmd` oculto e espera. Medido:
  +4,4 MB privados, 0,09 s de CPU uma vez; node e python iguais, mesma sessão e prioridade. A
  opção "Oculta" da tarefa não serve (o Windows a ignora com token interativo).
- [x] **Vigia de graça**: gatilho que repete a cada 2 min com `IgnoreNew` — no ar, a repetição é
  ignorada **sem criar processo** (zero de CPU/RAM/GPU); fora, volta em ≤ 2 min sozinho.
- [x] **Build quebrado não derruba a produção**: sobe com o build anterior e registra.
- [x] **Registro diz por que saiu**: `[saida] SIGHUP: a janela do console foi fechada...` (no
  Windows o Node recebe SIGHUP quando a janela fecha).
- [x] **Aplicado em 30/10 13:15–13:20**: tarefa regravada COM A PRODUÇÃO NO AR (medido: regravar com
  `-Force` não derruba o processo que está rodando) e reinício pelo `reinicia-producao.ps1` — fumaça
  completa OK nas duas pontas, 8 de 8 câmeras, detector 2,91 s de CPU em 8 s, estado carregado
  (5 zonas, 2 agendamentos, 3 avisos). Conferidor: **3 itens com problema → 0**, janelas visíveis
  **1 → 0**. Vigia provado em tarefa descartável: sobe sozinho em 34 s, pico de 1 instância em
  150 s, volta em 24 s depois de morto. Relatório: `docs/relatorio-2026-10-30-partida-sem-janela.md`.
  Desfazer: `medicoes/2026-10-30_1311_tarefa-zelo-antes/Zelo.xml` — **só serve a pasta cujo XML tem
  `<Command>cmd.exe`**; rodar o instalador duas vezes guardava uma pasta que já era o formato novo
  (corrigido: o script e o conferidor filtram por isso sozinhos).
- [ ] **Falta (opcional)**: provar o vigia na produção de verdade (matar o `wscript` e cronometrar),
  ~2 min sem câmera. O mecanismo já está provado fora da produção.
- [ ] **Conferir com o dono**: `.zelo-estado.json` (de 24/10) traz `detectar = [1,2,3,4,5,6]` — canal 4
  detectando, câmeras 7 (Recanto) e 8 (Casa da Roça) **sem** detectar. O "Estado vigente" do
  CLAUDE.md diz 1, 2, 3, 5, 6, 8. Nada desta rodada mexeu nisso, mas é cobertura do cliente.
- [ ] **Decisão do dono**: conta do Windows fechada (cliente sai da conta, ou falta de luz e para na
  tela de bloqueio) continua sem subir o Zelo. Só `-AoLigar` (SYSTEM, gatilho ao ligar) resolve —
  recusado em 18/10. Rodar como SYSTEM põe o detector na sessão 0: precisa medir GPU antes.
- [ ] **Decisão do dono**: consertar de outra máquina sem ir até lá — OpenSSH do Windows amarrado só
  na interface do Tailscale (`ssh ... "schtasks /run /tn Zelo"`). É serviço novo: aprovação.
- [ ] **Decisão do dono**: aviso no celular quando o Zelo voltar depois de uma queda (um push na
  partida, custo zero em regime).

## Câmeras do escritório (29/10)

- [x] Garagem e Recanto achadas pelo MAC (`.68` e `.10`), busca ligada nas duas e desempate por
  placa de rede: trocar de IP deixou de pedir alguém no local (relatório de 29/10).
- [ ] **Usuário (opcional):** reserva de DHCP no roteador das câmeras — Garagem
  `7C:AA:DE:0B:17:A5`, Recanto `48:9A:5B:CB:CC:1A`. Evita a troca em vez de remediá-la; o Zelo
  já funciona sem ela.
- [ ] Câmera **fora da rede** (sem energia, Wi-Fi caído) continua sendo o único caso que a busca
  não resolve.

## Rede local × Tailscale (20/10/2026) — relatório em docs/relatorio-2026-10-20-rede-local.md

- [x] **Causa achada**: o `.env` apontava para `10.0.0.30` (morto; o DVR respondia em `.31`) e
  tudo saía pelo túnel mesmo com a câmera ao lado (rota do Tailscale, métrica 5, ganha da placa
  de rede, 35/40). Canais 1–4 estavam há 36 min em erro.
- [x] **Vários endereços por câmera** (`DVR_HOST`, `ZELO_HOSTS_<n>`) escolhidos por sonda de
  vídeo; **Rede das câmeras** no painel (Local · Automático · Externa), modo da máquina que lê
  as câmeras. 24 testes no detector + 11 ponta a ponta. Produção: 8 de 8 câmeras com imagem.
- [x] **Rota automática pronta** (pedida pelo dono em 20/10): tarefa "Zelo rede" acordada pelo
  Windows (ao ligar, quando a rede conecta/cai) + pedido do próprio Zelo quando uma câmera cai
  ou dá a volta. Decisor em Node (~45 ms de CPU, 1,6 s de relógio); parado custa zero. Falta só
  **instalado pelo dono em 20/10** (`-Instalar -ComMetrica`): canais 1–4 e câmeras 6 e 7 foram
  para o caminho direto, 0 desvios, 8 de 8 câmeras a 14 q/s de média. `-Remover` desfaz tudo.
- [x] **Sonda não incomoda câmera frágil**: câmera de um endereço só não leva sessão RTSP, só
  olhada de porta (a CareCam da chácara abre em 10,6 s quando a rede de lá está ruim).
- [ ] **Decisão do dono**: A·B·B·A na pilha 4801 depois das 19h, se quiser o número de CPU com o
  mesmo conjunto de câmeras nos dois lados.

## Rodada build_final (18/10/2026) — relatório em docs/relatorio-2026-10-18-build-final.md

Branch `build_final`; volta com `git reset --hard backup/2026-10-18-antes-build-final`.

- [x] **Linha de base** da produção (`medicoes/2026-10-18_1745_antes-build-final`): o econômico
  custa **+33,6 pontos de um núcleo** no detector e 15× menos rede (1,4 contra 20,3 Mbps), e as
  travadas de pintura **dobram** nele (7,0 contra 3,0) — o sintoma do celular aparece no PC.
- [x] **FPS das câmeras 6, 7 e 8: o limite é delas** (83 ms entre pacotes na origem = 12 q/s).
  O Zelo entrega tudo o que elas mandam. Fecha a pendência de 17/10. Subir para 15 é mexer na
  configuração das Xiongmai (ONVIF/app do fabricante) — equipamento do cliente.
- [x] **Vista "Escolher"** no painel: só as câmeras marcadas correm ao vivo (menos rede, menos CPU
  dos dois lados, porque o detector só abre o ao vivo do que alguém pede). 10 testes novos.
- [x] **Congelamento do econômico**: o painel segurava um `VideoFrame` do decodificador como
  "último quadro"; agora guarda uma cópia e devolve o quadro na hora.
- [x] **Dois atalhos** na Área de Trabalho; o do painel confere `/saude`, sobe o Zelo se precisar
  e só então abre a janela (o antigo abria o Edge direto e dava janela de erro).
- [x] **Celular: a legenda voltou**, em linha própria — `detecção 6/6 · 26s int8 640x384 ×6 · GPU`
  com o celular em pé. A vista "Escolher" tinha cortado o texto, e o modelo e a GPU nunca
  apareciam no celular (eram `hidden md:inline`).
- [x] **Cópia do último quadro no econômico: REJEITADA** pelo A/B intercalado (4 blocos de cada
  lado, Edge de verdade): +5,9% de quadros pintados (dentro do ruído 49–60) por **+8,2% de CPU**
  na página, +15,8% de script e +18,5 MB. Ficou só devolver o quadro ao decodificador na hora,
  sem cópia — mais leve que os dois lados medidos. Falta medir A × C.
- [x] **Caixa que pula/se perde nos canais 1 e 2: MEDIDO e DECIDIDO (18/10).** As três chaves
  juntas quadruplicam as caixas fantasmas (2,5% → 11,6%) e saíram. Isoladas: `prevê` não dá
  ganho nenhum; `tolera falha` é a única que paga (enquadramento perdido 26,2% → 23,6% no canal 1
  e 27,0% → 24,3% no canal 2, IoU do pior décimo 0,339 → 0,397), mas os fantasmas sobem 33–40%.
  A regra de aceitação escrita antes da medida não deixa entrar assim: **`ZELO_HISTERESE_FALHAS`
  fica em 0**, disponível no `.env`. Antes de medir, corrigido um viés do próprio medidor
  (`--verdade-conf`): a verdade rodava no limiar de ENTRADA, o que condena por construção
  qualquer mecanismo que SEGURE caixa abaixo dele.
- [x] **Canal 2, o caminhão sem caixa: CAUSA ACHADA (18/10) — é a QUANTIZAÇÃO INT8.** Não é a
  regra. Os dois modelos 26s na mesma geometria, mudando só a quantização: quadros sem nada
  15,8% → 4,0%, CARRO forte 332 → 461, confiança mediana 0,495 → 0,695. **Recalibrar o INT8 com
  246 quadros noturnos de verdade NÃO resolve** (0,495 → 0,455): a perda é da quantização, não da
  calibração. Cuidado: `export.py` sobrescreve o modelo de produção.
- [x] **FEITO em 19/10 às 03h20: modelo da noite é `yolo26s_512x320` (sem quantizar).** Nas 8
  gravações de 10 min desta noite: canal 2 passa de 8 para 641 quadros com o caminhão; Casa da
  Roça deixa de marcar CARRO no clarão do refletor (1.032 de 2.564 quadros viram 0); canal 3 cai
  de 33 para 12 quadros com PESSOA falsa; Garagem sobe de 697 para 839. Empate nos canais 1, 4, 5
  e 7. Na produção (noite contra noite) **a RAM privada do detector caiu 42 MB** e a GPU ficou
  igual ou menor — o banco de prova dizia +4%, que não apareceu na máquina inteira. Volta numa
  linha do `.env` (`ZELO_MODEL_NOITE=yolo26s_int8_640x384`).
- [x] **Bateria da noite completa** (`scripts/bateria/build-final.sh`): fase 1 (quadro, escolher,
  celular, preset, lote, quedas, push) às 19h–20h34 e fase 2 (grava10, deteccao, e2e, longa,
  fumaça) às 23h37–02h51, mais a `deteccao` repetida às 03h00 depois de consertada. **Nenhuma
  etapa pulada.** 2 h de carga sem vazamento (643–671 MB, fluidez constante em 13,9 q/s),
  `zonas-todas` 185 de 185, licença ponta a ponta e no painel, 5 aberturas no PC sem câmera
  congelada, fumaça completa OK.
- [x] **DONO decidiu em 18/10: lote 2 na Garagem NÃO entra.** Ele corta CPU por par de lentes
  mas custa +110 MB, e com a RAM apertada o rumo é **devolver** memória, não gastar. Não voltar
  a oferecer sem fato novo (ver `docs/specs/orcamento-desempenho.md`).
- [x] **DONO decidiu em 18/10: a partida continua AO LOGAR.** Nada de gatilho de boot; o Zelo
  sobe quando o usuário entra no Windows, como é hoje. O item "início ao LIGAR a máquina" sai
  da lista.
- [x] **Congelamento do celular em banda média: CAUSA PROVADA (19/10).** Não com simulador — com
  o gateway de verdade. `apps/gateway/src/espia.ts` (novo, só com `ZELO_FLUXO_DEBUG=1`) anota por
  câmera e por segundo quanto tempo ela ficou no escuro esperando quadro-chave e quantos quadros o
  controle recusou; o `medir4g.mjs` passou a anotar a hora de cada buraco. Rodando os dois juntos
  (`scripts/bateria/buraco-4g.sh`): **100% do tempo de buraco é tempo de câmera no escuro e 80%
  dos buracos têm uma chave recusada dentro deles**. O engasgo de 400 ms da rádio estoura o
  `ALVO_H264_MS` de 800 ms, a janela cai ao mínimo e as OITO câmeras perdem pacote juntas.
- [x] **Resgate do quadro-chave: medido e REJEITADO.** A·B·B·A, mesma semente: 224,8 e 223,7 s de
  escuro contra 194,5 e 140,0 sem ele, e o dobro de buracos. Empurrar 30 KB num caminho com fila
  aumenta o em voo e empurra a câmera seguinte para o escuro. Patch em
  `medicoes/2026-10-18_resgate-chave/`, com o resultado anotado — não tentar de novo.
- [x] **Separar parada da rádio de fila: medido e REJEITADO.** Ajuda na banda média (escuro 256 →
  214 s) e destrói o 1 Mbps (atraso mediano 882 → 4.104 ms): num enlace lento as confirmações já
  chegam espaçadas e toda confirmação parecia parada. Com limite adaptativo (triplo do intervalo
  normal) o 1 Mbps continuou ruim e o ganho da banda média virou ruído.
- [x] **FEITO em 19/10: o dono ligou o 1500 e a escolha virou da tela.** `ZELO_ALVO_H264_MS=1500`
  no `.env` é o ponto de partida, e em Ajustes há **"Vídeo no celular": Menos travada (1,5 s) ×
  Menos atraso (0,8 s)**, dentro do seletor de recursos que já existia (Manual · Híbrido ·
  Automático passam a valer para as duas trocas). A decisão é **por painel**
  (`apps/gateway/src/alvo.ts`), pelo ritmo que o caminho aguenta — abaixo de 7 q/s por câmera é
  aperto, acima de 9 é folga; desce em 15 s, volta em 45 s. Provado na pilha: no 1 Mbps desceu
  sozinho para 800 ("0,7 q/s por câmera") e na banda média ficou em 1.500.
- [x] **Defeito do medidor achado aqui:** a rede de mentira sorteava o instante dos engasgos sem
  semente, e a MESMA configuração dava 20 buracos numa corrida e 0 na seguinte. `ZELO_REDE_SEMENTE`
  dá a mesma rede aos dois lados do A/B.

- [ ] **Devolver RAM (novo alvo do dono, 18/10).** Hoje o detector compromete 684–701 MB (working
  set 181–204: o Windows está paginando) e a máquina vive com 579–661 MB livres. Já feito e
  medido nesta rodada: a vista "Escolher" tira o navegador de 8 para 3 câmeras, e a cópia do
  quadro no econômico (+18,5 MB no navegador) foi rejeitada. Falta **medir onde está o resto**
  (modelo × PyAV × OpenVINO, por câmera e por stream) antes de mexer.
- [ ] **Modo de recursos: Manual · Híbrido · Automático** (pedido do dono em 18/10). Em vez de o
  dono escolher na mão cada troca (preset do x264, lote 2), um modo decide pela folga da máquina,
  no mesmo molde do `auto.py` do modelo: sinais baratos (latência da inferência, CPU da máquina,
  RAM livre, e o descarte de rede que o gateway já manda ao detector), histerese longa, desce
  rápido no aperto e sobe devagar na folga.
  - **Manual**: vale o que o dono pôs; nada muda sozinho (é o de hoje).
  - **Híbrido**: parte do que o dono pôs e só PROTEGE — com aperto sustentado desce um degrau e
    volta ao que ele escolheu quando sobra folga. Nunca passa do ponto escolhido.
  - **Automático**: anda nos dois sentidos dentro dos limites medidos, buscando a melhor
    qualidade que a máquina aguenta.
  - Entra primeiro pelo **preset do econômico** (já tem variável). O **lote 2** só entra depois do
    número da bateria de hoje — ele não existe no runtime, só em `bench_lote.py`.
  - **DVR a 15 q/s fica com o dono** (ele mexe); o Zelo só precisa continuar certo nos dois ritmos.
- [ ] **Produção já serve o painel novo** (o gateway lê `apps/panel/dist` do disco), mas **sem o
  reinício formal** (`scripts/reinicia-producao.ps1`). Rodar quando o dono quiser.

## Otimização final (17/10/2026, tarde) — relatório em docs/relatorio-2026-10-17-otimizacao-final.md

- [x] **Sirene nunca sai por cima da campainha** (defeito real; teste validado dos dois lados).
- [x] **Partida ao logar esperando o Tailscale** (`scripts/espera-rede.mjs`; sem gatilho de boot).
- [x] **3 atalhos** com o ícone do Zelo e botão de reiniciar em português (21 s).
- [x] **Bateria completa sem pular teste**: som, dvr15, lote, caixa, celular, e2e, 2 h de carga,
  fumaça. Sem vazamento de RAM; quedas voltando em 444–538 ms.
- [ ] **DONO: o canal 4 está detectando desde 16:02** (mudança sua pelo painel). O CLAUDE.md diz que
  não detecta. É 720p do DVR, o maior custo do detector — tirar pelo painel se não foi de propósito.
- [ ] **DONO: DVR a 15 q/s = −17 pontos de um núcleo** (A/B intercalado de hoje). Maior ganho
  disponível; depende de mexer no DVR.
- [ ] **DONO: lote 2 na Garagem** = CPU por par 11,9 → 6,2 ms, saídas idênticas, **+110 MB de RAM**
  (em 16/10 eram +306 MB). Cabe com 1,0–1,3 GB livres; não cabe com o app do Claude aberto.
- [ ] O estresse de zonas (3 navegadores) satura a máquina e derruba 4–6 verificações do e2e no
  celular emulado. Não é defeito em uso, mas impede fechar 185/185 sob carga.

## Entrega ao cliente (17/10/2026) — relatório em docs/relatorio-2026-10-17-entrega-cliente.md

- [x] **Ícone do Zelo no painel e nos atalhos.** `favicon.ico` (16/32/48/64) + PNG de 32 desenhados
  em cada tamanho por `scripts/gera-icones.py` (reduzir o PNG de 192 borrava em 16 px); os três
  atalhos da Área de Trabalho usam `scripts/zelo.ico`.
- [x] **Atalho `ZELO_SECURY_LEVE(INICIAR-REINICIAR)`** na Área de Trabalho: chama o caminho oficial
  (`reinicia-producao.ps1`: build + fumaça + reinício + conferência) e deixa a janela aberta com o
  resultado em português.
- [x] **Atalho TERMINAL não sobe mais um segundo gateway:** `scripts/porta-livre.mjs` confere a porta
  antes e explica o que fazer (validado contra porta ocupada e porta livre).
- [x] **Ritmo dos canais 1 e 2 medido até 15/s:** 10/s é o teto; 12 e 15/s rejeitados (ver o
  orçamento). Produção sem mudança.
- [x] **Som na ordem de criação do alerta:** fila ordenada pelo `ts` do alerta. A janela de espera de
  150 ms foi medida e rejeitada (atrasava a zona e quebrava o som do iPhone).
- [x] **Máscara da credencial Xiongmai cobre `user=`**, não só `password=`.
- [x] **RESOLVIDO em 18/10: o dono decidiu NÃO usar gatilho de boot — fica ao logar.** O que
  está abaixo vale só se ele mudar de ideia um dia.
  ~~PENDENTE COM O DONO — início automático ao LIGAR a máquina.~~ O dono vai aplicar e testar
  ele mesmo (17/10). Hoje a tarefa "Zelo" tem só gatilho de **logon**: se o PC do cliente reiniciar
  (falta de luz) e parar na tela de bloqueio, o Zelo **não sobe**. Em 17/10 o aviso de elevação do
  Windows foi cancelado e **a tarefa ficou exatamente como estava** (logon, usuário ilumi,
  Interactive/Limited).
  1. PowerShell **como administrador**, na pasta do projeto:
     `powershell -ExecutionPolicy Bypass -File scripts\instala-servico.ps1 -AoLigar`
  2. Reiniciar o PC **sem entrar no Windows** e conferir, do celular ou de outra máquina, que o
     painel abre e as câmeras aparecem.
  3. Conferir com `powershell -ExecutionPolicy Bypass -File scripts\confere-apos-reinicio.ps1`
     (só lê: tarefa, Tailscale, processos, /saude, câmeras).
  4. Risco não testado: como SYSTEM o detector usa a GPU na **sessão 0**. Se o detector não subir,
     voltar com
     `schtasks /create /tn Zelo /xml medicoes6-10-17_tarefa-zelo-antes\Zelo.xml /f`.

  **Tailscale: não precisa esperar** (analisado em 17/10). O serviço do Tailscale é automático e roda
  como LocalSystem, então sobe no boot sem ninguém entrar; o detector tenta a câmera **para sempre**
  (espera no máximo 15 s entre tentativas, e a sonda de caminho segura a reabertura até a câmera
  responder); a licença só consulta a rede 30 s depois de subir, com cache em disco; e `busca.py`,
  a única coisa que varreria rede, só roda em câmera com `ZELO_BUSCA_<n>` — **nenhuma tem**. Mesmo
  assim o gatilho de boot leva **30 s de espera** (`Delay = PT30S`), para não disputar o boot do
  Windows nem encher o registro de "sem caminho até a câmera" enquanto o Tailscale fecha o caminho.
- [ ] **RAM apertada:** detector com 692–722 MB privados e RAM livre em 565 MB no econômico (o Auto
  precisa de > 550 MB para ficar no 26s), e o Windows paginando o detector (WorkingSet 135 MB).
  Fechar o app do Claude devolve ~1,5 GB. Decidir se vale limitar algo ou pedir mais RAM.
- [ ] **Câmeras 6, 7 e 8 presas em 12–12,5 q/s** (teto 15), compasso p50 ~150 ms nas duas Xiongmai.
  Medir se o limite é da própria câmera (ONVIF/configuração) antes de mexer no Zelo.
- [ ] Escolha de ritmo por câmera no painel (Automático · 5 · 6 · 7 · 8 · 10): **proposta, não feita**
  — acima de 10 nada passa e abaixo de 10 piora a caixa. Só se aparecer fato novo.
- [ ] P3 da varredura: acentuação quebrada nas linhas que o detector repassa ao registro; `[diag]`
  acusando "parou de pintar" com a janela só oculta; `logs/servico.log` sem separar por dia.

## Inferência do ritmo rápido × caixa (17/10/2026) — relatório em docs/relatorio-2026-10-17-inferencia-caixa.md

- [x] Medido: os 10/s nos canais 1 e 2 custam +6,6 pontos de um núcleo (não é crítico); todo corte de
  inferência medido faz a caixa perder mais o veículo. Produção sem mudança; ajustes no `.env.example`.
- [ ] Medir a produção com trânsito de dia: `node scripts/bateria/ritmo-producao.mjs 300 1,2` (inferências/s,
  tempo no ritmo rápido, idade da caixa, velocidade de quem anda) — só assiste.
- [ ] GPU do ritmo rápido no A/B (`ab-ritmo.sh` mede só CPU e RAM).

## Otimização no PC do Zelo (16/10/2026) — relatório em docs/relatorio-2026-10-16-otimizacao.md

- [x] **Caixa atrasada: corrigida e em produção (16/10, `7898f32`).** O detector manda a velocidade de quem
  anda (vx/vy) e o instante da inferência (bts); o painel anda a caixa até o quadro exibido (até 0,4 s).
  Medido com o `Canal` de verdade nas gravações de 16/10 (`scripts/bateria/avalia_caixa_canal.py`, 10 min
  por canal, verdade = inferência em cada quadro exibido): "perdeu o enquadramento" (IoU < 0,5) canal 1
  45% → 13% e canal 2 35% → 15% com 40 ms de atraso; 66% → 23% e 58% → 26% com 120 ms. Fantasmas: a olho
  são gente minúscula ao fundo que pisca na verdade, motos estacionadas na borda de baixo e atraso de
  objeto rápido — não é o zoom guardando caixa; zoom não mexido. `ZELO_CAIXA_ANDA=0` volta ao antes.
  Falta o usuário olhar no celular um carro passando.
- [ ] ~~Caixa se perde~~ (histórico) **Caixa se perde em veículo um pouco mais rápido (pedido do usuário, 16/10 12:23, prints do iPhone):**
  com pessoa ou carro devagar a caixa acompanha; com carro passando um pouco mais rápido ela fica para
  trás (canal 2: caixa à direita do carro, onde ele estava; legenda `5 det/s`, `inf 24–77 ms`).
  Hipótese: a caixa é a da última inferência (a cada 200 ms, numa thread à parte desde 15/10) mais o
  tempo da inferência, pintada sobre quadros mais novos — a ~30 km/h o carro anda 20–30% do quadro
  nesse intervalo. Investigar com medida antes de mudar: (1) atraso caixa × quadro na produção (instante
  do quadro inferido × do quadro pintado, por câmera); (2) quanto o compasso do painel soma; (3) opções,
  cada uma em A/B: mandar o pts do quadro inferido junto das caixas e deslocar a caixa pela velocidade
  da trilha (com limite e só para quem anda), subir det/s só enquanto há veículo andando (custo de GPU),
  ou esconder/esmaecer a caixa velha de objeto rápido. Precisão dos avisos e zonas não pode mudar.
  **Dados:** o usuário autorizou gravar os canais 1 e 2 para testar (16/10): gravações de 20 min do
  stream de detecção em `apps/detector/gravacoes/canal1-20261016-1227.mkv` e `canal2-…` (fora do git);
  reproduzir pelo `Canal` com o relógio do vídeo e medir o deslocamento caixa × carro nos quadros pintados.
  **Achado no código (16/10, sem medir ainda):** duas causas. (1) caixa da última inferência (a cada
  200 ms) + tempo da inferência (24–77 ms; 104–423 ms com a máquina carregada às 12:35) pintada em
  quadros mais novos; (2) **caixa fantasma do zoom** (canal 1, fundo da rua): `_com_zoom` reaproveita
  `_zoom_ultimas` enquanto a região do zoom não muda em relação à última inferência — objeto pequeno que
  sai dela muda pouco e a caixa fica até o refresco (print 12:35:08: PESSOA 49%/MOTO 58% lá atrás com a
  moto já perto). Medidor: `scripts/bateria/avalia_caixa_atrasada.py` (verdade = inferência em cada
  quadro exibido; "hoje" × "deslocada pela velocidade", IoU, % que perdeu o enquadramento, fantasmas);
  roda na bateria da noite (`scripts/bateria/noite.sh`, etapa `caixa`).
- [x] **Som do painel some no iPhone (relato do usuário, 16/10 12:30):** o push tocava, mas "testar
  campainha/sirene" e o alerta de zona no painel aberto ficavam mudos até fechar e abrir o painel.
  Causa: WebKit 283419 — depois de outro áudio (o som da notificação), o contexto de áudio fica
  "running" e mudo; o painel só recriava o contexto quando ele saía de "running", e respondia ao
  service worker que tocava (push mudo + painel mudo = nenhum som). Corrigido em `lib/som.ts`:
  "testar"/"tocar som" sempre recriam o contexto no toque; contexto "suspeito" (página saiu da frente,
  mudou de estado, push saiu com som, relógio do áudio parado) é recriado no próximo toque e o painel
  diz ao service worker que não garante o som (push sai com o som do aparelho). Testes 28 → 32.
- [x] **Ainda falhava "a 1ª vez" (relato 16/10 13:04):** tocar no push RECARREGAVA o painel (`sw.js` fazia
  `navigate`): o áudio destravado se perdia e o 1º "testar" não tocava; o som que falhou saía depois junto
  com o próximo ("2 vezes"). Corrigido: o push só traz a janela para a frente e manda "abrir" (câmera/foto);
  um toque recria o áudio no máximo uma vez (pointerdown + click recriavam duas); "testar" esvazia a fila;
  relógio do áudio parado depois de tocar = suspeito. Registro `[som]` no `logs/servico.log` (estado do
  áudio em cada toque/alerta e se o relógio andou). Testes do painel 32 → 34.
- [x] **Registro `[som]` do iPhone (13:45–13:49):** com o app em segundo plano o iPhone suspende o WebAudio e
  só deixa religar com um toque NA PÁGINA (o toque no push não conta); com o app fechado, a página nova
  não pode tocar antes do 1º toque (regra do Safari). Reserva: elemento `<audio>` liberado no 1º toque da
  sessão (sirene/campainha em WAV gerado no painel) toca sem toque ao voltar para a frente; com o app
  fechado, o 1º toque em qualquer lugar toca o alerta que ficou sem som (até 60 s). Testes 34 → 37.
- [x] **Teste com o usuário, um push por vez (16/10, 14:36–14:53, zonas reais pausadas e religadas):**
  app em segundo plano → campainha, sirene e as duas juntas tocam SOZINHAS ao abrir o push (pelo elemento
  `<audio>`; o WebAudio voltava "running" e mudo); juntas tocam uma depois da outra (antes uma abaixava o
  volume da outra). App FECHADO → o som sai no 1º toque na tela (regra do iPhone: página recém-aberta não
  toca antes de um toque; quem soa sozinho é a notificação). Sem botão "tocar som" (pedido do usuário).
  Para tocar sozinho com o app fechado só um app nativo com som próprio na notificação (não feito).
- [ ] **Usuário:** conferir no iPhone: painel aberto, mandar "testar" depois de receber um push com
  som, depois de bloquear/desbloquear a tela e depois de trocar de app — o som tem de sair sempre.
- [ ] Usuário: Ajustes → Licença no painel do PC e do celular (Fase 0: não conferido).
- [ ] **Usuário:** no celular, um carro passando no canal 1 ou 2: a caixa acompanha? (caixa que anda + 10 det/s)
- [x] Medidores corrigidos (16/10, noite): `zonas-todas.mjs` conta também o som que sai pela reserva `<audio>`,
  segue a regra do painel (mesmo som tocando junta; o outro espera) e zera as páginas antes do observador;
  `medir4g.mjs` entra como aparelho de fora (`x-forwarded-for`): desde 15/10 (`ehLocal`) o gateway o tratava
  como painel desta máquina e o `--auto` nunca passava ao econômico (`--local` mede como o PC).
- [ ] Estresse de zonas (3 navegadores sem tela × 8 ao vivo) fica minutos sem resposta com a máquina cheia
  (painel de antes e de agora, 22:58 e 23:09 de 16/10; às 21:11 e 22:53 rodou). Agora tem prazo por passo;
  se repetir, rodar com menos câmeras ao vivo ou sem a produção ao lado.
- [ ] Usuário: OneDrive fechado e fora da inicialização (era a causa do Explorer a 16–22% de um núcleo);
  a Área de Trabalho deixou de ir para a nuvem. Se precisar, abrir o OneDrive à mão.

## Licença mensal (15/10/2026, noite) — relatório em docs/relatorio-2026-10-15-licenca.md

- [x] Licença assinada (Ed25519) com verificação local, estados, tolerância, cache, relógio e consulta 24 h/60 s.
- [x] Ferramenta do dono (`tools/licenca-admin`): chave com senha + DPAPI, cliente, instalação, pagamento,
  emitir, renovar, revogar, publicar (GitHub Pages), vencimentos, histórico.
- [x] Painel: faixa, seção Licença em Ajustes, "verificar agora"; celular sem vídeo só se o contrato suspender
  (exceto câmera com alerta de zona nos últimos 10 min).
- [x] Testes: 25 unitários, ponta a ponta (16 checagens), Playwright no painel buildado, A/B ligada × desligada.
- [ ] **Dono:** `chaves criar` + backup, repositório do GitHub Pages, `chaves gravar-no-gateway`, build, reiniciar.
- [ ] **Dono:** cláusula no contrato (o que é suspenso, tolerância, contato); `avisos_objeto` só com cláusula.
- [ ] **Não testado aqui:** DPAPI no Windows (a ferramenta confere ida e volta e cai para só senha se falhar);
  `publicar --git` contra o GitHub de verdade; o painel no iPhone.
- [ ] Fases 2–9 (desempenho por câmera, celular, detecção, push): exigem a máquina de produção; não medidas nesta
  rodada (contêiner na nuvem, sem câmeras). Ver o relatório.

## Branch etapa_final (15/10/2026, tarde) — relatório em docs/relatorio-2026-10-15-etapa-final.md

- [x] Fluidez câmera a câmera: compasso do ao vivo (pts) + inferência em thread própria; escada sem RAM.
- [x] "Parado" na 1ª abertura do PC: fases ao conectar, painel local nunca no econômico, "Abrindo…".
- [x] Teto 5 em produção, com prioridade para câmera com zona ligada / que avisa.
- [x] Falso CARRO ao pé da bandeira do canal 2 (`ZELO_MIUDO`), validado em 22 gravações.
- [ ] **Usuário:** abrir no iPhone (Wi-Fi e 4G) e no PC e dizer se o vídeo ficou fluido; se a espera do
  compasso incomodar em alguma câmera, `?compasso=0` mostra como era.
- [ ] **Usuário:** se quiser a Garagem detectando com teto 5, ligar a zona dela ou mudar a ordem no painel.
- [x] ~~Lote das duas lentes da Garagem numa só inferência~~ medido em 16/10: CPU 11,9 → 6,9 ms por par, mas
  RAM +306 MB → rejeitado (orçamento).

## Branch feat/aviso-local (15/10/2026) — relatório em docs/relatorio-2026-10-15-aviso-local.md

- [x] Aviso no celular quando um local inteiro fica sem câmera > 5 min e quando volta (`locais.ts`); desligável na aba Avisos.
- [x] Testes: unitários (o 15/10 refeito: 1 aviso de queda + 1 de volta por local) e pilha 4801 (`locais9.mjs`).
- [x] **Usuário:** pôr `ZELO_LOCAIS=Escritório=1,2,3,4,6,7;Chácara=5,8` no `.env` (feito; em uso desde 12:13 de 15/10).
- [ ] **Usuário:** conferir na próxima queda real (ou TV box desligada > 5 min) que chegam "sem câmeras" e "voltou".
- [ ] Limite: a chácara só é vista enquanto a câmera 5 detecta (ou alguém assiste); se o teto pausar a 5, não avisa.

## Branch feat/zonas-todas (15/10/2026, manhã) — relatório em docs/relatorio-2026-10-15-zonas-todas.md

- [x] Ponta a ponta de todas as zonas das 8 câmeras + estresse com 3 aparelhos (22/22 alertas, 52/52 sons).
- [x] Push sempre pronto, uma conexão por aparelho (2 iPhones: 6/16 pushes a ~420 ms -> 0/16).
- [x] Medido e não adotado: sonda menor ao abrir a câmera.
- [ ] **Usuário:** depois de 15 min sem avisos, "testar campainha" e conferir no registro "conexão pronta".
- [ ] **Usuário:** TV box com hora automática; PC do escritório ligando sozinho (BIOS); IPs .137/.155.
- [x] Ideia: avisar no celular quando um local inteiro (escritório, chácara) ficar sem câmera por > 5 min (feito em feat/aviso-local).

## Branch feat/zonas-som (15/10/2026, manhã) — relatório em docs/relatorio-2026-10-15-zonas-som.md

- [x] Zona do canal 4 desligada por toque duplo: interruptor sem repique, 44 px, aviso na aba Avisos.
- [x] Som do teste no toque; áudio "interrompido" religado/recriado; push mudo com o painel visível.
- [x] Teste ponta a ponta com Playwright (`scripts/e2e/zonas-som.mjs`): 28 de 28.
- [ ] **Usuário:** no iPhone, trocar a chave de silencioso e testar campainha/invasão (painel aberto).
- [ ] **Usuário:** revisar as zonas desligadas dos canais 3, 5 e 6; aumentar a do canal 4 se quiser.
- [ ] Push: medir o atraso de aceitação da Apple em todo envio (hoje só > 500 ms vai ao registro).

## Branch feat/rodada-noite (15/10/2026, madrugada) — relatório em docs/relatorio-2026-10-14-noite.md

- [x] Medidor de CPU por etapa (`ZELO_PERFIL`); OpenCV com 1 thread (−64% no pré da inferência).
- [x] Medido: quadro-chave do substream do DVR a cada 4 s só economiza dados (−13%), sem fluidez.
- [ ] **Dono (decisão):** stream principal do DVR a 15 quadros/s. **Medido em 16/10** (A/B com gravações
  recodificadas): detector −23 pontos de um núcleo com as câmeras fechadas e −28 com 8 ao vivo; tela igual;
  zona rápida 66 → 133 ms. Mexer no DVR é com você (eu não mexo).
- [ ] Inferência: CPU proporcional ao tempo da GPU (driver esperando). Ideia não testada: juntar
  câmeras numa inferência em lote (menos chamadas), com limite de atraso.

## Branch feat/oito-cameras (14/10/2026, noite) — relatório em docs/relatorio-2026-10-14-oito-cameras.md

- [x] Econômico das recodificadas: quadro-chave a cada 6 s + pedido na perda (4G 3 Mbps: 11,4 → 13,2 q/s).
- [x] Medidor `medir4g.mjs` contava quadros durante a medida da CPU (quadros/s inflados): corrigido.
- [x] Bateria com as 8 câmeras (`CENARIO=real8`); Casa da Roça sem falso positivo à noite.
- [x] Comparação com o app Intelbras: `docs/zelo-x-intelbras.md`.
- [ ] **Usuário:** no app iCSee/XMEye, Garagem, Recanto e Casa da Roça a 15 quadros/s no stream menor
  (hoje 12, o limite da câmera); H.264 se der (tira a recodificação).
- [ ] **Usuário:** reservar no roteador da chácara os IPs .137 e .155.
- [ ] Gravador (`zelo_detector.gravar`) perde quadros da Xiongmai (quadro-chave chega sem dts, e mais
  algo: 27% indecodificáveis mesmo dando dts a ele). Para teste usar gravação recodificada.
- [ ] Acerto da detecção na Casa da Roça: falta gravação com gente passando.

## Branch feat/rodada-14 (14/10/2026, tarde) — relatório em docs/relatorio-2026-10-14-rodada.md

- [x] Ponte do ao vivo (`ZELO_PONTE_S`): canal do DVR que detecta abre em 0,01–0,04 s no PC (era
  0,73) e 0,12 s no 4G econômico (era 0,84); custo zero em regime.
- [x] iPhone com "Normal" à mão no 4G não reabre mais no JPEG (o "longe" apagava a perda lembrada).
- [x] Bateria com tempo de abrir câmera (`rodada14.sh`, `abrir.mjs`, DVR por RTSP com 60 ms).
- [x] Medido e rejeitado: JPEG com Huffman otimizado / progressivo (−1,5% a −6% de bytes por 2–5× o tempo).
- [ ] **Usuário:** no iPhone em 4G, abrir o app, tocar num canal do DVR e em "Todas ao vivo": a imagem
  deve aparecer quase na hora e já no econômico (registro: `[painel] iPhone assiste em econômico`).
- [x] Câmera 8 **"Casa da Roça"** (Xiongmai XM535, 10.0.0.155, chácara) no ar desde 14/10 ~18h30:
  usuário e senha são gerados pelo app (4 letras + 8 caracteres, não `admin`) e a própria câmera os
  informa pelo ONVIF sem senha (porta 8899, `GetStreamUri`), como a Garagem e o Recanto. Stream
  menor: HEVC 640×720 (uma imagem em pé), 12,6 quadros/s no ao vivo. **O cliente terá 8 câmeras.**
- [ ] Câmera 8 detectando: o teto é 6 (hoje 1–6); para ela detectar, escolher no painel qual sai.
- [ ] Inferência: quadro em I420 direto ao OpenVINO (conversão e redução na GPU, ~1 ms de CPU a menos
  por inferência) — só com validação de precisão em todas as câmeras.
- [ ] Push de zona com a conexão da Apple sempre quente (hoje fecha após 10 min parada; quem aparece
  já dentro da zona paga ~380 ms): só com teste real na Apple.

## Branch feat/rede-movel-3 (13/10/2026, noite) — relatório em docs/relatorio-2026-10-13-rede-movel.md

- [x] Câmeras HEVC recodificadas em H.264 no econômico (5,24 → 1,76 Mbps com 7 câmeras).
- [x] Modo do ao vivo pelo caminho medido (perda rápida, distância ao conectar, volta na rede local).
- [x] Painel: lembra da rede lenta, "Normal" à mão cede à perda, falha do H.264 por câmera.
- [ ] **Usuário:** abrir no iPhone em 4G com "Todas ao vivo" e conferir fluidez; depois olhar em
  `logs/servico.log` as linhas `[painel] iPhone assiste em …` e `[rede] iPhone: …`.
- [ ] Se o iPhone não segurar 7 decodificadores H.264: ver `[painel] … JPEG só nela` no registro.
- [ ] HEVC direto ao navegador (sem recodificar) quando o WebCodecs do iPhone for confiável.
- [ ] Chácara: a TV box não é confiável — ver a recomendação de 13/10 (roteador com VPN no lugar).

## Branch feat/inteligente (13/10/2026, noite) — relatório em docs/relatorio-2026-10-13-inteligente.md

- [x] Auto do modelo: RAM só a crítica troca (direto ao 26n); sobe com 550; parte no 26s com > 450.
- [x] Fumaça leve com pouca RAM; pilha de teste recusa com < 400 MB; fumaça confirma os quadros.
- [x] Medido e rejeitado: portão por lente na Garagem (perde pessoa parada por até 2 s).
- [ ] `scripts/bateria/ab-prioridade.mjs` e outros medidores antigos não confirmam os quadros: os
  quadros/s deles têm os buracos da regra antiga (a inferência medida vale). Corrigir ao reusar.
- [ ] Observar 1 dia de produção: quantas vezes a RAM chega à crítica (`auto: s -> n` no
  `logs/servico.log`). Se for frequente, o próximo passo é a RAM (16 GB ou fechar o app do Claude).

## Rodada final de 13/10/2026 (tarde, branch feat/otimiza-final)

- [x] **Tarefa do Windows rodava o Zelo em prioridade "abaixo do normal"** (padrão 7 das tarefas
  agendadas): perdia CPU para os outros programas. Agora prioridade 4 (normal), conferido nos processos.
- [x] Garagem: objeto de 14×13 px no balcão saía PESSOA 0,41 em 78% dos quadros → marcado "não é
  pessoa" ali. Regra geral de forma (caixa minúscula e quadrada não é pessoa) em avaliação.
- [x] Garagem: PESSOA falsa em cima das motos estacionadas no fundo (26n, 0,33; aparece quando o
  Auto desce para o 26n por falta de RAM) → marcada "não é pessoa" só naquele ponto.
- [x] Canal 3: "CARRO" falso na prateleira da esquerda (0,41) e na borda de baixo (0,33) → marcados
  "não é veículo"; o carro real na porta continua detectado.
- [x] Canal 3 e Chácara sem detecção (estavam fora da lista) → religados. Lista atual: 1, 2, 3, 4,
  Chácara, Garagem (teto 6; a Recanto ficou fora — escolha no painel).
- [ ] **Usuário — TV box da chácara cai de novo** (Tailscale sem resposta, "rx 0"): no Tailscale da
  TV box ligar "VPN sempre ativa", tirar o Tailscale da otimização de bateria do Android e, se der,
  ligar a TV box no cabo. Sem ela a câmera da Chácara some no Zelo (o app da câmera funciona pela
  nuvem do fabricante).
- [ ] **Usuário — RAM**: o app do Claude aberto ocupa ~1,9 GB dos 8 GB; fechado, o Zelo fica no 26s
  (o modelo que vê melhor) com mais folga.
- [ ] Não gravar a câmera da Chácara em paralelo enquanto o usuário usa: ela é fraca e fica lenta para
  todos (visto 15h03–15h10).
- [ ] Medição de detecção de todas as câmeras com as gravações da tarde (`scripts/bateria/avalia_deteccao.py`).

## Plano combinado em 13/10/2026 (pesquisa em docs/pesquisa-2026-10-13-infra.md)

Decisão do usuário: otimizar e escalar **nesta máquina, com 8 GB** (os 16 GB ficam para depois).

**Agora (o que mais rende nesta máquina):**
- [x] Teste automático na pilha de teste antes de cada reinício da produção (`scripts/reinicia-producao.ps1`).
- [x] Zelo subindo sozinho ao entrar no Windows e religando em 10 s se cair (tarefa "Zelo").
- [x] Página de saúde (`/saude`) e backup diário do estado. Métricas Prometheus ficam para outra máquina (sem coletor aqui).
- [ ] Remedir o 4G bom com as 7 câmeras (74 ms × 0,5–0,9 s entre as duas últimas baterias).
- [ ] Configuração num arquivo só, conferida na partida (~60 opções). Organização, não desempenho: depois.
- [x] Painel em Preact: JS inicial 83,2 → 32,2 KB comprimido (−61%); conferido em todas as abas.

**Só com outra máquina ou 16+ câmeras** (nesta, o que falta é RAM; mais processos comeriam RAM e
lote aumentaria o atraso na Iris Xe):
- [ ] Detector em vários processos (fila comum) e detecção em lote entre câmeras, atrás de chave.
- [ ] Motor de detecção trocável (OpenVINO nativo em Intel; ONNX Runtime em NVIDIA/AMD/ARM).
  OpenVINO × ONNX Runtime nesta Iris Xe: teste de ~1 h se o usuário quiser números (expectativa:
  sem ganho; o ORT usaria o próprio OpenVINO por baixo ou o DirectML, mais lento).
- [ ] Medição de CPU/RAM para qualquer sistema (hoje fora do Windows ela diz "sempre folga").
- [ ] Pacote assinado (certificado comprado: o serviço da Microsoft não atende o Brasil) e Docker Linux.
- [ ] WebRTC para o ao vivo, só se precisar.

**Do lado do usuário:** IPv6 no roteador do escritório ou caminho fixo com IP público; TV box da
chácara estável ("VPN sempre ativa"); Garagem e Recanto em H.264 a 15 quadros/s; contraluz (WDR)
no canal 3; 16 GB de RAM quando der (conferir se a memória do notebook não é soldada).

## Branch feat/estabilidade-7 (13/10/2026, tarde) — relatório em docs/relatorio-2026-10-13-estabilidade-7.md

- [x] Seletor do teto 4 · 5 · 6 · Auto; bateria 4×5×6 com as 7 câmeras reais.
- [x] Pacote corrompido não derruba a câmera; painel 10% mais leve.
- [ ] **Usuário:** TV box da chácara fora do ar desde ~12h32 (religar; "VPN sempre ativa").
- [ ] **Usuário:** WDR/contraluz do canal 3 no DVR (pessoa na porta clara vira silhueta).
- [ ] **Usuário:** Garagem e Recanto mandam ~12 quadros/s de fábrica; subir o fluxo extra para 15.
- [ ] **Usuário:** canal 4 sem detecção (por escolha); ligar em Ajustes se quiser.
- [ ] Preact no lugar do react-dom (−~40 KB comprimidos no painel): pede teste completo do painel.
- [ ] 4G bom com 7 câmeras: 13–14 quadros/s, mas atraso 0,5–0,9 s nesta bateria (74 ms na
  anterior, com 10 quadros/s nas HEVC — já voltou para 10). Remedir.

## Branch feat/deteccao-7-cameras (13/10/2026, fim da manhã) — relatório em docs/relatorio-2026-10-13-deteccao-7.md

- [x] Garagem e Recanto das Flores ligadas (câmeras 6 e 7) e detectando; canal 4 só ao vivo.
- [x] Teto de detecção 6 com seletor 4 · 6 · Automático.
- [x] Garagem detecta por lente; Auto usa o 26s com 7 câmeras; econômico abre as HEVC; Automático
  do celular fica no normal em Wi-Fi.
- [ ] **Recanto das Flores é PTZ** (vira entre o jardim e a rua): zonas desenhadas nela valem só
  para uma posição. Se ela girar sozinha, as zonas ficam fora do lugar.
- [ ] Motos paradas dentro da Garagem viram "veículo" o tempo todo (não avisam: estão paradas).
  Se incomodar no ao vivo, marcar "não é veículo" nelas.
- [ ] Push da campainha chegou segundos depois do alerta do painel (10:52 e 10:59): o Zelo envia
  em ~20–40 ms; agora o registro anota quando a Apple leva mais de 0,5 s para aceitar. Conferir
  as próximas linhas `[push] … levou`.
- [ ] Reservar no roteador do escritório os endereços da Garagem (`.104`) e da Recanto (`.103`).

## Branch feat/nove-cameras (13/10/2026, manhã) — relatório em docs/relatorio-2026-10-13-nove-cameras.md

Regra que continua valendo em tudo: **usar e medir sempre a versão buildada**
(`node scripts/build-se-mudou.mjs` + `dist`; nada de Vite em desenvolvimento, que gasta mais).

- [x] **Teto de 9 câmeras** (`MAX_CAMERAS`), grade 3×3 no PC, pilha de teste de 9 câmeras no
  repositório (`scripts/bateria/`, skill `zelo-bateria`, agente `zelo-cameras`,
  spec `docs/specs/nove-cameras.md`).
- [x] **Aviso de cachorro** (grupo `animais`, só nas câmeras com essa detecção) e **"Não é
  cachorro"** no cartão do aviso. Parado e fraco não avisa (pedra, toco); quem anda avisa.
- [x] **Caminhão só com porte de caminhão** (`porte.py`): conferido a olho, só 6 de 24
  "caminhões" eram caminhão (o resto: caminhonete, furgão, SUV). Agora o rótulo exige altura
  ≥ 1,55× a de um carro no mesmo ponto, confiança ≥ 0,5 e caixa ≥ 8% do quadro.
- [x] **Sonda de caminho** depois de queda: câmera que volta é reaberta em ~0,5 s (era 0,9 a
  12,8 s, conforme a sorte da espera). `ZELO_CAMINHO_SONDA`.
- [x] **Muitas câmeras ao vivo → resolução menor** no automático; **queda forte desce a
  escada em 5 s**; **painel em rede lenta passa sozinho ao econômico** (`redeLenta`).
- [x] **Carrinho de mão do canal 2** (saía MOTO 41%): o lugar dele foi marcado como "não é
  veículo" na produção (caixa `0.36,0.155,0.085,0.11`, só veículos). Se ele mudar de lugar,
  marcar de novo pelo botão "não é pessoa/veículo" da câmera; moto que passar exatamente por
  ali, do mesmo tamanho, também some naquele ponto.
- [ ] **Ligar as câmeras que faltam** (Garagem, Entrada da Chácara — nome a confirmar —,
  Recanto das Flores): depende de instalação e do endereço de cada uma (usuário). Roteiro na
  spec; senha quem digita é o usuário.
- [ ] **Garagem e Recanto das Flores não estão na rede do DVR** (13/10: faixa `10.0.0.x`
  checada pelo usuário, só o DVR atende vídeo). Devem estar na `192.168.1.x` do escritório
  (`.109` e `.104`, do projeto antigo; são câmeras Xiongmai). Só dá para confirmar no
  computador de lá: roteiro em `docs/passo-a-passo-escritorio.md`.
- [ ] Volta lenta quando o caminho cai de novo no meio da reabertura (13/10, 08:44: 16 s numa
  câmera; o prazo de abertura é de 8 s). Medir um prazo menor sem prejudicar a câmera da chácara.
- [ ] **Cachorro e carreta continuam sem gravação para validar.** A câmera da chácara gravou
  14 min na manhã de 13/10 sem cachorro. Quando aparecer um aviso de cachorro, conferir a foto.
- [ ] **Guincho e trator com carreta** ficam "veículo" (porte entre 1,38 e 1,48): aceito.
- [ ] **Ônibus** não tem rótulo próprio (sai veículo); se o cliente quiser, é a classe 5 do COCO.
- [ ] Quedas: o que resta é do Tailscale (até ~6,5 s no caminho morto, relógio fixo dele).
  Opções pesquisadas, todas do lado do usuário: IPv6 no roteador do escritório; forçar relay
  no PC do escritório (`TS_DEBUG_NEVER_DIRECT_UDP`); MediaMTX no PC do escritório como
  repetidor; servidor barato com IP público como Peer Relay do Tailscale ou WireGuard.
- [ ] Modelo treinado no Objects365 (`yolo26n-objv1`: "Heavy Truck", "Pickup Truck", "Van")
  separaria caminhão de caminhonete sem regra de porte. Pede baixar pesos e medir custo.

## Branch feat/autonomo (12/10/2026, noite) — relatório em docs/relatorio-2026-10-12-autonomo.md

- [x] **Escada do vídeo normal** (`detector/fps.py`): resolução menor → 13 → 12 quadros/s →
  JPEG mais comprimido, um degrau a cada 10 s; seletores de quadros (Automático · 11–15) e de
  resolução (Automática · Inteira · Menor) em Ajustes. 4G bom: 7,0 → 9,0 quadros/s; em rede
  boa a automática fica na imagem inteira.
- [x] **"Não é veículo" / "Não é pessoa" no cartão do aviso** (caixa ignorada com tipo, mais
  tolerante ao tamanho). A mercadoria da câmera 3 que virava CARRO à noite ficou marcada.
- [x] **Caminhão/carreta** como rótulo (por dentro continua CARRO) e **cachorro** como grupo
  novo, ligado só na câmera da chácara.
- [x] Rejeitado com medida: decodificar sem o filtro de suavização (−15% de tempo, mas perde
  6,6% das caixas, 25% numa gravação noturna).
- [ ] **Carreta sem validação:** não há carreta nas gravações. Baixar um trecho com uma e
  conferir a regra (largura ≥ 3,2× a altura e mais de metade do quadro).
- [ ] **Cachorro:** acerto não medido (sem cachorro nas gravações) e ainda sem aviso no
  celular. Gravar um cachorro na chácara, medir, e só então decidir o aviso.
- [ ] Caminhonete às vezes sai CAMINHÃO (limite do modelo: "truck" inclui picape).
- [ ] **Moto com farol ao lado do caminhão, canal 1 à noite: não detectada** mesmo com o
  farol ligado e o 26s. Baixar o trecho (12/10, 22h22) e estudar.
- [ ] **Quedas de conexão (5–8 s, várias por hora): é o caminho direto do Tailscale até o
  escritório caindo.** O da chácara, por IPv6, é estável. Usuário: ligar o IPv6 no roteador do
  escritório (ou IP público + UDP 41641; ou detecção no PC ao lado do DVR). Relay fica como
  última opção, a pedido dele.

- [x] **Seletor de quadros por segundo do ao vivo** (Ajustes: Automático · 11 a 15) e **modo
  automático** (`detector/fps.py`): baixa de 15 até 12 quando nenhum painel recebe os quadros
  ou a máquina está sem folga (CPU > 85%, RAM livre < 350 MB, inferência > 120 ms) e volta
  1 a cada 10 s. Produção: 14,9–15,0 quadros/s, pior segundo 13, 0 de 295 abaixo de 11.
- [x] **Aviso sem esperar a central de alarme:** a vigia mantém o estado lido (30 s) quando
  alguma câmera avisa com o alarme armado. Dentro do Zelo o aviso sai em 22–41 ms (mediana).
- [x] Bateria fixo × automático (5 câmeras, dia e noite, 5 redes, dois modos) e estresse com
  8 câmeras: seções 3 e 4 do relatório. Em rede boa, iguais; em 4G o automático baixa e volta.
- [x] **Falsos positivos nas fotos reais dos avisos:** câmera 4, 22 de 30 "pessoas" eram
  telhas; câmera 3, 24 de 30 eram prateleiras (IR) e o banco de um carro. Todos de 10–11/10,
  antes das caixas `ZELO_IGNORAR_4`, da regra do parado e do 26s no Automático; conferido nas
  gravações que o estado atual não os deixa passar. Nenhuma regra mudou.
- [ ] **Usuário: ligar de novo os avisos** (hoje nenhuma câmera avisa pessoa/veículo: 3 e 4
  estão desligadas e 1, 2 e 5 nunca foram marcadas). Com um ou dois dias de avisos, conferir
  as fotos novas em `.zelo-eventos/` (montagem por câmera) atrás de falso que ainda passe.
- [ ] Prateleiras da câmera 3 em infravermelho (caixa fina no canto de baixo à esquerda,
  `0,0.80,0.04,0.20`): não há gravação do horário para confirmar com o 26s (o DVR devolveu
  erro 400 para 11/10 5h20). Se voltar a aparecer, é caso de "Não é pessoa" pela tela.
- [ ] Latência da inferência, abertura a frio do ao vivo e acerto de detecção na câmera da
  chácara (falta gravação com gente e carro): não medidos nesta rodada.

## Branch feat/otimiza-5-cameras (12/10/2026, fim da tarde) — relatório em docs/relatorio-2026-10-12-otimiza-5.md

- [x] **Intelbras caindo sem parar: causa achada e corrigida.** Um painel numa aba oculta (no
  navegador embutido do app do Claude) piscava "visível" 30 ms a cada 2 s; a cada piscada
  pedia e cancelava o ao vivo das 5 câmeras (~145 aberturas de stream por minuto) e o DVR
  passou a responder `5XX Server Error` (~17 por minuto). Agora o stream do ao vivo espera
  8 s para fechar (`ZELO_VIVO_ESPERA_S`) e o painel só volta a pedir vídeo depois de 250 ms
  visível. Medir quedas sem abrir vídeo: `node scripts/quedas.mjs <minutos>`.
- [ ] **Quedas que sobram: o caminho do Tailscale até o escritório fica mudo 5–8 s** quando
  troca de direto para relay (2 vezes em 12 min). Os streams religam sozinhos em ~2,5 s.
  Saída de rede (decisão do usuário, não testada): este notebook só pelo relay.
- [ ] **Câmera da chácara de fora: minutos bons (15 quadros/s, abre em 0,9 s) e minutos
  muito ruins (0,1–1,9 quadros/s, 15 s para abrir).** O túnel está limpo (0 perda, rajadas
  inteiras, IPv4 e IPv6) e abrir conexão com ela leva 50 ms; no período ruim é a própria
  câmera que responde devagar (`DESCRIBE` em 1,9 s contra 0,19 s). Suspeitas: alguém
  assistindo pelo app CareCam Pro, envio para a nuvem dela, ou o Wi-Fi 2,4 GHz. Perguntar ao
  usuário se o app estava aberto às 17h20–17h30 e 17h40–17h46; testar com o app fechado.
- [x] Câmera da chácara em **uma conexão de 640×360** para detecção e ao vivo (duas URLs
  iguais no `.env`; `Config.subs`) e **ao vivo normal em 352×198** (`ZELO_VIVO_LARGURA_5`):
  16 KB e 0,57 ms por quadro contra 50 KB e 0,90 ms. O econômico repassa o H.264 de 640×360
  (~185 kbps, igual ao das Intelbras). Perde-se nitidez nas fotos de aviso dela.
- [x] **Mínimo de 11 quadros/s no ao vivo** (pedido: mínimo 11, máximo 15). A cadência
  descartava o quadro seguinte a cada atraso; a câmera da chácara dava 9 em 8 de 31 segundos.
  Agora teto 15 com folga de 2 quadros (`ZELO_DISPLAY_FPS=15`, `ZELO_VIVO_FOLGA=2`): produção
  11,3–11,8 → 14,7–15,0 quadros/s no normal; pior segundo 8 → 10; econômico igual (15).
- [x] **Bateria controlada** (5 câmeras, dia e noite, cabo/5G/4G bom/médio/ruim, normal e
  econômico, antes × depois): seção 6 do relatório. Normal em cabo e 5G: 12,5 → 15,6 quadros/s
  com menos banda (13,2 → 11,8 Mbps); econômico igual em todas as redes; CPU do detector
  50,4% → 44,0% de um núcleo; avisos e alertas de zona iguais.
- [ ] **Piorou, medido: atraso do ao vivo NORMAL em 4G bom** (8 Mbps): 274/483 → 380/736 ms
  (mediana/p95), entregando mais quadros (5,9 → 7,2/s). Só para quem escolhe "Normal" no
  celular em 4G. Fazer o controle de atraso do gateway (`fluxo.ts`) segurar o atraso também
  com mais quadros oferecidos (ou limitar os quadros/s por painel quando ele está
  descartando). Até lá: `ZELO_DISPLAY_FPS=12` desfaz metade.
- [ ] **Apagões de 5–10 s do caminho do Tailscale** (3 em 20 min; 68 em 30 h no registro do
  `monitor-rede.ps1`, desde antes da câmera nova): é o que ainda põe todas as câmeras a zero
  por segundos. Teste a fazer com o usuário (mexe no Tailscale deste notebook, decisão dele):
  forçar só relay por um dia e contar as quedas com `scripts/quedas.mjs`.
- [ ] **`monitor-rede.ps1` neste notebook anuncia as rotas do DVR no Tailscale**
  (`AnunciarCamerasTailscale=1`, `Cameras=10.0.0.30,10.0.0.31`): certo no PC ao lado do DVR,
  errado aqui. Usuário: pôr `AnunciarCamerasTailscale=0` na configuração dele neste notebook
  e tirar o anúncio (`tailscale set --advertise-routes=`).
- [ ] Câmera da chácara lenta por minutos: acabou às 17h54 e não voltou. Descartado: resto de
  conexão nossa (fechar direito ou matar à força não muda nada). Continua a pergunta do app
  CareCam Pro. Vigiar com `scratchpad/describe_vigia.py` ou equivalente.
- [ ] Precisão na câmera da chácara: 0 falsos com a cena vazia (dia e noite, dois modelos);
  falta gravação com gente e carro (`gravacoes/chacara-sub.mkv`, `chacara-noite-sub.mkv` são
  de cena vazia). Abertura a frio do ao vivo: não medida.
- [ ] Usuário: apagar as duas rotas `/32` antigas da placa Wi-Fi deste notebook; ligar a "VPN
  sempre ativa" do Tailscale na TV box; reservar o IP da câmera no roteador da chácara; não
  deixar o painel aberto em aba de fundo do app do Claude (agora não derruba mais nada, mas
  gasta à toa).

## Branch feat/camera-carecam (12/10/2026, meio-dia) — relatório em docs/relatorio-2026-10-12-camera.md

- [ ] **Câmera "Chácara Rodrigues" (app CareCam Pro) no Zelo**, com o mesmo padrão das
  Intelbras (detecção, avisos, zonas, ao vivo econômico, mesma latência), sem PTZ. Mantidos:
  no máximo 4 detectando e 8 câmeras. Passo a passo em `docs/specs/camera-rtsp-propria.md`.
  - [x] O Zelo aceita câmera de endereço RTSP próprio (`ZELO_RTSP_<n>`); sonda
    (`python -m zelo_detector.sonda`); câmera RTSP de mentira para teste; bateria de 8
    câmeras com duas delas por esse caminho.
  - [x] **Ligada em 12/10, 15h, com o notebook na chácara.** A senha de fábrica abre o vídeo, mas
    neste firmware (`ZJ_CG32-2201_V8.57.83`) os caminhos são **`/main`** (H.264 2304×1296,
    15 quadros/s, ~1.170 kbps, 3,1 ms para decodificar um quadro) e **`/sub`** (H.264 640×360,
    15 quadros/s, ~250 kbps), não `/profile0`. Uma lente só no vídeo, quadro inteiro. ONVIF
    (6688), telnet (23) e a porta de comando (1300) estão **fechados** nesta câmera. As 5
    câmeras entregam quadro; com a 5ª cadastrada e fechada o custo é o mesmo (detector 40,4% →
    38,8% de um núcleo, dentro do ruído).
  - [x] **Ponte para ver a câmera sem o notebook na chácara (12/10, 16h30): TV box com
    Tailscale.** Medido lá: a internet é **CGNAT** (2º salto 100.72.0.1; NAT que muda de porta
    por destino; tem IPv6) e o roteador é um Intelbras residencial: não existe redirecionamento
    de porta nem VPN no roteador. A TV box (TouroBox, Android 10, Tailscale 1.104.1 pelo APK
    oficial, risco aceito pelo usuário) anuncia **só `10.0.0.137/32`** na rede Tailscale **do
    Mateus** (a mesma do notebook e do PC do escritório; na rede do usuário não serve, porque
    compartilhamento não leva sub-rede). Três tropeços, para não repetir:
    1. na TV box, **"Use Tailscale subnets" desligado** (Settings → Subnet routing): ligada,
       ela aceitava o `10.0.0.0/24` do escritório e não repassava nada à câmera ao lado dela;
    2. **nunca aprovar as rotas `10.0.0.30/32` e `10.0.0.31/32` que o notebook ("iluminar")
       anuncia** (configuração antiga): aprovadas, o PC do escritório devolve o tráfego do DVR
       ao notebook e as 4 Intelbras caem (aconteceu às 16h10; desmarcar resolveu na hora);
    3. com a rota da TV box aprovada o notebook passa a ir à câmera pelo Tailscale mesmo
       estando na chácara (a rota `/32` do Tailscale ganha da local).
    Medido pela ponte: principal 15,4 quadros/s, abre em 1,2 s; secundário abre em 0,8 s; as 5
    câmeras a 11,3–11,8 quadros/s no Zelo.
  - [ ] Ponte, o que falta: testar **de fora da chácara** (relay ou IPv6 direto); reiniciar a
    TV box e ver se o Tailscale volta sozinho (VPN "sempre ativa" no Android); tirar do
    notebook o anúncio antigo (`tailscale set --advertise-routes=`, o usuário roda); limitar no
    painel do Tailscale o que a TV box alcança (ACL); apagar as duas rotas `/32` locais do
    notebook; reserva de DHCP da câmera no roteador da chácara.
  - [x] **Busca da câmera que mudou de endereço** (`ZELO_BUSCA_<n>`, `busca.py`): automática
    depois de 3 falhas seguidas (uma a cada 10 min) e botão "Procurar câmera" no painel;
    reconhece pelo vídeo com a senha dela, guarda o endereço em `.zelo-enderecos.json`.
    Testada com câmera de mentira.
  - [ ] Busca, o que falta: a TV box anunciar a rede da chácara por 4via6
    (`fd7a:115c:a1e0:b1a:0:2:a00:0/120`), aprovar no painel do Tailscale, pôr
    `ZELO_BUSCA_5` no `.env` e testar com a câmera de verdade (o 4via6 no Android não foi
    testado). Enquanto isso a busca fica desligada.
  - [ ] **Stream da detecção desta câmera:** hoje é o `/main` (2304×1296). O `/sub` já vem em
    640×360, quase o tamanho da entrada do modelo (640×384), com 1/7 do custo de decodificar
    e 1/5 da banda (importa quando ela vier pelo relay do Tailscale). Gravar gente e carro nos
    dois ao mesmo tempo (`chacara-main.mkv`/`chacara-sub.mkv` em `gravacoes/`) e comparar por
    eventos antes de trocar. Pedido do usuário: ficar no padrão das outras (640×360 no ao
    vivo, 640×384 no modelo).
  - [ ] Bateria completa com a câmera de verdade (A/B com e sem ela detectando, 8 câmeras,
    avisos conferidos a olho) e relatório — ainda não feita.
  - [x] **O PC do Zelo foi para a chácara (12/10):**
    passo a passo em `docs/passo-a-passo-chacara.md` (conferidor: `scripts/chacara-confere.ps1`). Manter o `accept-routes` ligado e
    criar duas rotas `/32` pela placa de rede local (câmera 10.0.0.137 e roteador 10.0.0.1);
    reservar o IP da câmera no roteador; medir a internet de lá (as Intelbras passam a vir
    por ela); decidir se o PC sobe o Zelo sozinho depois de queda de energia.
  - [ ] Só para visita de teste (superado se o PC for ficar lá) — **ida com o notebook:** roteiro em
    `docs/specs/camera-rtsp-propria.md` — `tailscale set --accept-routes=false` no Wi-Fi de
    lá; VLC/sonda em 10.0.0.137 (RTSP na 8554?); foto da etiqueta do roteador; IP público?;
    teste completo com o notebook anunciando só `10.0.0.137/32`.
  - [ ] **Depois da ida:** escolher o que fica lá (celular Android velho/TV box com Tailscale,
    porta no roteador com filtro de origem, ou VPN do roteador). Nunca anunciar `10.0.0.0/24`
    da chácara: derruba as câmeras Intelbras.
  - [x] Pesquisa: RTSP (8554) e ONVIF (6688) já vêm ligados nessa família, sem chave no app;
    telnet e um serviço de comando sem senha (porta 1300, CVE-2026-31077) também — a câmera
    tem de ficar isolada. Login na conta do app não dá vídeo ao Zelo (não há API).
  - [ ] Duas lentes: se o stream vier com as duas empilhadas, fazer o recorte por lente
    (cada lente = uma câmera do Zelo) e medir a precisão.
  - [ ] Com a câmera de verdade: custo de decodificar (a sonda mede), A/B com e sem ela,
    avisos conferidos a olho por um dia.
  - [ ] Trocar a senha da conta do CareCam Pro (foi escrita no chat; não foi usada nem gravada).
- [x] **"Automático" ficava em "Normal" no 4G.** Causa: uma única falha passageira do
  decodificador H.264 (o iPhone toma o decodificador do app que sai da frente) era gravada
  para sempre no aparelho. Agora uma falha recomeça no próximo quadro-chave; só 3 seguidas
  levam ao normal, por 5 min e só naquela abertura. A marca antiga some sozinha.
  - [ ] Usuário: conferir no iPhone (abrir no 4G em Automático; sair do app e voltar).
- [x] **Teste de campainha/invasão às vezes sem som no painel aberto.** Causas no código: o
  som desistia em 0,4 s com o áudio ainda ligando, e nada o retomava quando o som da própria
  notificação o interrompia. Agora fica pendente até 4 s, toca de novo ao voltar de uma
  interrupção e o áudio é religado quando o app volta para a frente.
  - [ ] Usuário: conferir no iPhone (não dá para reproduzir a interrupção fora do aparelho).
- [x] 26n recarregado logo depois de liberado no modo 26s (2 de 12 partidas; ficava ~65 MB na
  memória à toa): `dianoite.Seletor._modelo`.

## Branch feat/ultra-8-cameras (12/10/2026, manhã) — relatório em docs/relatorio-2026-10-12-ultra.md

- [x] **Alerta de zona no toque**: quem já vinha sendo seguido alerta na 1ª inferência com os
  pés dentro (rente à borda espera a 2ª, em 66 ms); junto da borda a detecção acelera (até 8
  inferências a mais). Nas gravações: nenhum alerta perdido, 44 → 49 alertas (os 5 a mais são
  gente de verdade que cruza depressa ou está colada na câmera), avisos comuns iguais (140
  de pessoa e 255 de veículo dos dois lados), +0,3% a +2,6% de inferências.
- [x] **Zona até a borda da imagem** e pés cortados pela borda de baixo: quem está mais perto
  da câmera passa a alertar sempre (antes dependia do arredondamento da caixa).
- [x] **Foto de perto**: a foto do aviso é trocada enquanto a pessoa se aproxima (até 3 por
  visita), sem notificação a mais.
- [x] **Painel mostra "Econômico" ou "Normal"** junto do ao vivo (toque leva aos Ajustes).
- [x] Bateria de 8 câmeras repetida (4 com tudo + 4 só ao vivo): igual à rodada 2.
- [x] **Detector parado na partida/troca de modelo: causa achada e corrigida.** Travava quando
  várias câmeras faziam a 1ª inferência num modelo recém-carregado (4 de 25 partidas no modo
  26s; o mesmo da parada de 16 min de 11/10). Depois da correção: 0 em 80 partidas e 120 trocas.
- [x] Desligar: `ZELO_ZONA_CEDO=0`, `ZELO_FOTO_PERTO=0`.
- [ ] Usuário: conferir no local um alerta de zona de verdade (as zonas salvas estão
  **desligadas** nas câmeras 3 e 4) e a foto de perto ao tocar no aviso no iPhone.
- [ ] No Android a imagem da notificação continua sendo a primeira foto (a de perto aparece
  ao tocar). Trocar a notificação em silêncio custaria até 3 pushes a mais por visita: não fiz.
- [ ] **Modelo FP32 640×384 do 26s**: no formato quadrado ele viu +2 a +4 pessoas pequenas por
  gravação que o INT8 não vê, com o dobro do tempo. Exportar em 640×384 precisa de outra
  máquina (o Smart App Control bloqueia a DLL do torch nesta) e depois medir.
- [ ] **Não decodificar o substream de quem só assiste em H.264** (0,65% de um núcleo por
  câmera, ~5% com 8 no celular): mexe na foto de fechar e na entrada de um painel em JPEG;
  avaliado e deixado para quando houver mais de 8 câmeras.
- [ ] **Última pendência (usuário): portas.** O site continua chegando por relay ("sao").
  Opções, da mais simples à mais trabalhosa: abrir a UDP 41641 no roteador do site ou deste
  PC; ligar UPnP/NAT-PMP no roteador do site; Tailscale Peer Relay numa máquina com porta
  UDP aberta (precisa de administrador da tailnet).

## Branch feat/rede-4g-2 (12/10/2026, madrugada) — relatório em docs/relatorio-2026-10-12.md

- [x] **Abrir o stream do DVR mais rápido** (sondagem de 200 ms): ao vivo 3,1–3,7 s → 0,7–0,9 s.
- [x] **Imagem na hora para quem entra** (quadro-chave guardado; grupo de quadros para o 1º
  painel econômico): 3 Mbps 1,6 s → 0,29 s; celular numa câmera que o PC já vê: 1,5 s → 25 ms.
- [x] Fotos depois do vídeo ao conectar; caixas só quando mudam; fps entregue na legenda.
- [x] **Cão de guarda de fora** (gateway mata o detector calado há mais de 75 s).
- [x] Conferido: quadros do detector idênticos pixel a pixel; push em 26 ms, como antes.
- [ ] Usuário: iPhone/Android no 4G de verdade; "Direct" ou "Relay" no app do Tailscale;
  porta UDP 41641 no roteador deste PC.
- [ ] Sirene no painel em rede de 1 Mbps com várias câmeras ainda leva 1–2,6 s (o push chega
  antes por outro caminho). Ideia a medir: segunda conexão só para os recados.
- [ ] Precisão da detecção (dia e IR) não foi mexida nestas rodadas. Candidatos já anotados:
  falso fixo do canal 3, lista de ignorar que aprende sozinha (precisa de gravações longas).

## Branch feat/video-4g (11/10/2026, noite) — spec em docs/specs/video-rede-movel.md

- [x] **Ao vivo econômico no celular**: H.264 do DVR direto (194 kbps por câmera contra 1.980
  em JPEG), decodificado no navegador. 8 câmeras em 3 Mbps: 1,7 q/s com 12,9 s de atraso →
  15,7 q/s com 83 ms.
- [x] **Controle de atraso por painel**: o vídeo que não cabe na rede é descartado, não
  enfileirado. Alerta no painel aberto em 4G: de 4–15 s para 0,1–0,9 s.
- [x] **Reconexão das câmeras**: a espera não cresce mais a cada queda; prazo de leitura 5 s.
- [ ] Usuário: conferir o econômico no **iPhone** e no Android, no 4G (não testado aqui).
- [ ] Usuário: ver no app do Tailscale se o celular chega a este PC por "Direct" ou "Relay".
- [ ] **Roteador deste PC: abrir a porta UDP 41641** (acaba o vai e vem direto ↔ relay do
  site, que derruba as câmeras, e tira o celular do relay). Depois repetir o teste de quedas.
- [ ] Em 1 Mbps com 4+ câmeras em H.264 algumas congelam: avisar no painel ("rede fraca,
  abra menos câmeras") ou revezar as câmeras.
- [x] **Cão de guarda do detector**: stream aberto 45 s sem sinal = despeja as threads no
  registro e reinicia sozinho (o gateway religa). Feito depois de o detector ficar parado
  16 min na produção (18h59–19h15).
- [x] **Causa do detector parado na partida** — achada e corrigida em 12/10
  (`model._Passagem`): criar um InferRequest do OpenVINO ao mesmo tempo que outra câmera
  inferia travava o Python inteiro. Reproduzido em 4 de 25 partidas; depois, 0 em 80.

## Branch feat/painel-celular (11/10/2026, tarde) — spec em docs/specs/painel-celular.md

- [x] **Painel para o celular**: seções embaixo (Câmeras · Alarme · Avisos · Ajustes), vídeo de
  borda a borda sem faixas pretas, toque de 44 px, áreas seguras; PC com as seções no
  cabeçalho. JS 85,5 → 87,7 KB.
- [x] Legenda de cada câmera ao vivo (fps, inferência, det/s, modelo, GPU) também no celular.
- [x] "Carregando" legível sobre foto/vídeo.
- [x] **Aviso quando o alarme arma ou desarma** (liga/desliga em Avisos).
- [x] **Estado do alarme sozinho** (vigia: 10 s com painel visível, 30 s só para o push,
  parada sem interessado). 244 ms e ≤ 10 ms de CPU por leitura.
- [x] **Latência do alerta de zona** (`ZELO_RAPIDO`): 100–133 ms antes na simulação, +1,5% de
  inferências; pega quem atravessa a zona rápido (11 a mais, todos reais).
- [x] **Conexão**: pulso do WebSocket (painel morto sai em ~90 s), reconexão na hora.
- [x] **Canal 4, cumeeira/cano como pessoa** (26s, tarde): caixa no `ZELO_IGNORAR_4`.
  Regra geral por movimento na caixa: rejeitada (esconderia gente parada).
- [x] **Atalho sem turbo** (`scripts/build-se-mudou.mjs`): o Smart App Control bloqueou o
  `turbo.exe` às 15h04.
- [ ] Usuário: conferir o painel novo no iPhone e no Android (áreas seguras, toque, legenda).
- [ ] Aviso e estado do alarme: conferir numa armação/desarmação **de verdade** pelo teclado
  (testado só com a central de mentira; na de verdade, só leitura).
- [ ] Vigia do alarme: olhar o resumo de hora em hora no log por uns dias (falhas, central
  ocupada). Se a Intelbras limitar as leituras, subir `ZELO_ALARME_VIGIA_FUNDO_S`.
- [ ] `ZELO_RAPIDO` ao vivo com zona ligada: medir CPU/GPU à noite (hoje as zonas estavam
  desligadas no painel; o custo veio de simulação e da pilha isolada).
- [ ] Falsos fixos que mudam com o sol (3 no canal 4 até agora): ideia a medir com gravações
  longas — caixa de pessoa fraca (< 0,5) que não sai do lugar por muitos minutos entra
  sozinha na lista de ignorar. Não feito: precisa de gravações de 30+ min para provar que
  não esconde gente sentada.
- [ ] `pnpm dev`/`pnpm start` (turbo) bloqueados nesta máquina pelo Smart App Control.

## Branch feat/precisao-desempenho (11/10/2026) — pedido do usuário às 7h23

Regra de sempre: nada piora; cada item entra com medida antes/depois e amostras a olho.

- [x] **Telha do canal 4 vista como pessoa**: caixa no `ZELO_IGNORAR_4`; o Auto voltou a
  subir para o 26s de dia (que não vê a telha); e falso **parado** avisa no máximo uma vez
  (pessoa parada que pisca é a mesma por 30 min). Avisos de pessoa nas gravações: 105 → 87,
  ninguém que anda perdido.
- [x] **Precisão**: pesquisado (Frigate). Mediana da confiança rejeitada (perderia 19 pessoas
  andando); adotado "parado é o mesmo" e a máscara por caixa que já existia.
- [x] **Desempenho e leveza**: conversão de cor 4,2 → 0,8 ms de CPU; inferência do 26s 15,6 →
  6,2 ms de CPU (fila da GPU sem espera ocupada). Ao vivo, manhã calma: sem diferença (quase
  não infere); produção 3,3% → 3,2% parado e 5,8% → 3,7% com 4 ao vivo, já com o 26s.
  Rejeitado: pular o filtro de laço do H.265 (muda 4–6% das caixas).
- [x] **Custo real e teto de avisos**: segunda pilha com 4 câmeras lendo gravações de rua
  cheia. 38 avisos/min custam +4 pontos de um núcleo no detector e 0,3% no gateway; alerta de
  zona chega ao serviço de push em 26–34 ms. O teto das regras (104/min) fica.
- [x] **Escolher o que avisa por câmera, incluindo só as zonas** (pedido das 7h50): opção
  **Zonas** em avisos; foto de pessoa fora da zona de perto e realçada.
- [ ] **Som do alerta no celular** (pedido das 8h: só tocava no PC): corrigido no código
  (categoria de mídia no iPhone, todo toque religa o áudio, Android vibra). **Falta o usuário
  conferir no iPhone e no Android**: aqui só deu para testar no navegador do PC.
- [x] Marcar "isto não é pessoa" **pela tela**: botão na tela da câmera; tocar na caixa
  ignora ali, tocar na cinza volta. Sem `.env`, sem reiniciar.
- [x] **Latência do aviso**: conexão mantida (HTTP/1.1) e aquecida quando alguém aparece.
  Envio à Apple: 589 → 195 ms; primeiro depois de parado, com a dica: 213 ms. HTTP/2
  rejeitado (a Apple recusa o token).
- [x] **Perfil de avisos**: todos · 1 a cada 30 s · 1 a cada 2 min; saída em silêncio, com
  som ou sem. Medido: 44 → 20 → 10,5 avisos/min, zonas iguais e imediatas.
- [x] **8 câmeras**: `ZELO_MAX_DETECCOES`; medido com gravações (8 detectando + 8 ao vivo:
  114% de um núcleo, 12 quadros/s, inferência 17–37 ms). Padrão segue 4.
- [x] **Painel no Edge**: canvas em software, 620–790 MB → 260 MB com 4 ao vivo.
- [ ] 8 câmeras **no local**: medir a rede do site e a GPU com 8 streams de verdade antes de
  ligar `ZELO_MAX_DETECCOES=8`.
- [ ] Painel com canvas em software: medir no celular (aqui só no Edge do PC).
- [ ] Canal 3: falso no canto de baixo (prateleira), 2 vezes em 10/10. Quando voltar, a caixa
  sai no log do gateway.

## Branch feat/zonas (10/10/2026, noite) — spec em docs/specs/zonas.md

- [x] Avisos **por objeto** e na hora (~0,4 s); parado não repete; vários juntos = um aviso.
- [x] **Teto maior**: 6 → 60 avisos por câmera e grupo a cada 10 min (pedido: "passa muita
  coisa sem ser notificado"); continua só como proteção contra rajada de falsos.
- [x] Zonas de **invasão** e **campainha** desenhadas por pontos (PC e celular), alerta
  imediato com foto de perto; sirene/campainha no painel aberto (WebAudio).
- [x] **Ligar/desligar cada zona** sem apagar (barra "Zonas" na tela da câmera) e botões
  **testar campainha / testar invasão** (push com a foto de agora + som no painel).
- [x] **Erro do zoom corrigido**: a caixa do zoom saía deslocada e com metade do tamanho ao
  vivo (convertida duas vezes). No canal 4 à noite, 62% das caixas de pessoa vêm do zoom.
- [x] **Teto de avisos medido**: 104 por minuto (4 câmeras, 8 zonas); detector 1,5% de um
  núcleo, gateway 2,2%; alerta de zona 0,2 s depois de os pés entrarem.
- [x] Rastreio: quem vem atrás pelo mesmo caminho não herda mais a trilha de quem passou
  (+2 pessoas e +5 veículos avisados em 12 gravações, todos reais).
- [ ] Usuário: apertar **testar campainha** e **testar invasão** no celular e conferir o
  aviso (os testes daqui foram com um serviço de push falso, para não tocar o seu iPhone).
- [ ] Conferir ao vivo o canal 4 com gente no fundo do corredor (a caixa do zoom agora tem
  de cair em cima da pessoa).
- [ ] `ZELO_ANDANDO=4`: desligado. Ganho pequeno (+2 a +8 caixas por gravação no canal 4);
  decidir depois de ver o canal 4 ao vivo com o zoom corrigido.
- [ ] **Avisos falsos no canal 4 à noite** (telhado/cano; 22h05–22h26 de 10/10) e no canto de
  baixo do canal 3: o zoom deixou de aceitar caixa da altura toda do recorte; se voltar, a
  caixa do aviso está no log do gateway (`caixa=x,y,w,h`) → `ZELO_IGNORAR_<canal>`.
- [x] Reinício da pilha avisa de novo quem já está na tela: testado calar e **rejeitado**
  (calava pessoa de verdade parada ao fundo do canal 4 em duas gravações). Fica um aviso por
  reinício.
- [ ] Ideia: ligar/desligar zona por horário (a agenda do alarme já existe).
- [ ] `ruff` não roda nesta máquina (App Control bloqueia): lint do Python ficou sem passar.
- [ ] Usuário: desenhar as zonas reais e conferir um alerta no celular e no PC.
- [ ] Som personalizado com o app fechado: impossível em web push (limite das plataformas);
  só com app nativo. Hoje: som padrão + vibração própria no Android.

## Branch feat/cameras-alarme-push (10/10/2026, tarde) — specs em docs/specs/

- [x] Linha de base de desempenho antes de mexer (`scripts/linha-base.ps1`).
- [x] Câmeras nomeadas + 5ª câmera (clone do canal 3 "Recanto das Flores"); rodízio do teto.
- [ ] **Segunda, no local:** achar a câmera real "Recanto das Flores" (IP no app/roteador; sem
  varrer a rede pelo relay) e ligar como câmera 5 (URL RTSP própria por câmera, se for IP).
- [ ] **PENDENTE (no local):** teste de 8 câmeras ao vivo com as reais (`linha-base.ps1 -Vivo 1,…,8`);
  se o painel passar de ~8 Mbps, grade com 6 fps por câmera acima de 4 ao vivo.
- [x] Agenda do alarme (fuso de Brasília), testada com central simulada.
  - [x] Testado pelo usuário com a central real (10/10): funcionou.
- [x] Canal 1: "CARRO" no canto inferior direito era a estrutura/suporte da placa (fixo,
  1580 vezes em 6 min, 20–88%) -> `ZELO_IGNORAR_1`. O "CARRO" lá no alto é carro real.
- [x] Canal 1: moto estacionada piscando (confiança 0,20–0,45) -> **histerese** (`estabiliza.py`,
  `ZELO_HISTERESE=1`): objeto novo precisa de 0,35, o confirmado fica até 0,20. Piscadas
  197 -> 71, nenhum evento novo nas 6 gravações. Custo: ver A/B no relatório.
- [x] Ao vivo de câmera sem detecção (ex.: 5ª câmera fora do teto): chaves cinza com cadeado;
  tocar mostra "Só 4 câmeras podem detectar ao mesmo tempo".
- [ ] Toda mudança: linha de base + A/B intercalado + eventos nas gravações (skill
  `zelo-desempenho`); ultra leve, ultra performático, ultra preciso — nada piora.
- [x] **Push no celular** (branch `feat/push`): só com alarme ARMADO + câmeras marcadas;
  uma visita = um aviso (foto + horário), saída em silêncio; testado ponta a ponta.
  - [x] Avisos de **veículos** também (por câmera: pessoas, veículos, ambos ou nenhum);
    veículo estacionado não avisa (precisa andar; quieto 8 s vira imune). Sem custo medido.
  - [x] **Sempre** por câmera: avisa também com o alarme desarmado (escolha do usuário).
  - [x] Painel **compacto** (ocultar controles; celular começa oculto).
  - [x] Canal 4: pessoa no fundo do corredor à noite → zoom também em IR só no canal 4
    (`ZELO_ZOOM_IR=4`), objeto > 25% do recorte descartado, pilar fixo em `ZELO_IGNORAR_4`.
  - [ ] Futuro: avisar veículo estacionado **saindo** (possível roubo), se o usuário quiser.
  - [ ] **Usuário:** ativar no celular (Android Chrome ou iPhone com o Zelo na Tela de Início,
    pelo https do Tailscale), tocar "testar", marcar as câmeras, armar e conferir um aviso real.
- [ ] (referência) Push conforme
  `docs/specs/push-notificacoes.md`; antes, estimar notificações/hora nas gravações e decidir
  quando notificar (sugestão: só com alarme armado ou por câmera).

## Modelos e detecção (10/10/2026)

- [x] Terceiro modo **YOLO26s** (26s em todas as câmeras, dia e noite) além de YOLO26n e
  Híbrido; troca pelo painel sem reiniciar. Medição A/B dos 3 modos: ver relatório.
- [x] Confiança no overlay ("PESSOA 87%"): o valor já vinha na mensagem, custo zero.
- [x] Teto de 4 detecções em rodízio: ligar a 5ª câmera desliga a ligada há mais tempo.
- [x] **Modo Auto** (`auto.py`): escolhe 26n / híbrido / 26s pela latência da inferência,
  CPU e RAM livre, com histerese; custo ~0. Testado em simulação e ao vivo.
  - [ ] Observar um dia inteiro no Auto, sem a sessão do Claude aberta (RAM livre real).
- [x] **Heurística do farol** (`farol.py`, experimental, `ZELO_FAROL=1`): nas gravações do
  canal 1 pegou os 3 carros de clarão + 4 carros reais de farol que nenhum modelo via.
  - [ ] Conferir falsos positivos ao vivo nos canais 3 e 4 (lanterna, reflexo) antes de
    deixar ligada de vez.
- [ ] **HLC na câmera 1 (pendente, no local)**: compensação de luz forte no menu da câmera
  (UTC pelo DVR); remotamente o DVR só expõe ganho.

## Desempenho e detecção — rodada 4 (10/10/2026, manhã)

- [x] Ciclista ao longe no canal 1 sem caixa: **zoom guiado por movimento** (`zoom.py`,
  `ZELO_ZOOM_1`), só em câmera colorida. Dia: +14 eventos reais de pessoa em 8 min.
- [x] **Entrada retangular 640×384** (reexport): inferência −20% (26n) e −29% (26s); dia
  agora em 26n FP32 640×384 (mais fiel que o INT8 antigo, que chamava bicicleta de MOTO).
  Ao vivo: CPU igual mesmo com o zoom, RAM do detector −52 MB.
- [x] Rejeitado: pular quadros não-referência no decode (DVR só manda referência).
- [x] Canal 4, pessoa meio escondida pela árvore: o **26s** vê (85% das detecções) e o 26n
  não (3%). **Modo 26s em uso**; o modelo do dia sai da memória nesse modo (304 MB contra
  377 MB; híbrido 245 MB). CPU igual, GPU +4 pts.
- [x] Zoom: caixa duplicada (mesmo objeto no quadro inteiro e no zoom) corrigida.
- [x] Canal 3: caixas vermelhas como MOTO -> `ZELO_IGNORAR_3` (+ 0.79,0.69,0.21,0.31).
- [x] Rejeitados (medidos): swscale numa passada; decode na GPU dxva2/d3d11va/d3d12va/qsv.
- [ ] Ferramenta para achar falso positivo fixo sozinho (caixa no mesmo lugar > 80% do
  tempo numa gravação) e sugerir a linha do `ZELO_IGNORAR_<canal>` — custo zero no runtime.
  Referência automática (sem treino): BEM, memória de fundo que rebaixa a confiança de
  caixa parecida com o fundo (arXiv 2604.11714) — medir custo antes.
- [ ] Zoom em outras câmeras? Só onde houver fundo distante (canal 2: rua ao fundo).
- [ ] Reavaliar o farol e o Auto com os modelos novos (noite de 10/10).

## Desempenho — rodada 3 (10/10/2026)

- [x] **Portão de movimento** (`movimento.py`): cena parada não converte o quadro nem infere
  (reaproveita as caixas; refresco a cada 2 s). Ao vivo: detector 13,3% → 5,5% de CPU, GPU
  25% → ~0–3% (madrugada); gravações: pula 42–71% sem perder evento.
  - [ ] Medir de dia, com movimento (o ganho esperado é menor).
- [x] Painel: brotli pré-gerado no build (JS 281 → 77 KB na 1ª carga do celular) e canvas
  opaco (`alpha: false`).
- [ ] **Conversão de cor e redimensionamento na GPU** (OpenVINO PrePostProcessor com entrada
  I420/NV12 + resize + pad): a conversão YUV→BGR custa 8,9 ms de CPU por detecção (medido),
  mais o letterbox. Tirar da CPU é o maior ganho de CPU que sobrou no detector.
- [ ] A/B de propriedades do OpenVINO na GPU via `ZELO_OV_CONFIG` (ex.:
  `GPU_QUEUE_THROTTLE=LOW`, `PERFORMANCE_HINT=THROUGHPUT`): menos CPU do driver esperando
  a GPU? Medir antes de adotar.

## Desempenho — rodada 2 (09/10/2026, medido)

- Item 1 (stream de detecção mais leve): DVR **MHDX 1004-C** não serve 3º stream por RTSP
  (subtype 2 não abre); keyframe a cada 60 quadros (só-keyframe daria 0,5 det/s, inviável).
  Opção: baixar o principal de 30 para 10–15 fps no DVR (−~50–66% de decode, ~−2,5 a −3
  pts de CPU; banda quase igual pois o DVR limita a 512 kbps). **Afeta a gravação do
  DVR: decisão do usuário/cliente.**
- Item 2: Edge do painel enxuto (flags no atalho): −1 processo, ~−50 MB, CPU igual.
- Item 3: detector pela `.venv` direto (sem cmd + uv): cadeia 56 → 25 MB, 0 órfãos.
- Item 1, testado no DVR (A/B limpo, modelo travado): principal 30→15 fps (nos 3 perfis:
  normal, movimento, alarme) = detector só −0,6 pt (−9%). Não atingiu o critério (≥1,5 pt):
  **DVR mantido em 30 fps**, como estava. Backup da config em `.dvr-encode-backup-30fps.txt`.
- Item 4, teste longo 2 h: sem tendência de alta de memória (sem vazamento). CPU máquina
  12,7%, detector 6,1%, GPU 11,4%, 2,47 Mbps. 47 quedas de stream em 2 h, todas
  recuperadas sozinhas — rede via relay do Tailscale (sem conexão direta): investigar.
- Item 6, detector→gateway em binário: com 4 ao vivo, detector −1,6 pt (−20%) e gateway
  −20% (estimativa era −0,2%: o custo era base64 + JSON de ~20 KB por quadro no Python).
- Item 5, híbrido numa noite real (09/10, 18:38): canais 1, 3 e 4 em IR usaram o 26s
  (inferência 23–26 ms com 4 simultâneas), canal 2 (rua iluminada) ficou no 26n. Custo
  noturno: detector 5,9% de CPU (igual ao dia), GPU 18,4% (+7 pts), RAM +~130 MB só com
  câmera em IR. Teto 4×5 det/s com folga.
- **Conexão direta do Tailscale até o site (pendente, depende do despachante):** daqui o
  NAT é fácil (UDP ok, IPv4/IPv6); o PC do site só expõe 1 endereço e tudo passa pelo relay
  de São Paulo (~34 ms, banda limitada) — causa provável das quedas de stream. Correção no
  roteador do site: ativar UPnP ou redirecionar UDP 41641 para o desktop-mgictv7.

## Alarme (09/10/2026)

Feito: ARMAR/DESARMAR/atualizar no painel do PC e no celular, estado da central igual
em todos. Leitura real validada (desarmado, ~300 ms). **Falta testar ARMAR e DESARMAR de
verdade** — só com autorização e alguém ciente no despachante (mexe na proteção do local).

## Estilização do painel com ui-ux-pro-max (quando formos estilizar)

- Skill disponível como **plugin do usuário** (`ui-ux-pro-max:ui-ux-pro-max`,
  `ui-styling`, `design-system`); em outra máquina precisa instalar o plugin.
- A cópia em `.claude/skills/ui-ux-pro-max-skill/` (30 MB, fora do git) não é carregada
  (SKILL.md um nível fundo demais) e é redundante: decidir se apaga.
- Agente `zelo-ui` corrigido (09/10) para a skill do plugin e com a regra de estilo.
- Uso ponderado: só cor, tipografia, espaçamento, hierarquia e acessibilidade. Sem
  `backdrop-blur`, sombras grandes, animações contínuas ou gradientes animados. Medir
  CPU/RAM do Edge antes e depois de cada mudança visual.
- Já feito: removido `backdrop-blur` do cabeçalho e a lib `tw-animate-css` (não usada):
  CSS 18,3 → 15,1 KB.

## Otimizações de desempenho (09/10/2026)

Feitas e medidas (A/B, mesmas condições): gateway só em 127.0.0.1; pré-processamento no
OpenVINO (inferência −38% no 26n, −44% no 26s, caixas idênticas); decode com 1 thread
(detector −15% CPU, −178 MB); ao vivo binário + canvas fora do React (−25% de bytes).
Rejeitada: decode na GPU d3d12va (CPU da máquina não cai, +180 MB).

Item 5 feito: atalho = `turbo run build` + `node dist` (turbo sai após o build):
−145 MB de RAM e partida ~1 s mais rápida que `turbo run start`, 0 órfãos.

Item 6, avaliação feita: dois painéis abertos **não dobram** o consumo do PC. Mesma
câmera nos dois = custo extra ~0 (1 conexão RTSP, 1 JPEG por quadro, gateway monta o
binário uma vez); câmeras diferentes = custo de cada câmera a mais (~0,5–1 pt de CPU),
igual a um painel só.

PWA feito (09/10): manifest, ícones, service worker (só fora do localhost), cache de 1
ano nos assets; `tailscale serve --https=10000` → gateway (só tailnet; portas 443/8443 já
tinham configs antigas, sem nada rodando, não mexidas). Fotos aos painéis em JPEG
(~117 KB as 4) em vez de PNG (~554 KB); PNG continua em disco.
Pendente: testar no iPhone do usuário; decidir quem pode acessar (hoje: tailnet do
despachante + compartilhamento) — ACL da porta 10000 ou PIN no painel.

## Painel sob demanda (feito em 09/10/2026)

Câmeras fechadas por padrão (cada uma com o último quadro em PNG, tirado só ao
encerrar o ao vivo dela), uma câmera ao vivo por vez ou todas, detecção em até 4
câmeras escolhidas (vale com o painel fechado). Medido em 10 min contra as 4 ao vivo:
CPU da máquina 23,1% → 12,2%, detector 11,0% → 7,9%, Edge 1,3% → 0,2%, internet
do cliente 3,33 → 2,47 Mbps, conexões com o DVR 8 → 4; GPU igual (12%).

Próximos:
- **RAM do Edge (~600 MB estável)** é o próprio navegador (9 processos), não a
  página: testar flags do Edge (`--renderer-process-limit=1`, desligar recursos
  em segundo plano) ou um painel mais leve.
- **"Todas ao vivo" ainda re-renderiza o App a cada quadro** (48/s): desenhar os
  quadros fora do estado do React (ref + requestAnimationFrame).
- Lista de detecções recentes ("PESSOA · Canal 2 · há 12 s"), se o usuário quiser.

## Relatório geral (feito)

`docs/relatorio-2026-10-08.md`: driver, bench, INT8, teste de folga, bugs
corrigidos, falsos positivos, comparação 26n × 26s × híbrido, prós e contras,
rollback e pendências.

## Falsos positivos de veículo (resolvido em 08/10/2026)

Placa "MATERIAIS ELÉTRICOS" = CARRO (canal 2), luminoso = CARRO (canal 1, às
vezes), bicicleta parada = MOTO (canal 3). O modelo erra **com convicção** (nota
até 0,86) e a classe vencedora não muda olhando as 80 classes do COCO, então nem
limiar nem decodificação resolvem.

Solução: `ZELO_IGNORAR_<canal>=x,y,w,h;...` no `.env` descarta a detecção que
sobrepõe ≥50% uma caixa de falso positivo conhecida (`camera._filtra`). Veículos
reais passando na frente da placa continuam detectados (conferido com carro e
moto nos frames gravados). Caixas medidas pela mediana nos frames de calibração.

Melhoria possível: marcar/desmarcar a caixa a ignorar clicando nela no painel, em
vez de editar o `.env`.

## Caminhonete não detectada à noite (resolvido com o híbrido)

Canal 3 em IR: o 26n vê a caminhonete como "oven" (0,81). O 26s INT8 acerta
13 de 15 frames. `ZELO_MODEL_NOITE=yolo26s_int8` usa o 26s só nos canais em IR,
carregado sob demanda; de dia o custo é igual ao do 26n. Detalhes e números no
relatório.

Falta: observar uma noite real com o DVR (troca dia→noite→dia por canal).

## Teste de folga de 30 min (feito em 08/10/2026, 18:51–19:21)

INT8, `hibrido`, 12 fps, 5 det/s, painel no Edge (`scripts/medir.ps1` + cliente WS):

- **CPU:** máquina média 28% (p95 51%, picos de 79%); detector 11%; gateway 0,3%.
- **Sem fila:** atraso detector→painel médio 2–3 ms, máximo 78 ms; ~11,5 fps nos 4 canais.
- **Reinício do detector:** processo morto às 19:05:40, os 4 canais voltaram em 10 s.
- **RAM:** detector ~575 MB, gateway ~49 MB, cadeia turbo/pnpm/uv ~200 MB,
  **Edge do painel ~710 MB**. Máquina com 150–1000 MB livres (de 7,9 GB).
- **Bug achado e corrigido:** com o painel minimizado o Edge congela a página,
  e o gateway acumulava os frames não lidos na memória (29 → 620 MB em 15 min).
  Agora descarta frames de cliente com mais de 1 MB pendente (`apps/gateway/src/index.ts`).

Ainda falta:
- Ver a reconexão RTSP depois de uma queda real de rede (o subnet router do site
  caiu às 18:17, mas o teste foi encerrado antes de ele voltar).
- RAM do painel no Edge (~710 MB, mais que o detector): investigar (decodificação
  dos JPEG base64, canvas, flags do Edge).
