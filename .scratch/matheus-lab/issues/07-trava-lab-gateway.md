# 07: LAB-005a — Trava ZELO_LAB=1 no gateway

**What to build:** Com `ZELO_LAB=1`, o gateway confere o ambiente já carregado (depois do dotenv) e **recusa subir** se houver host de câmera fora do loopback ou da rede do laboratório, busca ou MAC de câmera, central sem central de mentira, licença de produção ou escuta fora do laboratório. A recusa lista variável e motivo, sem valor, e sai com código próprio. Os casos ficam num arquivo compartilhado com o detector.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Arquivo de casos compartilhado (entrada → recusas esperadas)
- [ ] Teste do gateway lê os casos: falha antes, passa depois
- [ ] Sem `ZELO_LAB`: comportamento e custo iguais aos de hoje
- [ ] O supervisor não religa em laço um gateway recusado
- [ ] A mensagem de recusa nunca traz o valor da variável
