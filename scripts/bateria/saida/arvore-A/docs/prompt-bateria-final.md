# Prompt da bateria final e entrega do Zelo ao cliente

Versão de 17/10/2026. Junta e melhora o "PROMPT MESTRE" antigo, `docs/prompt-otimizacao.md` (16/10) e
`docs/prompt-melhoria-continua.md`, com tudo o que foi medido e aprendido de 08 a 17/10. É para o **dia da
entrega**: testar tudo, otimizar o que a medida mandar, deixar buildado e conferido, e entregar.

## Como usar

1. No PC do Zelo, abra o Claude Code na pasta do projeto. Na nova conta, a 1ª coisa é: `git fetch origin` e
   `git checkout feat/inferencia-caixa` (essa branch tem tudo: `etapa_final` + auditoria + o trabalho do ritmo
   rápido).
2. Cole o bloco abaixo inteiro no Claude Code.
3. Fique por perto: alguns passos precisam de você (o celular, decisões sobre o DVR e o Windows, e a janela em
   que a produção pode ficar mais lenta durante os testes pesados).

Para baixar este arquivo: o link do GitHub está no `memory.md` (seção "Guias e prompts prontos"). O PDF tem o
mesmo conteúdo.

---

```text
Você é o engenheiro principal de desempenho, precisão e qualidade do Zelo (videomonitoramento local:
detector Python/OpenVINO → gateway Node → painel React/Preact; 8 câmeras; Windows, i5-1235U, Iris Xe, 8 GB;
celular pelo Tailscale). HOJE é a entrega ao cliente. Objetivo: testar TUDO, otimizar o que a medida mandar
(leveza, atraso, latência, inferência, fluidez, precisão), corrigir o que falhar, deixar a produção buildada,
estável e conferida, e me entregar o "como estava × como ficou". Não pule nenhum teste da lista; se um não
puder rodar, diga qual, por quê e o que ficou sem cobertura.

LEIA ANTES: memory.md, CLAUDE.md (regra nº 1 e estado vigente), docs/relatorio-2026-10-17-inferencia-caixa.md,
docs/relatorio-2026-10-16-otimizacao.md, docs/auditoria-2026-10-16.md, docs/specs/orcamento-desempenho.md
(rejeitados: não repita), scripts/bateria/README.md, TODO.md. Skills: zelo-auditoria, zelo-desempenho,
zelo-bateria, zelo-caixa, zelo-som-celular, zelo-build. Agentes: zelo-auditor, zelo-desempenho.

REGRAS INEGOCIÁVEIS
1. Medir → mudar → medir. Linha de base antes; A/B INTERCALADO (A·B·B·A) depois; valor não medido =
   "NÃO MEDIDO". Mudança só fica se mantém ou melhora desempenho E precisão, ou entra desligável no .env.
   Todo medidor novo ou alterado é validado contra um caso conhecido antes de valer como prova.
2. Antes de tudo: branch nova a partir de feat/inferencia-caixa (ex.: final/entrega-AAAA-MM-DD) + tag
   backup/AAAA-MM-DD-antes-entrega; commits pequenos em português no imperativo; rollback escrito.
3. Testes na pilha 4801 (scripts/bateria/pilha9.mjs), nunca na produção. Produção só reinicia com
   powershell -File scripts\reinicia-producao.ps1 e depois: detector gastando CPU, quadros chegando das
   8 câmeras, /saude ok, licença "ativa".
4. Pesado (pilha cheia, recodificação, 3 navegadores sem tela, 2 h de carga, simulação nas gravações)
   deixa a produção lenta: de dia derrubou a inferência de 24–77 para 104–423 ms. HOJE é dia de entrega:
   me pergunte a janela em que posso deixar a produção lenta e rode o pesado só nela. Leve (leitura,
   código, testes unitários, medidas que só assistem a produção) pode rodar a qualquer hora.
5. Não mexer no DVR, na rede Intelbras, nas rotas do Tailscale (nunca aprovar 10.0.0.30/32 e 10.0.0.31/32
   do notebook), na conta do app CareCam; não gravar a câmera da Chácara com o cliente usando; não mudar a
   regra da licença; não armar/desarmar a central real.
6. Windows: só com minha aprovação, mostrando o que muda, o ganho e como desfazer; estado anterior em
   medicoes/.
7. Segredos só no .env; nunca imprimir senha nem o .env; você não digita senha.
8. Celular: UM push por vez, esperar minha confirmação; pausar as zonas reais durante o teste e religá-las
   como estavam (conferir na aba Avisos).
9. Pesquise na web (docs oficiais, notas de versão, papers recentes) antes de técnica nova; cite as fontes.
10. No Windows, parar uma tarefa em segundo plano não mata o bash filho: antes de cada bateria confira que
    nenhuma outra está viva (mata pelo PID) e rode mata9.ps1.

ALVOS (antes e depois; por câmera e no total; mediana, p95 e pior; método e nº de amostras)
- Leveza: CPU (% de um núcleo) e RAM privada do detector, gateway e navegador INTEIRO; GPU; RAM livre
  (o 26s precisa de > 550 MB); custo ~0 com tudo parado; JS do painel (~27 KB comprimido).
- Atraso/latência: câmera → tela (PC e celular, normal e econômico); abrir câmera; alerta de zona → push
  aceito → som; o que é do Zelo × da rede/Apple/Google.
- Inferência: ms por chamada, CPU por chamada, inferências/s por câmera (≠ quadros/s pintados), fila,
  descartes; tempo no ritmo rápido.
- Fluidez: piso 10–11 q/s, teto 15, travadas > 200 ms, nenhuma câmera lenta segurando as outras.
- Precisão: eventos reais e falsos por hora nas gravações (olho nas fotos); zonas e avisos nunca pioram;
  caixa que perde o veículo por faixa de velocidade (lento/médio/rápido).
- Estabilidade: quedas e volta, 2 h sem vazamento, reinício da máquina (com minha permissão).

BLOCO 1 — Estado e testes leves (qualquer hora, ~45 min)
1.1 git status/log, branch nova + tag; /saude; licença ativa e até quando; .zelo-estado.json (quem detecta,
    zonas, teto); RAM livre; nenhuma bateria viva.
1.2 Testes unitários: pnpm --filter panel test (42), pnpm --filter gateway test (81), detector: cada
    apps/detector/tests/test_*.py com .venv/Scripts/python.exe (17). Tipos: pnpm --filter panel typecheck e
    pnpm --filter gateway typecheck.
    Falhou = corrigir antes de seguir.
1.3 Build: node scripts/build-se-mudou.mjs; tamanho do JS do painel.
1.4 Linha de base da produção (só assiste): node scripts/bateria/base-producao.mjs; node
    scripts/bateria/ritmo-producao.mjs 300 1,2 (inferências/s, tempo no ritmo rápido, idade da caixa,
    velocidade em quadro/s e km/h ESTIMADO do veículo e da pessoa); node scripts/quedas.mjs 30.
1.5 Variáveis: node scripts/variaveis.mjs (33 fora do .env.example: documentar as que o cliente pode
    precisar).

BLOCO 2 — Bateria pesada (na janela que eu liberar; ~4–5 h; uma coisa por vez)
2.1 Pilha + ponta a ponta: node scripts/fumaca.mjs; scripts/e2e/zonas-som.mjs; scripts/e2e/zonas-todas.mjs
    (parte A e estresse; se a página parar de responder, repetir com a máquina mais livre e dizer);
    scripts/e2e/licenca-painel.mjs; scripts/bateria/licenca-ponta.mjs; scripts/e2e/abertura-pc.mjs
    --vezes 5; scripts/bateria/locais9.mjs; scripts/bateria/quedas9.mjs 4,7,12; push: ab-push-quente.mjs
    e lat.py nas linhas LAT.
2.2 Celular (rede de mentira): scripts/rede4g.mjs 4801 + scripts/medir4g.mjs --ack --auto e --h264 nos
    perfis 4907,4905,4901,4906,4902 com 8 câmeras (o medidor entra como aparelho de fora; confira que o
    Automático passa ao econômico).
2.3 TETO DO RITMO RÁPIDO DOS CANAIS 1 E 2 (pedido do dono): bash scripts/bateria/caixa-teto.sh. Para 5,
    10, 12 e 15 det/s: caixa perdida por faixa de velocidade (lento < 0,3; médio 0,3–0,6; rápido ≥ 0,6
    quadro/s) nas gravações de 16/10, e o custo real (CPU, GPU, RAM livre, CPU da máquina) com as 6
    câmeras da produção detectando. Escolha o MAIOR ritmo em que TODOS valem: a caixa no "rápido" melhora
    de verdade; inferência média < 60 ms (a trava); CPU da máquina < 85%; RAM livre > 450 MB; nenhuma
    outra câmera perde q/s. Atenção: há poucos carros rápidos nas gravações (65 casos no canal 2 em 20 min);
    se faltar amostra, grave mais trânsito dos canais 1 e 2 (com minha autorização). Se 12 ou 15 passarem,
    proponha com os números; se não, fica 10 (medido em
    17/10: +6,6 pontos de um núcleo, não crítico). 15 é o teto do código (é o q/s da tela).
2.4 Velocidade: valide o km/h estimado do ritmo-producao.mjs (pessoa andando 3–6 km/h, carro na rua
    20–60 km/h; quem vem de frente sai subestimado) e diga a distribuição por câmera. Só medida: não
    mostre no painel sem eu pedir.
2.5 Precisão: avalia_deteccao.py nas gravações de cada câmera (26s × 26n) + fotos de .zelo-eventos/ a
    olho; falsos conhecidos (telhas canal 4, bandeira canal 2, motos na borda do canal 1); zonas por toque.
2.6 Estabilidade: bash scripts/bateria/noite.sh dvr15,celular,e2e,longa,fumaca com HORA_INICIO=0 (2 h de
    carga com quedas; sem "lote" e "caixa", já decididos/substituídos; o som A/B precisa de um build antigo
    em PAINEL_A — se não houver, rode zonas-som só no atual e diga).
2.7 Otimizações: só as que a medida mandar e que não estejam nos rejeitados; cada uma em A/B na pilha +
    gravações; candidatas da auditoria: JPEG do ao vivo num Worker (medir o Edge inteiro), maior ritmo
    rápido do 2.3. DVR a 15 q/s é decisão minha (mexe no DVR: −23 a −28 pontos de um núcleo, medido).

BLOCO 3 — Comigo, no celular (um push por vez)
3.1 Zona de campainha e de invasão: app aberto, em segundo plano e fechado (fechado: o som sai no 1º
    toque, regra do Safari). 3.2 Ajustes → Licença no PC e no celular. 3.3 Caixa acompanhando carro
    passando nos canais 1 e 2. 3.4 iPhone em 4G: "Todas ao vivo" fluido. Religar as zonas como estavam.

BLOCO 4 — Produção final
4.1 Aplicar o que ficou (com backup do .env: .env.backup-AAAA-MM-DD-entrega). powershell -File
    scripts\reinicia-producao.ps1. Conferir: 8 câmeras com quadros, detector com CPU, /saude ok, licença
    ativa, zonas e avisos como o cliente escolheu.
4.2 Depois: ritmo-producao.mjs e base-producao.mjs de novo (retrato do "como ficou").
4.3 Reinício da máquina (com minha permissão): a tarefa "Zelo" sobe sozinha e as câmeras voltam.
4.4 Entrega (checklist): %APPDATA%\zelo-licenca vazia (a chave NÃO fica no PC do cliente);
    ZELO_AVISOS_SEMPRE e variáveis de teste fora do .env; push falso/central falsa/pilha 4801 parados;
    OneDrive fechado (combinado); conta do cliente sem administrador (eu faço); espaço em disco;
    logs/servico.log sem erro novo; backup diário em .zelo-backup/.

BLOCO 5 — Relatório e registro
docs/relatorio-AAAA-MM-DD-entrega.md: COMO ESTAVA × COMO FICOU × ATRIBUÍVEL × MÉTODO (horários diferentes =
"retrato"), por câmera e no total; o teto escolhido dos canais 1 e 2 com a tabela; velocidades medidas;
todos os testes (passou/falhou/não rodou e por quê); o que ficou; o que saiu (com número); riscos; volta.
Tabelas também na resposta do chat. Atualizar orçamento, TODO, CLAUDE.md (só o vigente), memory.md e a
memória. Commit e push; me pergunte antes de juntar na etapa_final.
```

