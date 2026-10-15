# Linha de base (Fase A) — antes do licenciamento (15/10/2026, noite)

Branch `etapa_final`, commit de partida e de rollback `0cc8bb1` (a tag `backup/2026-10-15-antes-licenca` no GitHub é de outra sessão e aponta para `300c48e`; não foi mexida).
Licenciamento **desligado** (não existia no código).

## Onde esta medição rodou (e o que ela NÃO cobre)

Esta rodada roda num **contêiner Linux na nuvem** (4 núcleos, 16 GB, sem GPU), **não** no PC do Zelo
(Windows, i5-1235U, Iris Xe, 8 GB). Daqui não há DVR, câmeras, Tailscale, modelos OpenVINO,
gravações, celular nem a central de alarme. Por isso:

- **Medido aqui:** o gateway (Node) sozinho sob carga de vídeo sintética, com o mesmo protocolo do
  detector (`scripts/bateria/detector-falso.mjs`) — é o processo onde o licenciamento vai morar, e é
  o que a Fase 11 precisa comparar. Também os testes automáticos dos três apps.
- **NÃO MEDIDO nesta rodada:** captura/decode/inferência por câmera, GPU/VRAM, CPU/RAM da máquina
  de produção, latência câmera→tela, FPS no celular, push com foto até o aparelho, falsos positivos,
  congelamentos. Os últimos números reais são os da validação de 16:35 desta mesma branch
  (`docs/relatorio-2026-10-15-etapa-final.md`), medidos na produção pela sessão anterior; ficam
  como referência, não foram refeitos aqui.

## Testes automáticos (estado de partida)

| App | Comando | Resultado |
|---|---|---|
| detector | `PYTHONPATH=. .venv/bin/python tests/test_*.py` (15 arquivos) | 15/15 |
| gateway | `pnpm --filter @zelo/gateway test` | 50/50 |
| painel | `pnpm --filter panel test` | 26/26 |

## Gateway sob carga sintética

Método: `node scripts/bateria/gateway-carga.mjs --s 30 --aquece 5` (gateway buildado, porta 4810,
pasta de dados temporária, 8 câmeras × 15 quadros/s × 20 KB, um painel assistindo as 8 com
confirmação de recebimento). 5 rodadas de 30 s; 3.616–3.624 quadros por rodada.
Dados brutos: `docs/dados/2026-10-15-gateway-base.jsonl`.

| Métrica | Rodadas (1–5) | Mediana |
|---|---|---|
| CPU do gateway (% de um núcleo) | 2,43 · 2,43 · 2,33 · 2,37 · 2,47 | **2,43** |
| RSS mediana (MB) | 90,7 · 102,4 · 103,8 · 99,9 · 95,9 | **99,9** |
| RSS máximo (MB) | 93,1 · 103,5 · 105,9 · 106,7 · 106,3 | **105,9** |
| Partida até `/saude` (ms) | 204 · 182 · 202 · 224 · 212 | **204** |
| Partida até o 1º quadro no painel (ms) | 277 · 281 · 286 · 301 · 317 | **286** |
| Quadros/s entregues, pior câmera | 15,06–15,09 | 15,06 (= o gerado) |
| Atraso detector→painel p50 / p95 / p99 (ms) | 1 / 2 / 3–5 | 1 / 2 / 3 |
| Atraso máximo (ms) | 6 · 13 · 8 · 27 · 10 | 10 |

Limites desta medida: mesma máquina (sem rede de verdade), JPEG de mentira de tamanho fixo, um
painel só. Ela compara o gateway com ele mesmo; não diz nada da produção.
