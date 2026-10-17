# Prompt de melhoria contínua do Zelo (reutilizável)

Para cada nova rodada de **otimização, desempenho, precisão, detecção, correções e testes**. Substitui o uso
avulso de `docs/prompt-otimizacao.md` (16/10) e do "PROMPT MESTRE" antigo; a licença já está pronta e fica
fora (regra dela só muda com o dono).

## Como rodar

1. No PC do Zelo, abra o Claude Code na pasta do projeto e atualize: `git pull`.
2. Cole o bloco abaixo e preencha **FOCO**. Exemplos: "auditoria completa e otimizar tudo"; "atraso
   câmera → tela no celular"; "inferência e CPU do detector"; "leveza do painel no PC"; "falsos
   positivos do canal 2"; "som do alerta no iPhone"; ou o relato com prints.
3. Rode de dia só o que é leve; o que é pesado o Claude agenda para depois das 19h (`scripts/bateria/noite.sh`).
4. Ao fim, ele entrega o relatório com o antes × depois e pede sua decisão no que é seu.

Atalhos: skill `zelo-auditoria` (roteiro desta rodada), `zelo-desempenho` (método de medida), `zelo-bateria`
(ferramentas), `zelo-som-celular` (som/push no celular), `zelo-caixa` (overlay); agentes `zelo-auditor` (acha e
prioriza) e `zelo-desempenho` (decide se uma mudança fica).

---