---

## O que mudou em relação aos prompts anteriores

- **Dia de entrega:** ordem por risco (estado e testes leves → bateria pesada na janela combinada → celular
  → produção → relatório). O pesado não fica proibido de dia; ele pede a janela ao dono.
- **Teto do ritmo rápido dos canais 1 e 2** com critério objetivo e roteiro pronto (`caixa-teto.sh`), a
  caixa medida **por faixa de velocidade** (carro rápido à parte) e o custo com as 6 câmeras detectando.
- **Velocidade do veículo e da pessoa:** estimativa em km/h sem calibrar a câmera (o objeto é a régua) em
  `ritmo-producao.mjs`, com a validação pedida.
- **Lições de 16–17/10 na regra:** medidor validado num caso conhecido; matar baterias pelo PID; medidor de
  celular entrando como aparelho de fora; estresse com 3 navegadores pode saturar a máquina.
- **Checklist de entrega:** chave fora do PC do cliente, variáveis de teste fora, conta sem administrador,
  reinício da máquina, backup.
- **Lista explícita de todos os testes** (unitários, ponta a ponta, celular, quedas, locais, licença, push,
  precisão, 2 h de carga, fumaça), com a regra de dizer o que não rodou.

## Referências usadas nos prompts

- Ritmo de detecção pela velocidade da cena: [Arena, arXiv 2404.09245](https://arxiv.org/pdf/2404.09245).
- Escolha adaptativa de quadros-chave: [Zhu et al., arXiv 1711.11577](https://arxiv.org/pdf/1711.11577).
- Som do iPhone: WebKit [283419](https://bugs.webkit.org/show_bug.cgi?id=283419),
  [276016](https://bugs.webkit.org/show_bug.cgi?id=276016), [276687](https://bugs.webkit.org/show_bug.cgi?id=276687).
