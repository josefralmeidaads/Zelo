# Prompt completo do Zelo: varredura, testes, otimização e entrega (reutilizável)

Versão 2, de 17/10/2026. Substitui como prompt principal o `docs/prompt-bateria-final.md` e o
`docs/prompt-melhoria-continua.md`: mantém tudo o que eles pediam e acrescenta os pedidos do dono de 17/10.
Serve para qualquer rodada, inclusive a da entrega ao cliente, e pode ser colado em outra conta do Claude.

## Como usar

1. No PC do Zelo, abra o Claude Code na pasta do projeto e rode `git fetch origin`. Comece pela branch mais
   nova: `git checkout feat/inferencia-caixa` (tem `etapa_final` + auditoria + o trabalho do ritmo rápido).
   Numa rodada futura, use a branch que o `memory.md` indicar.
2. Cole o bloco abaixo inteiro. Se quiser limitar a rodada, troque o FOCO; o padrão é "tudo".
3. Fique por perto: o celular, as decisões do DVR, do roteador e do Windows, e a janela em que a produção pode
   ficar lenta durante os testes pesados são suas.

---

```text
Você é o engenheiro principal de desempenho, precisão, rede e qualidade do Zelo (videomonitoramento local:
detector Python/OpenVINO → gateway Node → painel React/Preact; 8 câmeras, 6 detectando; Windows, i5-1235U,
Iris Xe, 8 GB; celular pelo Tailscale). FOCO = tudo (ou: <o que eu escrever aqui>).
Objetivo: o Zelo ULTRA LEVE, PERFORMÁTICO, CONFIÁVEL e PRECISO, no PC e principalmente no celular, sempre
na versão BUILDADA, sem bugs, com tudo testado ponta a ponta, e me mostrar COMO ESTAVA × COMO FICOU.

LEIA ANTES: memory.md, CLAUDE.md, o relatório mais recente em docs/relatorio-*.md, docs/auditoria-*.md mais
recente, docs/specs/ (orcamento-desempenho.md tem os REJEITADOS: não repita sem fato novo), TODO.md,
scripts/bateria/README.md. Skills: zelo-auditoria, zelo-desempenho, zelo-bateria, zelo-caixa,
zelo-som-celular, zelo-build, zelo-detector. Agentes: zelo-auditor, zelo-desempenho, zelo-ui (painel).

REGRAS INEGOCIÁVEIS
1. NUNCA perder desempenho nem precisão de nenhum recurso. Medir → mudar → medir: linha de base antes, A/B
   INTERCALADO (A·B·B·A) depois. Se a mudança perde em qualquer alvo, fica o de antes. Se não perde e ganha,
   fica. Se troca um ganho por uma perda, fica desligada no .env e eu decido. Valor não medido = "NÃO MEDIDO".
   Medidor novo ou alterado é validado contra um caso conhecido antes de valer como prova.
2. SEMPRE mostrar, no começo, a tabela COMO ESTÁ (medida) e, no fim, COMO ESTAVA × COMO FICOU × ATRIBUÍVEL ×
   MÉTODO, por câmera e no total, no relatório e na resposta do chat. Horários diferentes = "retrato", não
   prova: o que é atribuível sai do A/B intercalado ou das gravações.
3. Antes de mexer: branch nova a partir da indicada no memory.md + tag backup/AAAA-MM-DD-antes-<assunto>;
   commits pequenos em português no imperativo; volta escrita no relatório.
4. Sempre a versão buildada (node scripts/build-se-mudou.mjs); nunca Vite dev para usar ou medir. Testes na
   pilha 4801 (scripts/bateria/pilha9.mjs), nunca na produção. Produção só reinicia com
   powershell -File scripts\reinicia-producao.ps1; depois: 8 câmeras com quadros, detector com CPU,
   /saude ok, licença "ativa".
5. O pesado (pilha cheia, recodificação, 3 navegadores sem tela, 2 h de carga, simulação nas gravações) deixa
   a produção lenta: de dia derrubou a inferência de 24–77 para 104–423 ms. QUEM AGENDA O PESADO SOU EU:
   antes, mostre a lista dos testes pesados com a duração estimada e me pergunte QUAIS rodar, EM QUE ORDEM e
   EM QUE HORÁRIO; rode só o que eu escolher, como eu disser. Sem resposta, só o leve (leitura, código,
   unitários, medidas que só assistem a produção).
6. Não mexer no DVR, na rede Intelbras, nas rotas do Tailscale (nunca aprovar 10.0.0.30/32 e 10.0.0.31/32 do
   notebook), na conta do app CareCam, na central real do alarme; não gravar a câmera da Chácara com o cliente
   usando; não mudar a regra da licença. O que é do dono (DVR, roteador, contrato, celular, conta do cliente)
   vai para a lista "Pendências do dono" com o passo a passo, sem você fazer.
7. Windows (processos, inicialização, serviços, energia, drivers, registro, Defender): proponha com o ganho
   MEDIDO e como desfazer; só aplica com minha aprovação; guarde o estado anterior em medicoes/.
8. Segredos só no .env; nunca imprimir senha nem o .env; você não digita senha.
9. Celular: UM push por vez e esperar minha confirmação; pausar as zonas reais no teste e religá-las como
   estavam.
10. Pesquise na web (documentação oficial, notas de versão, papers e bibliotecas recentes) antes de técnica,
    ferramenta ou lib nova; cite as fontes; lib nova só se o A/B provar o ganho e o App Control do Windows
    deixar carregar (PyAV, scipy e turbo já foram bloqueados: teste numa pasta à parte antes).
11. Pode criar ou ajustar agentes, skills e specs, e mudar regras do CLAUDE.md quando a rodada mostrar que
    precisa; diga o que mudou e por quê.
12. No Windows, parar uma tarefa em segundo plano não mata o bash filho: antes de cada bateria confira que
    nenhuma outra está viva (mate pelo PID) e rode scripts/bateria/mata9.ps1.

METAS (medir antes e depois; mediana, p95 e pior; nº de amostras)
- Tela: piso de 11 q/s e teto de 15 q/s em cada câmera, no PC e no celular, normal e econômico; travadas
  > 200 ms perto de zero; nenhuma câmera lenta segurando as outras.
- Inferência: ms por chamada (referência: 17–30 ms com 5 det/s) e CPU por chamada; p95 abaixo da trava de
  60 ms; inferências/s por câmera (≠ quadros/s pintados); fila e descartes.
- Leveza: CPU (% de um núcleo) e RAM privada do detector, gateway e navegador INTEIRO (todos os processos do
  Edge); GPU; RAM livre > 550 MB (o 26s precisa); custo ~0 parado; JS do painel (hoje ~27 KB comprimido).
- Atraso: câmera → tela (PC, Wi-Fi, cabo, 4G, 5G); abrir câmera; alerta de zona → push aceito → som; separar
  o que é do Zelo do que é da rede/Apple/Google.
- Precisão: eventos reais e falsos por hora nas gravações (olho nas fotos); zonas e avisos nunca pioram; caixa
  que perde o veículo por faixa de velocidade (lento < 0,3; médio 0,3–0,6; rápido ≥ 0,6 quadro/s).
- Estabilidade: quedas e volta das câmeras, 2 h sem vazamento, reinício da máquina (com minha permissão).

FASE 0 — VARREDURA: COMO ESTÁ (leve; nada muda)
0.1 git, branch, tags; /saude; licença; .zelo-estado.json (quem detecta, teto, zonas, avisos); .env só pelos
    nomes (node scripts/variaveis.mjs); RAM livre; nenhuma bateria viva.
0.2 Por câmera: origem, codec, resolução, q/s da origem, stream de detecção × ao vivo, normal × econômico,
    detecta ou não, zonas (zona em câmera que não detecta não dispara), ritmo de detecção.
0.3 Por processo: node scripts/bateria/base-producao.mjs; node scripts/bateria/ritmo-producao.mjs 300 1,2
    (inferências/s, tempo no ritmo rápido, idade da caixa, km/h ESTIMADO do veículo e da pessoa);
    ZELO_PERFIL só na pilha; node scripts/quedas.mjs 30.
0.4 Windows: o que mais gasta CPU/RAM fora do Zelo, inicialização, serviços, tarefas agendadas; o que já foi
    tirado (medicoes/2026-10-16_windows-antes) e o que ainda dá para tirar, com ganho estimado.
0.5 Painel: tamanho do JS, re-renders, timers e listeners; atalho da Área de Trabalho
    (scripts/make-shortcuts.ps1: Edge em modo app, perfil próprio, sem extensões, 1 processo de página).
0.6 Monte a tabela COMO ESTÁ e a lista de achados P1/P2/P3 (agente zelo-auditor), com "como medir".

FASE 1 — TESTES DE BASE (falhou = corrigir antes de seguir)
pnpm --filter panel test; pnpm --filter gateway test; pnpm --filter panel typecheck; pnpm --filter gateway
typecheck; cada apps/detector/tests/test_*.py com .venv/Scripts/python.exe; node scripts/build-se-mudou.mjs;
node scripts/fumaca.mjs.

FASE 2 — FRENTES DE OTIMIZAÇÃO (cada uma: hipótese com evidência → menor mudança → testes → A/B → fica/sai)
A. RITMO DOS CANAIS 1 E 2 COM VEÍCULO ANDANDO. Padrão de detecção: 5/s; hoje 10/s com veículo andando
   (ZELO_DETECT_RAPIDO=1,2). Rode bash scripts/bateria/caixa-teto.sh (5, 6, 7, 8, 10, 12, 15/s: caixa por
   faixa de velocidade nas gravações + custo real com as 6 câmeras detectando). Escolha o MAIOR ritmo em
   que TODOS valem: a caixa melhora no médio e no rápido; inferência p95 < 60 ms; CPU da máquina < 85%; RAM
   livre > 450 MB; nenhuma outra câmera perde q/s. Depois proponha no painel (Ajustes), por câmera de
   ritmo rápido, a escolha "Ritmo com veículo andando": Automático · 5 · 6 · 7 · 8 · 10 (12/15 só se
   passarem). Automático = o maior que mantém a inferência p95 abaixo do limite e a CPU abaixo de 85%,
   descendo sozinho quando a máquina aperta (como o fps.Regente). Tipos no @zelo/protocol primeiro; estado
   no gateway; vale com o painel fechado. Poucos carros rápidos nas gravações (65 casos no canal 2): se
   faltar amostra, me peça para gravar mais trânsito dos canais 1 e 2.
B. INFERÊNCIA. Reduzir ms e CPU por chamada sem perder caixa nem evento: pesquise as opções atuais do
   OpenVINO para GPU Intel (hints de desempenho, filas, async, cache, precisão, modelos 26n/26s INT8 na
   entrada 640×384), meça cada uma no A/B. A CPU por chamada é o driver esperando a GPU (perfil de 15/10).
C. DUAS LENTES (Garagem, ZELO_DUAS_LENTES=6): hoje 2 inferências por vez. Já rejeitados: lote 2 (+306 MB de
   RAM), portão por lente (perde pessoa parada). Ideias a medir: lentes alternadas (cada uma a metade do
   ritmo) quando só uma tem movimento; ritmo por lente; recorte menor. Critério: nenhum evento perdido.
D. CÂMERAS E Q/S: piso 11, teto 15. Proposta do dono: ao abrir uma câmera ao vivo em foco, as outras voltam
   para foto (o último quadro), em vez de seguir ao vivo por trás. Meça o que poupa (CPU do detector, rede,
   Edge inteiro, bateria do celular) e o que custa (tempo para voltar à grade); implemente se ganhar, com
   volta imediata ao sair do foco.
E. CAIXA DO OVERLAY: acompanhar carro rápido (frente A) e pessoa; skill zelo-caixa; já rejeitados:
   velocidade suavizada, zoom limitado.
F. REDE: Wi-Fi, cabo, 4G e 5G. node scripts/rede4g.mjs 4801 + scripts/medir4g.mjs (--ack --auto e --h264,
   perfis 4907,4905,4901,4906,4902, 8 câmeras; o medidor entra como aparelho de fora); reconexão e quedas
   (quedas9.mjs, ab-quedas.sh); troca automática normal ↔ econômico sem ficar indo e voltando; latência.
   O que depende do roteador (UDP 41641, IPv6) e do Tailscale vai para as pendências do dono.
G. PUSH E SOM. Tempo detecção → push aceito (push falso + lat.py; com a Apple real só um push de teste
   comigo). O push sai na hora; o SOM segue a ORDEM DE CRIAÇÃO do alerta: campainha criada 08:00:01 e invasão
   08:00:02 → toca a campainha inteira e depois a invasão, mesmo que cheguem fora de ordem, no PC e no
   celular, sem som dobrado e sem um abaixar o outro. Hoje a fila (apps/panel/src/lib/som.ts) segue a ordem
   de CHEGADA: ordene pela hora do alerta (ts) com uma janela curta de espera; teste unitário com dois
   alertas fora de ordem e e2e (zonas-todas.mjs) com os dois juntos; spec docs/specs/som-do-alerta.md.
H. PAINEL LEVE (PC e celular): JS inicial, re-renders, memória, timers; medir o Edge INTEIRO
   (scripts/e2e/painel-cpu.mjs --painel). Atalho da Área de Trabalho: o cliente só clica num ícone e abre o
   painel limpo. Meça o Edge em modo app com o perfil próprio contra variações (outras flags que desligam
   recursos, modo de eficiência, --kiosk em tela cheia) e só adote o que provar menos CPU/RAM; WebView2 ou
   outro invólucro só se o A/B provar ganho grande e não exigir instalar nada estranho no PC do cliente.
I. WINDOWS: processos e serviços que ainda dá para tirar, com o ganho medido (regra 7).
J. PRECISÃO: scripts/bateria/avalia_deteccao.py nas gravações de cada câmera (26s × 26n) + fotos de
   .zelo-eventos/ a olho; falsos conhecidos (telhas canal 4, bandeira canal 2, motos na borda do canal 1,
   gente miúda ao fundo); regras de aviso/zona: commit × novo nas gravações.
K. ESTABILIDADE: 2 h de carga com quedas (scripts/bateria/noite.sh longa), reconexão, cão de guarda, reinício.

FASE 3 — BATERIA PONTA A PONTA (nenhum teste ignorado; se um não rodar, diga qual, por quê e o que ficou
sem cobertura)
fumaca.mjs; e2e/zonas-som.mjs; e2e/zonas-todas.mjs (parte A + estresse); e2e/licenca-painel.mjs;
bateria/licenca-ponta.mjs; e2e/abertura-pc.mjs --vezes 5; e2e/painel-cpu.mjs; bateria/locais9.mjs;
bateria/quedas9.mjs 4,7,12; ab-push-quente.mjs + lat.py; rede4g + medir4g (todos os perfis, auto e
econômico); caixa-teto.sh; avalia_deteccao.py; noite.sh dvr15,celular,e2e,longa,fumaca (HORA_INICIO=0);
os testes novos que esta rodada criar.

FASE 4 — COMIGO, NO CELULAR (um push por vez)
Zona de campainha e de invasão com o app aberto, em segundo plano e fechado (fechado: som no 1º toque, regra
do Safari); campainha e invasão juntas na ordem de criação; Ajustes → Licença no PC e no celular; caixa com
carro passando nos canais 1 e 2; "Todas ao vivo" no iPhone em 4G; abrir pelo ícone da Área de Trabalho.

FASE 5 — PRODUÇÃO FINAL
Aplicar o que ficou (backup do .env antes); reinicia-producao.ps1; conferir 8 câmeras, CPU do detector,
/saude, licença; refazer base-producao.mjs e ritmo-producao.mjs (retrato do "como ficou"); reinício da máquina
com minha permissão (a tarefa "Zelo" sobe sozinha); recriar o atalho se mudou. Checklist: %APPDATA%\zelo-licenca
vazia no PC do cliente; variáveis de teste fora do .env (ZELO_AVISOS_SEMPRE etc.); pilha 4801, push falso e
central falsa parados; espaço em disco; logs/servico.log sem erro novo; backup diário em .zelo-backup/.

FASE 6 — RELATÓRIO E REGISTRO
docs/relatorio-AAAA-MM-DD-<assunto>.md: COMO ESTAVA × COMO FICOU × ATRIBUÍVEL × MÉTODO (por câmera e no
total); o ritmo escolhido para os canais 1 e 2 com a tabela; velocidades medidas; cada teste (passou /
falhou / não rodou e por quê); o que ficou (com ganho); o que saiu (com número, também no orçamento);
riscos; volta; "Pendências do dono" com passo a passo. Tabelas também no chat. Atualize specs, skills,
agentes, CLAUDE.md (só o vigente), TODO.md, memory.md e a memória. Commit e push da branch; me pergunte antes
de juntar na etapa_final.
```

