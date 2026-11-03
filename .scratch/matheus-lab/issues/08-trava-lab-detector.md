# 08: LAB-005b — Trava ZELO_LAB=1 no detector

**What to build:** O detector, iniciado pelo gateway ou sozinho, aplica as mesmas regras com `ZELO_LAB=1`, recusa abrir qualquer câmera fora do laboratório e usa o mesmo formato de recusa.

**Blocked by:** 07 (LAB-005a — Trava ZELO_LAB=1 no gateway)

**Status:** ready-for-agent

- [ ] Teste do detector lê o mesmo arquivo de casos e chega ao mesmo resultado
- [ ] `python -m zelo_detector` sozinho, com `.env` real + `ZELO_LAB=1`, recusa
- [ ] Sem `ZELO_LAB`: nada muda
