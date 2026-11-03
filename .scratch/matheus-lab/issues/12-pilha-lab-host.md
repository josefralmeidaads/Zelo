# 12: LAB-005 / fase A — Pilha do laboratório no host

**What to build:** Um comando sobe no host gateway + detector do laboratório com `ZELO_LAB=1`: porta própria, pasta de dados temporária, `.env` gerado (sem herdar o real), as 8 câmeras de mentira, central e push falsos, licença desligada, detector em `CPU` explícito, afinidade de 4 núcleos e teto de RAM. Outro comando derruba só ela. A produção do José fica intocada.

**Blocked by:** 07 (LAB-005a — Trava ZELO_LAB=1 no gateway), 08 (LAB-005b — Trava ZELO_LAB=1 no detector), 09 (LAB-005c — Push no LAB só para endpoint de teste), 10 (LAB-006/007 — Câmeras de mentira controláveis), 11 (LAB-022 — Mídia das 8 câmeras de mentira)

**Status:** ready-for-agent

- [ ] Sobe com o `.env` real na raiz e não usa nada dele (a trava comprova)
- [ ] Recusa subir se a RAM livre do host estiver abaixo do mínimo
- [ ] O painel abre e mostra as 8 câmeras
- [ ] Derrubar não toca nos processos da produção