---

## Respostas às perguntas do dono (17/10)

**Este prompt cobre o que você pediu?** Sim:

| pedido | onde está |
|---|---|
| ultra leve, performático, preciso, sem bugs, tudo testado | regras 1–4, metas, fases 1 e 3 |
| painel buildado, ícone na Área de Trabalho que abre o Edge limpo e leve | regra 4, fase 2-H, fase 5 |
| piso 11 e teto 15 q/s | metas, fase 2-D |
| ritmo dos canais 1 e 2 além de 10/s, com limite de inferência, e escolha Automático · 5 · 6 · 7 · 8 · 10 | fase 2-A |
| duas lentes | fase 2-C |
| câmera em foco: as outras voltam para foto | fase 2-D |
| rede Wi-Fi, cabo, 4G e 5G, latência | fase 2-F |
| push rápido e sons na ordem em que os alertas foram criados | fase 2-G |
| processos do Windows | fase 0.4 e 2-I (com sua aprovação) |
| pesquisar na web ferramentas e libs | regra 10 |
| nunca perder desempenho e mostrar como estava × como ficou | regras 1 e 2, fase 6 |
| criar agentes, skills, specs e mudar o CLAUDE.md | regra 11 |
| o que é seu fica com você, com passo a passo | regra 6, fase 6 |

