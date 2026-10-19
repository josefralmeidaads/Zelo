---
name: zelo-desempenho
description: Método obrigatório para medir e aceitar qualquer mudança no Zelo (detector, gateway, painel, modelo, .env). Use antes de implementar (linha de base), para A/B intercalado, para avaliar detecção em gravações por eventos, e para decidir se uma mudança fica ou é revertida. Premissa do projeto: nunca perder desempenho nem precisão.
---

# Desempenho do Zelo: medir antes, comparar intercalado, aceitar só sem perda

Regra do projeto (do usuário): **ultra leve, ultra performático, ultra preciso. Nenhuma mudança pode piorar
desempenho ou precisão** — ou mantém, ou melhora, ou entra com limite explícito e desligável no `.env`.
Limites e rejeitados: `docs/specs/orcamento-desempenho.md`. Ferramentas: `scripts/bateria/README.md` e a skill
`zelo-bateria`. Roteiro de uma rodada inteira: skill `zelo-auditoria`.

## 1. Linha de base
- Produção (só lê, não reinicia nada): `node scripts/bateria/base-producao.mjs` → parado, 8 ao vivo normal e
  econômico, intercalados, em `medicoes/<data>_<rótulo>/base.jsonl`. Anote quem assiste, zonas reais e RAM.
- Mudança de código: a mesma medida na **pilha 4801** (`pilha9.mjs`, `CENARIO=real8`) com o build de antes.
- Os antigos `scripts/linha-base.ps1`, `ab-env.ps1`, `ab-modo.ps1` reiniciam/trocam a **produção**: só com o
  dono avisado.

## 2. Comparar: sempre intercalado (A·B·B·A)
O custo muda com a hora, a cena (o portão de movimento infere mais com movimento), quem assiste e o app do
Claude aberto. **Medições em horários diferentes não provam nada.**
- variável do `.env`: suba a pilha com `VAR=a` e `VAR=b` alternados (a pilha herda o ambiente);
- painel: `ZELO_PAINEL_DIR=<build A>` × o atual; medir **o navegador inteiro** (`painel-cpu.mjs --painel`);
- gateway sozinho: `detector-falso.mjs` + `gateway-carga.mjs` (`ab-licenca.mjs` é o modelo).
Compare o processo que mudou (detector, gateway, Edge inteiro). A CPU da máquina só vale como alarme.
Pesado (pilha cheia, recodificação, 3 navegadores) **só depois das 19h**: de dia derruba a produção.

## 3. Precisão: eventos em gravações
- Gravações em `apps/detector/gravacoes/` (fora do git). Baixar do DVR uma por vez
  (`python -m zelo_detector.baixar …`); gravar ao vivo só com autorização (nunca a Chácara com o cliente usando).
- Comparar **eventos** (zona, "entrou") com o `Canal` do runtime e o relógio do vídeo: código do commit × novo
  (cópia por `git archive` numa pasta), ou variável ligada × desligada, cada lado num processo.
- `scripts/bateria/avalia_*.py` para cada pergunta (detecção, forma, miúdo, caixa). **Confira a olho** as fotos
  do que só um lado fez: contagem não distingue acerto de falso.
- Sem conjunto rotulado não há precisão/recall de verdade: diga "contagem + olho".

## 4. Validar o medidor
Antes de um medidor novo valer como prova, rode-o num caso conhecido (um que deve passar, um que deve falhar).
Em 16/10 três mediam errado: estresse contando só osciladores do WebAudio, `medir4g` entrando como painel local
(`ehLocal`), bateria rodando em dobro (parar a tarefa não mata o `bash` filho). Medidor de vídeo confirma os
quadros (`recebi`), senão vê buracos que o painel não tem.

## 5. Decidir
- **Fica:** processo igual ou melhor no A/B **e** nenhum evento real perdido nas gravações.
- **Fica com limite:** ganho com custo pequeno e explícito → documentar o custo e deixar desligável.
- **Sai:** qualquer perda sem compensação → registrar no orçamento com o número, para ninguém repetir.

## 6. Entregar
Produção só por `scripts\reinicia-producao.ps1` (build + fumaça + reinício + conferência); depois, CPU do
detector subindo e quadro chegando. Relatório com COMO ESTAVA × COMO FICOU × ATRIBUÍVEL × MÉTODO; tabelas
também no chat. Commit + push com tag `backup/<data>-antes-<assunto>`. Nunca commitar `.env`, gravações,
medições ou fotos (imagens do cliente).

## Cuidados
- **Rede do cliente**: tudo passa pelo Tailscale. Nada de varredura, teste de banda ou muitas conexões ao DVR.
- **Alarme**: nunca arme/desarme a central real; central falsa na pilha.
- Smart App Control bloqueia DLL nova (uv .exe, scipy ≥ 1.16, PyAV 19, turbo.exe): fixe versões.
