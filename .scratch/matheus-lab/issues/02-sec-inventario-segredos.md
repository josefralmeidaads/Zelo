# 02: SEC P0 — Inventário dos segredos já versionados

**What to build:** Relatório com cada segredo presente no histórico e nas remotas: tipo (senha de DVR, de câmera, da central, VAPID, licença, host/MAC), arquivo, primeiro commit e branches remotas que o contêm. Todo valor aparece como `[REDACTED]`. Gerado pelo verificador do ticket 01.

**Blocked by:** 01 (SEC P0 — Bloquear novos vazamentos de segredo)

**Status:** ready-for-agent

- [ ] Relatório em `docs/lab/` sem nenhum valor real (o próprio verificador confere)
- [ ] Cobre árvore atual, histórico e todas as remotas
- [ ] Inclui `docs/passo-a-passo-chacara.md`, o log de gravação e o `.env.zip`
