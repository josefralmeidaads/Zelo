# 06: LAB-001 — Preflight do host

**What to build:** Script só de leitura que diz se o host serve para o laboratório: Windows e build, CPU, RAM total e livre, disco, virtualização no firmware, Hyper-V (recurso e hipervisor), PowerShell, Git, Node, pnpm, Python, uv, FFmpeg, rede (sem varredura) e se a sessão é administradora. Grava `lab/reports/host-preflight.json` e `.md` e não muda nada.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Roda sem administrador (o que depende de admin aparece como 'não conferido')
- [ ] JSON e MD gerados, sem segredo
- [ ] Diz o dispositivo que o OpenVINO enxerga no host
