# 22: LAB-003 — Criar a VM ZELO-MATHEUS-LAB

**What to build:** Script que cria a VM: geração 2, vTPM, Secure Boot, 4 vCPU, 8192 MB fixos, VHDX ~100 GB e switch interno, sem rota para a rede real nem para o Tailscale. Windows instalado da ISO; checkpoint `00-WINDOWS-LIMPO`. Recusa sobrescrever VM que já existe.

**Blocked by:** 20 (LAB-002 — Ligar o Hyper-V no host), 21 (LAB-003a — ISO oficial do Windows 11)

**Status:** ready-for-agent

- [ ] Script idempotente, que não apaga VM desconhecida
- [ ] Checkpoint 00 criado
- [ ] Conferido que a rede da VM não alcança a rede das câmeras
