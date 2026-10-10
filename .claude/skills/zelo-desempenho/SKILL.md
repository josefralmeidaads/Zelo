---
name: zelo-desempenho
description: Método obrigatório para medir e aceitar qualquer mudança no Zelo (detector, gateway, painel, modelo, .env). Use antes de implementar (linha de base), para A/B intercalado, para avaliar detecção em gravações do DVR por eventos, e para decidir se uma mudança fica ou é revertida. Premissa do projeto: nunca perder desempenho nem precisão.
---

# Desempenho do Zelo: medir antes, comparar intercalado, aceitar só sem perda

Regra do projeto (do usuário): **ultra leve, ultra performático, ultra preciso. Nenhuma
mudança pode piorar desempenho ou precisão** — ou mantém, ou melhora, ou entra com um
limite explícito (ex.: "só roda com movimento", "só em câmera colorida", "desligável").
O orçamento atual está em `docs/specs/orcamento-desempenho.md`.

## 1. Antes de mexer: linha de base

Pilha buildada rodando (atalho ou `scripts/start.cmd`, **nunca** Vite dev):

```
powershell -ExecutionPolicy Bypass -File scripts\linha-base.ps1 -Minutos 4 -Rotulo antes
```

Mede parado (painéis fechados) e 4 ao vivo: CPU/RAM da máquina, detector, gateway, Edge;
GPU do detector; rede do Tailscale; quadros/s e inferência por câmera. Resultado em
`medicoes/<data>_<rotulo>/resumo.csv` (fora do git).

## 2. Comparar: sempre A/B intercalado

O custo muda com a hora e a cena (o portão de movimento infere mais com movimento; a
sessão do Claude aberta come RAM e CPU). **Duas medições em horários diferentes não
provam nada.** Use A/B/A/B:

- variável do `.env`: `scripts\ab-env.ps1 -Rotulo x -Conjuntos 'VAR=a ## VAR=b ## VAR=a ## VAR=b'`
  (reinicia a pilha por fase e restaura o `.env` no fim; suba de novo pelo atalho);
- modo do modelo: `scripts\ab-modo.ps1 -Modos 'hibrido,s,hibrido,s'` (troca pelo WS);
- código: compare o build do `main` com o do branch, intercalado.

Compare **o processo que você mudou** (detector_cpu, detector_mb, gateway_mb,
gpu_detector). A CPU da máquina inteira oscila por fatores externos; só vale como alarme.

## 3. Precisão: eventos em gravações reais do DVR

1. Baixe o trecho do problema e um trecho "normal" de 8 min (falsos positivos):
   `python -m zelo_detector.baixar <rotulo> "AAAA-MM-DD HH:MM:SS" "AAAA-MM-DD HH:MM:SS" 1,3`
   (dentro de `apps/detector`, com `.venv\Scripts\python`). Uma requisição por canal.
2. Compare por eventos (não por caixas):
   `python -m zelo_detector.avaliar gravacoes\dvr-x-canal1.dav <ref> <candidato> --amostras pasta`
3. **Confira a olho** as amostras de eventos novos/perdidos. Contagem não distingue
   acerto de falso positivo (ex.: o zoom à noite "achava" pessoas que eram postes).

## 4. Decidir

- Fica: processo igual ou melhor no A/B **e** nenhum evento real perdido nas gravações.
- Fica com limite: ganho de precisão com custo pequeno e explícito → documente o custo e
  deixe desligável no `.env`.
- Sai: qualquer perda sem compensação. Registre o rejeitado no relatório (com números),
  para ninguém testar de novo à toa.

## 5. Entregar

Commit + push com tag `backup/<data>-<assunto>`, relatório em `docs/`, TODO e CLAUDE.md
atualizados. Nunca commitar `.env`, gravações, medições ou fotos (imagens do cliente).

## Cuidados

- **Rede do cliente**: tudo passa pelo relay do Tailscale. Nada de varredura de rede,
  testes de banda ou muitas conexões simultâneas ao DVR. Baixe gravações uma por vez.
- **Alarme**: nunca arme/desarme a central real para testar; use `ZELO_ALARME_SIMULAR=1`.
- Smart App Control bloqueia DLL nova (uv .exe, scipy ≥ 1.16, PyAV 19): fixe versões.
