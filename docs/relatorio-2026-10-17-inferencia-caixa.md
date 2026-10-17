# Relatório 17/10/2026 — reduzir a inferência do ritmo rápido sem a caixa perder o veículo

Branch `feat/inferencia-caixa` (a partir de `feat/auditoria`). Volta: tag
`backup/2026-10-17-antes-inferencia-caixa`. Pedido: reduzir a inferência dos 2 canais que detectam a 10/s com
veículo andando (canais 1 e 2), baixando o ritmo se ele for alto e crítico, com a condição de que **a caixa do
overlay não perca o veículo**.

## Método

- **Gravações** dos canais 1 e 2 de 16/10 (20 min cada, trânsito de dia), o `camera.Canal` do runtime com o
  relógio do vídeo (`scripts/bateria/avalia_caixa_canal.py`). A verdade é o modelo inferido em cada quadro
  exibido (15/s). "Perdeu" = % dos quadros com veículo andando em que a caixa mostrada tem IoU < 0,5 com a
  verdade. Atraso caixa → tela de 40 ms (PC) e 120 ms (máquina carregada).
- **Cache da verdade** (`--verdade`, novo): a verdade é calculada uma vez por canal e reaproveitada.
  Validado: a mesma variante com e sem o cache deu números idênticos (9.254 inferências, 10,8% perdida).
- A trava pela inferência média (60 ms) ficou fora da medida (`ZELO_RAPIDO_INF_MAX_MS` alto): ela depende da
  carga da hora, e o resultado tem de ser o mesmo em qualquer hora.
- Duas provas de que nada muda sem querer: o zoom com o limite desligado repete o "atual", e o limite padrão
  sem ritmo rápido repete o "sem". As duas repetiram exatamente.
