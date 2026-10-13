# Relatório — 13/10/2026 (fim da tarde): todas as câmeras de volta, medição completa

Branch `feat/otimiza-final`. Rollback: `backup/2026-10-13-antes-otimiza-final`.

## 1. Detecção medida em todas as câmeras (gravações desta tarde, 5 inferências/s)

| Câmera | Quadros com pessoa 26s / 26n | Conferido a olho (recortes sorteados) |
|---|---|---|
| Canal 1 | 356 / 307 | pessoas e veículos reais (caminhão-baú parado) |
| Canal 2 | 233 / 225 | reais |
| Canal 3 | 986 / 683 de 1.013 | reais: moça no balcão, homem com a moto, moto na porta |
| Canal 4 | 6 / 0 | quase vazio |
| Chácara | 59 / 69 | reais: homem no quintal; caminhão-baú na estrada = CAMINHÃO, caminhonetes = CARRO |
| Garagem | 302 + 314 / 0 | **todas falsas: um capacete de moto no balcão** (0,35–0,55) |
| Recanto | 0 / 0 | ninguém passou |

O 26s vê mais gente real que o 26n em todas as câmeras com pessoas, exceto na Chácara (lá o 26n pega
mais vezes a cabeça cortada de quem está logo abaixo da câmera; o 26s pega quem está longe).

## 2. Correções de precisão

- **Regra de forma** (`camera._forma`, `ZELO_FORMA_PX=24`): PESSOA com menos de 24 px de altura e
  caixa quadrada é descartada. Medida em 9 gravações (4.592 caixas de pessoa): tirou as 297 do
  capacete e **nenhuma pessoa de verdade** (os 32 recortes que ela tiraria: todos o capacete). Na
  produção: 0 caixas minúsculas na Garagem depois de ligar.
- Garagem: capacete marcado "não é pessoa"; caixa de papelão "não é veículo".
- Canal 3: prateleira da esquerda (CARRO 0,41) e borda de baixo (0,33) marcadas "não é veículo";
  o carro real na porta continua detectado.
- Canal 3 e Chácara voltaram a detectar (estavam fora da lista).

## 3. Serviço do Windows: trouxe desempenho?

A tarefa rodava o Zelo em prioridade "abaixo do normal" (padrão do Windows). Corrigido para normal
e medido (A/B com a máquina carregada por 9 câmeras de teste): inferência mediana 34 × 35 ms e
25 × 25 ms, quadros/s 14 × 14 — **dentro do ruído**. A máquina não satura os 10 núcleos; o serviço não
tira nem põe desempenho, o ganho dele é o Zelo sempre de pé (volta sozinho em 11 s).

## 4. Painel

| | Início do dia | Agora |
|---|---|---|
| JavaScript inicial comprimido | 92,8 KB | **26,6 KB (−71%)** |

Preact, abas sob demanda, interruptor nativo no lugar da Radix, sem tailwind-merge. Conferido no
navegador (celular): abas, interruptores com ida e volta ao servidor, normal e econômico.

## 5. Bateria de desempenho (código atual, 9 câmeras de dia)

| Rede | Normal (quadros/s, pior s) | Econômico (quadros/s, atraso) |
|---|---|---|
| Sem limite | 16,5 (14) | 16,7 (1 ms) |
| 5G | 16,2 (14) | 15,9 (27 ms) |
| 4G bom | 4,8 → no Automático passa ao econômico: **16,4** | 15,8 (48 ms) |
| 4G médio | 1,8 | 14,7 (358 ms) |

Avisos do evento ao push: 33–93 ms (mediana por rede). Inferência mediana 18–34 ms.

## 6. Depende do usuário

- **TV box da chácara caiu de novo no meio da tarde** (Tailscale sem resposta): "VPN sempre ativa",
  tirar o Tailscale da otimização de bateria do Android, cabo se der.
- RAM: o app do Claude aberto ocupa ~1,9 GB dos 8 GB.
- Canal 3: WDR (contraluz) no DVR; Garagem/Recanto: 15 quadros/s (e H.264, se der).
- Lista de detecção (teto 6): hoje 1, 2, 3, 4, Chácara, Garagem — a Recanto ficou fora.
