# 14: LAB-017 — Diagnóstico no /saude

**What to build:** O `/saude` diz ONLINE, DEGRADED ou OFFLINE e traz uptime e reinícios do gateway e do detector, dispositivo efetivo, estado de cada câmera e a última falha (categoria, horário, causa, recuperação automática ou manual e tempo). Continua custando zero quando ninguém pergunta.

**Blocked by:** 12 (LAB-005 / fase A — Pilha do laboratório no host)

**Status:** ready-for-agent

- [ ] A montagem do corpo é uma função testada com estados de exemplo (TDD)
- [ ] Os campos de hoje continuam iguais (a fumaça da produção não quebra)
- [ ] Nenhum segredo nem host com senha na resposta