- Fontes: o intervalo entre detecções deveria seguir a velocidade da cena
  ([Arena, arXiv 2404.09245](https://arxiv.org/pdf/2404.09245)); escolha adaptativa de quadros-chave
  ([Zhu et al., arXiv 1711.11577](https://arxiv.org/pdf/1711.11577)).

## Variantes medidas (20 min por canal)

| variante | canal 1: inferências · perdeu 40 ms / 120 ms | canal 2: inferências · perdeu 40 ms / 120 ms |
|---|---|---|
| **atual** (10/s, desde 0,1 quadro/s, mantém 1 s) | 9.254 · **10,8% / 20,4%** | 3.193 · **8,0% / 17,3%** |
| sem ritmo rápido (5/s) | −31% · 16,6% / 26,1% | −35% · 13,5% / 24,6% |
| mantém só 0,5 s | −3% · 10,6% / 20,3% | −2% · 8,4% / 17,6% |
| 8/s | −12% · 11,9% / 22,1% | −14% · 10,5% / 19,5% |
| 7/s | −19% · 13,4% / 24,3% | −22% · 10,6% / 19,9% |
| acelera só a partir de 0,2 quadro/s | −7% · 11,1% / 20,7% | −5% · 8,8% / 18,4% |
| proporcional à velocidade (cheio em 0,5) | −11% · 11,9% / 20,7% | −7% · 8,2% / 18,0% |
| proporcional (cheio em 0,8) | −16% · 12,8% / 22,9% | −12% · 9,2% / 18,9% |
| proporcional 0,5 + mantém 0,5 s | −16% · 12,3% / 21,7% | −10% · 9,0% / 19,5% |
| zoom do canal 1 no ritmo normal (`ZELO_ZOOM_HZ=5`) | −15% · 12,2% / 21,5% | — (sem zoom) |
| velocidade suavizada 0,5 (`ZELO_VEL_SUAVE`) | −1% · 11,9% / 24,3% | −1% · 8,6% / 17,6% |
| velocidade suavizada 0,3 | 0% · 11,2% / 21,6% | 0% · 8,2% / 16,9% |
| suavizada 0,5 + 8/s | −13% · 15,0% / 28,1% | −14% · 11,1% / 21,8% |

**Leitura:** todo corte de inferência que importa (−7% a −35%) faz a caixa perder mais o veículo, numa linha
quase reta: ~1,5 ponto de caixa perdida a cada −15% de inferências. A velocidade suavizada tira o tremor, mas
atrasa a reação quando o veículo freia ou acelera, e piora. O zoom limitado não muda avisos nem zonas (4
gravações do canal 1 de dia: zona 27 = 27, 4 = 4, 19 = 19, 0 = 0; "entrou" 121 → 126), mas o zoom também acha
o veículo ao fundo, e a caixa dele perde mais. O único corte sem perda é manter 0,5 s em vez de 1 s: −2,8% de
inferências nos dois canais, com a caixa perdida igual na soma (9,65% → 9,70%).

## Custo real dos 10/s (pilha 4801, gravações dos canais 1 e 2, A·B·B·A, 5 min cada)

| | sem ritmo rápido | com 10/s (atual) | diferença |
|---|---|---|---|
| CPU do detector (% de um núcleo) | 27,5 · 26,9 → 27,2 | 34,2 · 33,4 → 33,8 | **+6,6** |
| RAM privada do detector | 612–618 MB | 613–623 MB | igual |
| CPU do gateway | 0,3–0,4% | 0,3% | igual |
| GPU do detector | NÃO MEDIDO | NÃO MEDIDO | — |

+6,6 pontos de um núcleo com trânsito de dia é ~0,5% da máquina (12 núcleos lógicos), e a trava pela inferência
média (> 60 ms volta a 5/s) continua protegendo a máquina apertada. **Não é alto nem crítico.**

## Decisão

**A produção não muda: fica o ritmo de hoje (10/s, desde 0,1 quadro/s, mantém 1 s).** Baixar custaria caixa
perdida, e o pedido põe a caixa em primeiro lugar. O corte de 0,5 s (−2,8%, ~0,2 ponto de um núcleo) fica fora
porque piora o canal 2 em 0,4 ponto; é ganho pequeno demais para valer um reinício.

Ficou no código, **desligado** e com o padrão igual ao de antes, para ajustar sem programar se um dia a máquina
apertar:

- `ZELO_DETECT_RAPIDO_FPS` (já existia);
- `ZELO_RAPIDO_V` (velocidade que acelera);
- `ZELO_RAPIDO_SEGURA_S` (quanto mantém);
- `ZELO_RAPIDO_V_CHEIO` (ritmo proporcional à velocidade);
- `ZELO_RAPIDO_INF_MAX_MS` (trava);
- `ZELO_ZOOM_HZ` (teto do zoom);
- `ZELO_VEL_SUAVE` (velocidade suavizada).

A ordem de corte com menos perda está na tabela: proporcional 0,5 → 8/s → zoom.

## Como estava × como ficou

| | como estava | como ficou | atribuível |
|---|---|---|---|
| comportamento da produção | 10/s nos canais 1 e 2 com veículo andando | igual (nada reiniciado) | — |
| caixa que perde o veículo (40 ms; canal 1 / 2) | 10,8% / 8,0% | 10,8% / 8,0% | igual |
| custo dos 10/s | não medido | **+6,6 pontos de um núcleo** (27,2 → 33,8%) | medido agora |
| opções para baixar a inferência | só o FPS | 6 ajustes, com custo × caixa medido para cada um | — |
| medidores | verdade recalculada a cada rodada (~22 min/canal) | cache validado (~5 min por variante); `ab-ritmo.sh`; `ritmo-producao.mjs` | — |

## Testes

- Detector 17/17 (novo: `test_ritmo_rapido.py`; caso novo em `test_caixa_anda.py`).
- Painel e gateway não mudaram.
- **Não feito:** GPU no A/B; medir a produção com trânsito de dia. `ritmo-producao.mjs` está pronto: de madrugada a
  rua estava parada (0,5 inferência/s).

## Volta

Nada a desfazer na produção. Código: `git checkout backup/2026-10-17-antes-inferencia-caixa`.
