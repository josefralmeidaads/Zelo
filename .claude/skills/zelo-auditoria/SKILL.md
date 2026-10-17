---
name: zelo-auditoria
description: Roteiro de uma rodada de auditoria e melhoria do Zelo (desempenho, precisão, detecção, correções, testes), do estado atual até o relatório antes × depois. Use quando o dono colar docs/prompt-melhoria-continua.md, pedir "auditoria", "otimizar tudo", "rodada de melhorias", ou relatar um problema sem causa conhecida. Complementa zelo-desempenho (método de medida) e zelo-bateria (ferramentas).
---

# Rodada de auditoria e melhoria

Fonte do pedido: `docs/prompt-melhoria-continua.md` (regras inegociáveis). Última auditoria:
`docs/auditoria-*.md` mais recente — comece pelos achados abertos dela. Rejeitados:
`docs/specs/orcamento-desempenho.md` (não repita sem fato novo).

## Fase 0 — Estado (leve, qualquer hora)
- `git status`, `git log -5`, branch; `curl -s http://127.0.0.1:4800/saude` (detector, fases, teto, licença).
- Lista de detecção e teto: `.zelo-estado.json` (`detectar`, zonas) — nunca imprimir o `.env`.
- `TODO.md`: separar o que é do dono (decisão), do usuário (conferir no aparelho) e ideia não medida.
- Branch nova + tag `backup/<data>-antes-<assunto>` antes da 1ª mudança.

## Fase 1 — Auditoria (só lê)
Para o FOCO (ou tudo), uma linha por item com: estado medido, evidência (arquivo:linha ou medida), lacuna,
prioridade (P1 ganho grande ou risco de segurança; P2 médio; P3 manutenção) e "como medir".
Checklist mínimo:
- por câmera: origem, codec/resolução, q/s da origem, stream de detecção × ao vivo, normal × econômico, se
  detecta, zonas (zona em câmera que não detecta = não dispara);
- por processo: CPU (% de um núcleo), RAM privada, GPU; o maior custo conhecido (decodificar o 720p do DVR);
- tela: q/s pintados ≠ inferências/s; travadas > 200 ms; abrir câmera;
- celular: econômico/normal/Automático no 4G de mentira (`medir4g.mjs` entra como aparelho de fora);
- precisão: falsos conhecidos, recall de pessoa/veículo (sem conjunto rotulado = contagem + olho; dizer isso);
- avisos/zonas/som: atraso do Zelo × da Apple, duplicados, som no iPhone (skill `zelo-som-celular`);
- estabilidade: quedas, volta, 2 h sem vazamento;
- qualidade: testes, CI, variáveis (`node scripts/variaveis.mjs`), tamanho de `CLAUDE.md`/`TODO.md`.

## Fase 2 — Linha de base
`node scripts/bateria/base-producao.mjs` (produção, só lê; parado/normal/econômico intercalados) + o medidor do
FOCO (`scripts/bateria/README.md`). Anote condições: hora, quem assiste, zonas reais ligadas, RAM livre.

## Fase 3 — Hipóteses
Ordene por ganho esperado. Para cada uma: evidência, menor mudança, custo, variável que desliga, como medir,
e o que pode piorar (precisão, avisos, celular). Pesquise na web antes de técnica nova; cite as fontes.

## Fase 4 — Ciclo (uma hipótese por vez)
mudança → testes unitários → pilha 4801 → A/B intercalado → (precisão: `Canal` do runtime nas gravações,
commit × novo, olho nas amostras) → **fica / fica com limite / sai**. Rejeitado vai ao orçamento com número.
Medidor novo: validar contra um caso conhecido primeiro. Pesado só depois das 19h.

## Fase 5 — Validação
`pnpm --filter panel test`, `pnpm --filter gateway test`, testes do detector (`cd apps/detector`, cada
`tests/test_*.py` com `.venv/Scripts/python.exe`), `scripts/e2e/*`, `scripts/bateria/noite.sh` (à noite),
fumaça. Celular com o usuário: um push por vez, zonas reais pausadas e religadas.

## Fase 6 — Entrega
Relatório `docs/relatorio-AAAA-MM-DD-<assunto>.md`: COMO ESTAVA × COMO FICOU × ATRIBUÍVEL × MÉTODO (horários
diferentes = "retrato", não prova), ficou/saiu, riscos, testes feitos e não feitos, volta. Tabelas também na
resposta do chat. Atualizar orçamento, TODO, `CLAUDE.md` (só o vigente; diário vai a `docs/historico.md`),
memória. Commit e push da branch; perguntar antes do irreversível ou do que é decisão do dono.
