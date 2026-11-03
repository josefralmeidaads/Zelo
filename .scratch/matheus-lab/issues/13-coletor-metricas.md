# 13: LAB-008 — Coletor de métricas

**What to build:** Coletor que amostra CPU e RAM por processo (detector, gateway, navegador), q/s, ms de inferência, quadros perdidos, reconexões, reinícios, tempos de partida e de recuperação e o dispositivo OpenVINO efetivo. Grava em `lab/runs/<id>/` (fora do git) e gera um resumo versionável sem segredo.

**Blocked by:** 12 (LAB-005 / fase A — Pilha do laboratório no host)

**Status:** ready-for-agent

- [ ] Validado contra um caso conhecido (um lado que deve passar, outro que deve falhar)
- [ ] Mede o processo inteiro, não a máquina
- [ ] Custo do coletor medido e registrado
