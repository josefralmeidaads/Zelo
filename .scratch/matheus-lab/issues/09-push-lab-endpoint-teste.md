# 09: LAB-005c — Push no LAB só para endpoint de teste

**What to build:** Com `ZELO_LAB=1`, nenhum push sai para endpoint fora do loopback ou da rede do laboratório, mesmo com inscrição de celular real vinda de um estado copiado: a mensagem é descartada e registrada. É uma segunda trava, independente da partida.

**Blocked by:** 07 (LAB-005a — Trava ZELO_LAB=1 no gateway)

**Status:** ready-for-agent

- [ ] Teste: inscrição falsa recebe; endpoint de serviço real (Apple, FCM, Mozilla) é descartado
- [ ] O push falso de hoje continua recebendo
- [ ] Sem `ZELO_LAB`: nada muda
