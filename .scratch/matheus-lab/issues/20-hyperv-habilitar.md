# 20: LAB-002 — Ligar o Hyper-V no host

**What to build:** Script que salva o estado anterior em `medicoes/`, liga os recursos do Hyper-V (com elevação) e diz como desfazer. Antes do reboot: handoff, `progresso.json`, commit e próxima ação. Depois do reboot, a nova sessão confere o hipervisor e a produção do José.

**Blocked by:** 06 (LAB-001 — Preflight do host)

**Status:** ready-for-agent

- [ ] Estado anterior salvo
- [ ] Como desfazer documentado e testável
- [ ] Handoff feito antes do reboot
- [ ] Produção do José de volta e conferida depois do reboot
