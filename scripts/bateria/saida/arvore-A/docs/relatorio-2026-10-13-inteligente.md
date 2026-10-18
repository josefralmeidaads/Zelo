# Relatório — 13/10/2026 (noite): Zelo mais esperto com a RAM

Branch `feat/inteligente`. Rollback: `backup/2026-10-13-antes-inteligente`.

Ponto de partida: produção com 7 câmeras, 6 detectando, modelo automático no 26s. **RAM livre
440–500 MB** dos 8 GB (o app do Claude aberto ocupa ~2 GB). A RAM é o recurso mais curto da máquina.

## 1. Modelo automático: a RAM apertada não troca mais o modelo bom por um pior e mais pesado

**Antes:** com menos de 450 MB livres por 30 s, o automático descia do 26s para o híbrido. De dia, o
híbrido carrega o 26n e **mantém o 26s por até 10 min** (`dianoite._LIBERA_S`); de noite, fica com
os dois. Resultado: ~120 MB **a mais** justo quando faltava memória, e o modelo que vê menos gente
(26s × 26n medidos hoje: canal 1 356 × 307 quadros com pessoa, canal 3 986 × 683, Recanto 243 × 150).
Nesta máquina, os 450 MB são o normal: a descida acontecia por nada.

**Agora (`auto.py`):**
- só a RAM **crítica** (abaixo de 300 MB por 30 s) troca o modelo, e **direto para o 26n**, o único
  modo que devolve memória (o 26s sai na hora);
- latência e CPU continuam descendo um degrau, como antes;
- sobe ao 26s com 550 MB livres (era 700): a mesma histerese de 250 MB;
- **parte no 26s** quando há mais de 450 MB livres (`RAM_PARTIDA_MB`). Antes partia sempre no
  híbrido e, com a máquina apertada, a produção ficava no 26n depois de um reinício.

Conferido na produção: depois do reinício, `yolo26n liberado (modo 26s)` e `yolo26s carregado
(455 ms)`, com ~490 MB livres. Pela regra antiga ficaria no 26n. Testes: `tests/test_auto.py` (5).

## 2. Teste de fumaça e baterias sem levar a máquina à RAM crítica

- **Fumaça leve** (`scripts/fumaca.mjs`): com menos de 1.200 MB livres, a pilha de teste detecta só
  na Garagem (duas lentes) em vez de 6 câmeras. O vídeo das 7 é conferido igual (normal e
  econômico). No reinício de hoje a RAM livre mínima foi **322 MB**, durante a fumaça leve; a
  completa tem 5 câmeras a mais detectando, 3 delas no stream principal de 720p, e passaria da crítica.
- **Pilha de teste recusa subir** com menos de 400 MB livres (`PILHA9 RECUSADA`, `RAM_MIN`). A
  fumaça falha na hora e o `reinicia-producao.ps1` não toca na produção.
- **A fumaça agora confirma os quadros como o painel** (`recebi`). Sem isso o gateway aplica a regra
  antiga e o medidor via buracos de 3–8 s em todas as câmeras ao mesmo tempo, que o painel não tem.

| Conferência da produção (10 s, normal, quadros/s) | 1 | 2 | 3 | 4 | Chácara | Garagem | Recanto |
|---|---|---|---|---|---|---|---|
| Medidor antigo (sem confirmar) | 15,0 | 15,0 | 15,1 | 14,9 | 14,9 | 11,7 | **8,7** |
| Medidor novo (como o painel) | 15,0 | 14,9 | 14,9 | 15,0 | 14,6 | 12,5 | **11,9** |

Garagem e Recanto ficam em ~12 porque é o que as câmeras mandam (configuração delas). Medida de 30 s
como painel: maior lacuna 166–225 ms em todas as câmeras; inferência mediana 16–38 ms.

## 3. Medido e rejeitado: portão de movimento por lente na Garagem

Ideia: cada lente com o próprio portão de movimento; a lente parada repete as caixas dela. Medido
em 15 min de gravação da Garagem de hoje com o 26s (`scripts/bateria/avalia_lentes.py`):

| | Antes (as duas lentes) | Por lente |
|---|---|---|
| Inferências de lente | 1.854 | 1.456 (−21%) |
| Caixas que mudam | — | 23 de 1.233 (1,9%) |

Conferido a olho, quase tudo é a caixa de papelão (já ignorada) e motos paradas oscilando no limiar,
mas **3 pessoas reais** (moto parada na porta, 0,69; pessoa na janela) ficaram até 2 s sem caixa. O
ganho seria ~0,44 inferência/s, menos de 1% da GPU e ~0,3% de um núcleo. A regra nº 1 não troca
precisão por um ganho desse tamanho: **rejeitado** (registrado em `docs/specs/orcamento-desempenho.md`).

## 4. Depende do usuário

- RAM: com o app do Claude fechado sobram ~2 GB; com 16 GB a máquina sai de vez do aperto.
- Garagem/Recanto a 15 quadros/s (configuração das câmeras).
- As pendências anteriores continuam (TV box da chácara, WDR no canal 3, IPv6 no escritório).
