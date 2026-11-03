# 23: LAB-004 — Bootstrap da VM e código por lista de permissão

**What to build:** Dependências do projeto instaladas na VM (checkpoint `01-DEPENDENCIAS`); o código entra por lista de permissão conferida pelo verificador de segredos; `.env` gerado com credenciais de mentira; tarefa do Zelo instalada; checkpoint `02-ZELO-INSTALADO`; Smart App Control como na referência.

**Blocked by:** 01 (SEC P0 — Bloquear novos vazamentos de segredo), 07 (LAB-005a — Trava ZELO_LAB=1 no gateway), 08 (LAB-005b — Trava ZELO_LAB=1 no detector), 22 (LAB-003 — Criar a VM ZELO-MATHEUS-LAB)

**Status:** ready-for-agent

- [ ] Pacote da VM aprovado pelo verificador (zero `.env`, estado, mídia ou credencial)
- [ ] Zelo sobe na VM com `ZELO_LAB=1`
- [ ] Checkpoints 01 e 02 criados
