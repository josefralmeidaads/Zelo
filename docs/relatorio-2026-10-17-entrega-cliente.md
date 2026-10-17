# Rodada de 17/10/2026 — entrega ao cliente

Branch `feat/entrega-cliente` (volta: tag `backup/2026-10-17-antes-entrega`), a partir de
`feat/inferencia-caixa`. Prompt: `docs/prompt-zelo-completo.md`, FOCO = tudo.

Testes pesados escolhidos pelo dono, a partir das 09:30: **A** (ritmo teto dos canais 1 e 2),
**J** (som na ordem de criação), **B** (ponta a ponta da entrega) e **C** (celular 4G/5G), nessa
ordem. Zonas religadas a pedido dele antes de começar (estavam desligadas desde 07:18).

---

## 1. COMO ESTAVA — 17/10, 08:58–09:06

Produção em pé há 16h15, 8 câmeras, 6 detectando (1, 2, 3, 5, 6, 8), modelo Auto (26s INT8
640×384 na GPU), licença ativa. Medida: `scripts/bateria/base-producao.mjs --rodadas 2 --seg 60`
(fases parado · normal · econômico intercaladas), em `medicoes/2026-10-17_0858_base-0900/`.
Mediana de 2 rodadas.

| fase | detector CPU | detector RAM priv. | GPU | gateway CPU/RAM | máquina | RAM livre |
|---|---|---|---|---|---|---|
| parado (ninguém assistindo) | 102,6% de 1 núcleo | 698 MB | 10,4% | 5,8% / 34 MB | 32,8% | 827 MB |
| 8 ao vivo normal (JPEG) | 120,5% | 693 MB | 12,4% | 8,0% / 33 MB | 66,1% | 618 MB |
| 8 ao vivo econômico (H.264) | 134,7% | 722 MB | 13,5% | 10,7% / 44 MB | 45,7% | 565 MB |

A CPU da máquina inclui o app do Claude (~230% de um núcleo em 6 processos, ~1,5 GB): não serve
de critério, só os processos do Zelo.

### Por câmera (piso 11 q/s, teto 15)

| câm | local | detecta | q/s normal | q/s econ. | travadas/min | kbps normal → econ. | compasso p50 |
|---|---|---|---|---|---|---|---|
| 1 | DVR Escritório | sim (rápido 10/s) | 14,4 | 15,0 | 12 → 8,5 | 2.236 → 188 | 91 ms |
| 2 | DVR Escritório | sim (rápido 10/s) | 14,3 | 15,0 | 15,5 → 12,5 | 2.535 → 177 | 89 ms |
| 3 | DVR Escritório | sim | 14,8 | 15,0 | 1 → 0 | 2.863 → 176 | 47 ms |
| 4 | DVR Escritório | não | 14,8 | 15,0 | 2,5 → 0 | 3.206 → 176 | 49 ms |
| 5 | Chácara (CareCam) | sim | 14,8 | 15,0 | 1,5 → 1,5 | 2.182 → 276 | 27 ms |
| 6 | Garagem (2 lentes) | sim | 12,5 | 12,5 | 7,5 → 8,5 | 3.997 → 188 | 152 ms |
| 7 | Recanto (Xiongmai) | não | 12,0 | 11,9 | 4,5 → 3,5 | 1.859 → 99 | 64 ms |
| 8 | Casa da Roça (XM535) | sim | 12,5 | 12,5 | 2 → 2,5 | 4.001 → 225 | 146 ms |

### Ritmo e caixa nos canais 1 e 2

`scripts/bateria/ritmo-producao.mjs 120 1,2` (só assiste), trânsito real das 08:58:

| | inferências/s | tempo em ritmo rápido | idade da caixa p50/p90/máx | km/h do veículo p50/p90 |
|---|---|---|---|---|
| canal 1 | 2,59 | 31,6% | 117 / 185 / 295 ms | 16,7 / 42,0 |
| canal 2 | 2,13 | 20,8% | 83 / 159 / 250 ms | 21,4 / 44,3 |

As inferências/s ficam bem abaixo das 5/s nominais porque o portão de movimento só infere quando
há movimento: com a cena parada, custo ~0.

### Quedas de câmera

