# 10: LAB-006/007 — Câmeras de mentira controláveis

**What to build:** O servidor RTSP de mentira de hoje serve até 8 câmeras independentes e aceita, por câmera, START, STOP, FREEZE, DELAY, RESTART e INTERMITTENT numa porta de controle local. O Zelo as trata como câmeras comuns. Sem binário novo.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Cada comando tem teste com cliente RTSP real em loopback (o efeito que o cliente vê)
- [ ] Escuta só no loopback ou na rede do laboratório
- [ ] Compatível com o uso atual na pilha 4801 (sem controle, tudo como hoje)
