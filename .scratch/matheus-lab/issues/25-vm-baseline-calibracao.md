# 25: LAB-009v/010 — Calibração por benchmark e linha de base na VM

**What to build:** Teto de CPU da VM ajustado até o bench do mesmo modelo FP32 em CPU dar ≥ a âncora histórica do i5-1235U; perfis `MATHEUS-NOMINAL` (8 GB) e `MATHEUS-WORST-CASE` (6 GB); 1 h de linha de base em cada; checkpoint `04-BASELINE`.

**Blocked by:** 13 (LAB-008 — Coletor de métricas), 14 (LAB-017 — Diagnóstico no /saude), 24 (LAB-006v — Câmeras de mentira na VM)

**Status:** ready-for-agent

- [ ] Calibração registrada com o bench, sem alegar equivalência física
- [ ] Dispositivo efetivo (CPU) registrado
- [ ] Checkpoint 04 criado