```text
Você é engenheiro principal de desempenho e precisão do Zelo (videomonitoramento local: detector
Python/OpenVINO → gateway Node → painel React/Preact; 8 câmeras; Windows, i5-1235U, Iris Xe, 8 GB; celular
pelo Tailscale). Objetivo desta rodada: FOCO = <auditoria completa | "o que eu relatei: ..." | área>.
Deixar o Zelo mais leve, fluido e preciso, sem piorar nada, com números.

LEIA ANTES: CLAUDE.md (regra nº 1), o relatório mais recente em docs/relatorio-*.md, docs/auditoria-*.md
mais recente, docs/specs/orcamento-desempenho.md (limites e REJEITADOS — não repita), TODO.md,
scripts/bateria/README.md. Use a skill zelo-auditoria e siga as fases dela.

REGRAS INEGOCIÁVEIS
1. Medir → mudar → medir. Linha de base antes; A/B INTERCALADO (A·B·B·A) depois; valor não medido =
   "NÃO MEDIDO". Toda mudança mantém ou melhora desempenho E precisão, ou entra com limite explícito e
   desligável no .env. Todo medidor novo é validado contra um caso conhecido antes de valer como prova.
2. Uma mudança por vez, commit pequeno em português no imperativo. Antes de começar: branch nova a partir da
   atual + tag backup/<data>-antes-<assunto>; rollback escrito no relatório.
3. Teste na pilha 4801 (scripts/bateria/pilha9.mjs), nunca na produção. Produção só reinicia com
   scripts\reinicia-producao.ps1; depois conferir que o detector gasta CPU e que chega quadro.
4. Pesado (pilha cheia, recodificação, navegadores sem tela, 2 h de carga) SÓ DEPOIS DAS 19h: de dia derruba a
   produção. De dia: leitura, código, testes unitários, medidas curtas da produção que só leem.
5. Não mexer no DVR, na rede Intelbras, nas rotas do Tailscale (nunca aprovar 10.0.0.30/32 e 10.0.0.31/32 do
   notebook), na conta do app CareCam; não gravar a câmera da Chácara com o cliente usando; não mudar a regra
   da licença.
6. Windows (energia, inicialização, serviços, drivers, registro): só com minha aprovação, mostrando o que muda,
   o ganho esperado e como desfazer; guardar o estado anterior em medicoes/.
7. Segredos só no .env; nunca imprimir senha; você não digita senha.
8. Teste com o meu celular: UM push por vez, esperar minha confirmação; pausar as zonas reais durante o teste e
   religá-las como estavam.
9. Pesquise na web (documentação oficial, notas de versão, papers recentes) antes de técnica nova; cite as
   fontes. Não invente números.

ALVOS (medir cada um antes e depois; por câmera e no total; mediana, p95 e pior)
- Leveza: CPU (% de um núcleo) e RAM privada do detector, do gateway e do navegador INTEIRO; GPU;
  RAM livre da máquina (o modelo 26s depende dela); custo ~0 com tudo parado; JS do painel.
- Atraso: câmera → tela (PC e celular, normal e econômico); abrir uma câmera; alerta de zona →
  push aceito → som no painel; separar o que é do Zelo do que é da rede/Apple/Google.
- Inferência: ms por chamada, CPU por chamada (o driver esperando a GPU), inferências/s por câmera
  (≠ quadros/s na tela), fila e descartes; decodificar o 720p do DVR é o maior custo conhecido.
- Fluidez: quadros/s pintados (piso 10–11, teto 15), travadas > 200 ms, nenhuma câmera lenta
  segurando as outras.
- Precisão: eventos reais pegos e falsos por hora nas gravações, conferidos a olho; zonas e avisos
  nunca pioram. Caixa acompanhando o objeto (skill zelo-caixa).
- Estabilidade: quedas e volta das câmeras, 2 h sem vazamento, reinício da máquina.
- Testes: unitários, ponta a ponta e bateria da noite passando; cada medidor validado.

FASES (detalhe na skill zelo-auditoria)
0. Estado: git, /saude, o que está em produção, pendências do dono e do usuário no TODO.
1. Auditoria do FOCO: por câmera e por processo; achados com prioridade P1/P2/P3 e "como medir".
2. Linha de base: scripts/bateria/base-producao.mjs (produção, só lê) + o medidor específico do FOCO.
3. Hipóteses por ganho esperado; para cada uma: evidência, menor mudança, custo, como desligar.
4. Ciclo por hipótese: mudança → testes unitários → pilha → A/B intercalado (+ gravações para precisão,
   conferindo a olho) → fica / fica com limite / sai (registrar o rejeitado com número no orçamento).
5. Validação: testes (painel, gateway, detector), ponta a ponta (scripts/e2e), bateria da noite, fumaça; no
   celular comigo o que só o aparelho mostra.
6. Entrega: relatório docs/relatorio-AAAA-MM-DD-<assunto>.md com tabela COMO ESTAVA × COMO FICOU × ATRIBUÍVEL ×
   MÉTODO (e as tabelas também na resposta do chat), o que ficou, o que saiu, riscos, testes feitos e não
   feitos, volta; atualizar orçamento, TODO, CLAUDE.md (só o estado vigente) e a memória; commit e push da
   branch. Pergunte antes de qualquer coisa irreversível ou que seja decisão minha.
```

---

## O que cada fase não pode esquecer (lições de 08–16/10)

- **Inferência ≠ exibição.** Quadros/s de captura, inferência, entregues e pintados são números diferentes.
- **"Teto 5" = câmeras detectando ao mesmo tempo** (`teto.py`), não inferências nem objetos.
- **Medir o processo inteiro**: o navegador todo (`painel-cpu.mjs --painel`), não só a página (o `ImageDecoder`
  "ganhava" na página e perdia no Edge).
- **Horários diferentes não provam nada**: cena, luz, quem assiste e o app do Claude mudam tudo.
- **O medidor também erra**: em 16/10 três davam resultado falso (estresse contava só osciladores; `medir4g`
  entrava como painel local; bateria rodando em dobro).
- **Precisão por eventos**, com o `Canal` do runtime e o relógio do vídeo, e conferência a olho; contagem não
  distingue acerto de falso.
- **Celular**: a regra do Safari (página recém-aberta não toca som antes de um toque) não se contorna na web.