`node scripts/quedas.mjs 30` (09:01–09:31, só lê): 2 quedas curtas, ambas Xiongmai e ambas com
volta sozinha — câmera 6 fora 3,3 s e câmera 7 fora 0,7 s, às 09:16. As outras 6 câmeras: nenhuma
queda. Saída em `medicoes/2026-10-17_0900_quedas.jsonl`.

### Testes de base (Fase 1), antes de mexer em qualquer coisa

Painel 42/42, gateway 81/81, tipos limpos nos dois, 17 arquivos de teste do detector 17/17,
`build-se-mudou.mjs` sem mudança pendente, `fumaca.mjs` OK.

---

## 2. Achados da varredura

**P1**

1. **Todas as zonas estavam desligadas desde 07:18 de hoje** (6 toques no painel). Zona desligada
   nem chega ao detector: o Zelo ficou 1h50 sem poder alertar nada. Religadas a pedido do dono às
   09:35. Os avisos de pessoa/veículo seguem desligados em 3, 4, 5, 6 e 8 — escolha do dono.
2. **RAM apertada.** O detector usa 692–722 MB privados e a RAM livre chega a 565 MB no econômico;
   o Auto precisa de mais de 550 MB para ficar no 26s. O WorkingSet do detector (135 MB) é muito
   menor que a RAM privada: o Windows está paginando o processo. Com o app do Claude fechado sobra
   ~1,5 GB.
3. **O Zelo só subia quando o usuário entrava no Windows** (tarefa com gatilho de logon). Num PC de
   cliente que reinicia por falta de luz e para na tela de bloqueio, o Zelo não voltava.

**P2**

4. O atalho `ZELO_SECURY_LEVE(TERMINAL)` subia um **segundo gateway** com a tarefa já no ar e morria
   com a porta ocupada.
5. Os atalhos usavam o ícone do `cmd.exe` e do Edge; não havia atalho de iniciar/reiniciar.
6. O painel não tinha `favicon.ico` — só um PNG de 192 px, que o navegador borrava em 16 e 32 px.
7. Câmeras 6, 7 e 8 presas em 12–12,5 q/s (teto 15), com compasso p50 de ~150 ms nas duas Xiongmai.
   Acima do piso de 11; provável limite da própria câmera.
8. A máscara das credenciais da câmera Xiongmai só cobria `password=`: o **usuário** saía inteiro
   no registro e já tinha caído num `medicoes/*.jsonl`.
9. `docs/specs/orcamento-desempenho.md` e `docs/specs/cameras.md` desatualizados (falam em teto de
   4 câmeras e detector ≤ 320 MB).

**P3** — acentuação quebrada nas linhas que o detector repassa ao registro; `[diag]` acusa "parou
de pintar" quando a janela só está oculta; `logs/servico.log` não separa por dia (494 KB).

---

## 3. Frente A — maior ritmo dos canais 1 e 2 com veículo andando

`CUSTO="12 15" bash scripts/bateria/caixa-teto.sh 20`, gravações de 16/10 (20 min por canal,
trânsito de verdade), verdade em cache (`verdade-canal<n>-20.pkl`), caixa que anda ligada, 40 ms de
atraso entre a inferência e o quadro pintado. "Perdeu" = % dos quadros em que a caixa não acompanha
o veículo (IoU < 0,5). Saída: `scripts/bateria/saida/caixa-teto.jsonl`.

**Canal 1** (3.298 casos: 1.759 lento, 1.485 médio, 54 rápido)

| ritmo | inferências | perdeu total | lento | médio | rápido |
|---|---|---|---|---|---|
| 5/s (sem ritmo rápido) | 6.339 | 16,6% | 12,2% | 21,1% | 33,3% |
| 6/s | 6.903 | 15,3% | 12,0% | 18,5% | 35,2% |
| 7/s | 7.517 | 13,4% | 10,9% | 15,9% | 25,9% |
| 8/s | 8.122 | 11,9% | 9,7% | 14,3% | 20,4% |
| **10/s (hoje)** | 9.254 | **10,8%** | **9,6%** | 11,9% | **18,5%** |
| 12/s | 10.362 | 10,9% | 9,8% | **11,8%** | 24,1% |
| 15/s | 11.891 | 11,0% | 10,0% | 11,9% | 20,4% |