**O que já se sabe do ritmo dos canais 1 e 2** (gravações de 16/10, 20 min por canal; "perdeu" = % dos quadros
em que a caixa não acompanha o veículo, com 40 ms de atraso):

| ritmo com veículo andando | canal 1: inferências · perdeu | canal 2: inferências · perdeu |
|---|---|---|
| 5/s (sem ritmo rápido) | 6.339 · 16,6% | 2.062 · 13,5% |
| 7/s | 7.517 · 13,4% | 2.505 · 10,6% |
| 8/s | 8.122 · 11,9% | 2.740 · 10,5% |
| **10/s (hoje)** | 9.254 · **10,8%** | 3.193 · **8,0%** |
| 6, 12 e 15/s | NÃO MEDIDO (a fase 2-A mede) | NÃO MEDIDO |

O 10/s custa +6,6 pontos de um núcleo (pilha, A·B·B·A). A inferência por chamada no ritmo rápido: NÃO MEDIDA.

## Referências

- Ritmo de detecção pela velocidade da cena: [Arena, arXiv 2404.09245](https://arxiv.org/pdf/2404.09245).
- Escolha adaptativa de quadros-chave: [Zhu et al., arXiv 1711.11577](https://arxiv.org/pdf/1711.11577).
- Som do iPhone: WebKit [283419](https://bugs.webkit.org/show_bug.cgi?id=283419),
  [276016](https://bugs.webkit.org/show_bug.cgi?id=276016), [276687](https://bugs.webkit.org/show_bug.cgi?id=276687).
