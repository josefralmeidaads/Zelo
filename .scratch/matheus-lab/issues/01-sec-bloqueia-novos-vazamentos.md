# 01: SEC P0 — Bloquear novos vazamentos de segredo

**What to build:** Nenhum commit ou push novo consegue levar `.env`, backup de `.env`, `.env.zip`, `.zelo-push.json` ou arquivo com valor real do `.env`. O verificador roda como hook (pre-commit e pre-push) e à mão antes do push de cada gate; a saída mostra só o arquivo e o nome da variável, nunca o valor. Arquivos já rastreados não são apagados: o histórico fica como está (decisão SEC-1).

**Blocked by:** None (can start immediately)

**Status:** done (hook pronto; instalação pelo dono: `node scripts/segredos/instala-hook.mjs`)

- [ ] Commit que altera um `.env*` rastreado é recusado, com mensagem clara
- [ ] Commit de arquivo novo com valor real do `.env` é recusado sem imprimir o valor
- [ ] `.env.example` e as credenciais de exemplo dos testes passam
- [ ] Hook instalável na worktree do laboratório e na produção do José, e desfazível
- [ ] Teste automatizado com repositório temporário e `.env` de mentira (permitido × recusado)