**Canal 2** (2.307 casos: 1.104 lento, 1.138 médio, 65 rápido)

| ritmo | inferências | perdeu total | lento | médio | rápido |
|---|---|---|---|---|---|
| 5/s (sem ritmo rápido) | 2.062 | 13,5% | 13,5% | 12,9% | 23,1% |
| 6/s | 2.274 | 13,6% | 13,2% | 13,4% | 24,6% |
| 7/s | 2.505 | 10,6% | 11,9% | 9,3% | 10,8% |
| 8/s | 2.740 | 10,5% | 11,5% | 9,3% | 15,4% |
| **10/s (hoje)** | 3.193 | 8,0% | **9,1%** | 7,0% | **6,2%** |
| 12/s | 3.637 | **7,6%** | 8,3% | **6,5%** | 13,8% |
| 15/s | 4.299 | 9,3% | 9,2% | 9,1% | 12,3% |

**Decisão: 10/s fica; 12 e 15/s vão para os rejeitados.** O critério do prompt (subir só se a caixa
melhorar no médio E no rápido) reprova os dois:

- **12/s** custa +12% de inferências e, na faixa que importa (veículo rápido), piora: canal 1
  18,5 → 24,1% e canal 2 6,2 → 13,8%. O que ele ganha é 0,4 ponto no total do canal 2.
- **15/s** custa +28% de inferências e perde no total nos dois canais (11,0% e 9,3%).
- De 5 para 10/s o ganho é grande e já está em produção desde 16/10 (16,6 → 10,8% e 13,5 → 8,0%).

Como 10/s já é o teto, **nada muda na produção** e não há ganho em oferecer 12 ou 15 na tela. A
escolha por câmera no painel (Automático · 5 · 6 · 7 · 8 · 10) **não foi implementada**: ela só
serviria para DESCER o ritmo, e descer piora a caixa em todas as medidas desta rodada e da de 17/10
de madrugada (~1,5 ponto de caixa perdida a cada −15% de inferências). Fica proposta, sem mexer no
caminho quente do detector na véspera da entrega.

A medida de CUSTO de 12 e 15/s (`ab-ritmo.sh`, ~45 min) foi **interrompida de propósito**: o custo
só decidiria um ritmo que a precisão já reprovou. O custo de 10/s continua o medido em 17/10 de
madrugada: +6,6 pontos de um núcleo.

Ressalva honesta: a faixa "rápido" tem poucos casos (54 e 65), então cada caso vale ~1,8 ponto; a
leitura firme é a do total e a do médio, que são milhares de casos. Mesmo assim, nenhuma leitura
favorece subir de 10/s.

## 4. Frente B — ponta a ponta da entrega

`HORA_INICIO=0 bash scripts/bateria/noite.sh e2e`, na pilha 4801 (nunca na produção), 11:08–11:21.
Saída em `scripts/bateria/saida/noite/e2e.log`.

| teste | resultado |
|---|---|
| `zonas-todas.mjs` (8 câmeras × zonas, parte A + estresse de 3 aparelhos) | **185 de 185 passaram** |
| estresse, 180 s, 3 navegadores | 10 alertas, 10 pushes; mediana 332 ms, p95 630 ms; os 3 aparelhos receberam os 10 e tocaram todos os sons (23 de 22 esperados: a regra de juntar) |
| `licenca-ponta.mjs` | TUDO OK — renovação reconhecida em 65,7 s com 1 consulta; "verificar agora" em 28 ms; endereço mascarado; pasta publicada sem chave privada |
| `licenca-painel.mjs` | TUDO OK — "verificar agora" mostra "Licença renovada", mesma data na seção e na mensagem, celular volta a receber vídeo sem recarregar (231 quadros em 2 s) |
| `abertura-pc.mjs --vezes 5` | TUDO OK — 5 aberturas, **nenhuma câmera congelada**; 1ª imagem 351–442 ms (até 1.335 ms nas Xiongmai na 1ª vez), maior parada 149–320 ms |

## 5. O que mudou nesta rodada

(preenchido ao fim de cada frente)

## 4. COMO FICOU

(preenchido na Fase 5)

## 5. Pendências do dono

(preenchido no fim)
