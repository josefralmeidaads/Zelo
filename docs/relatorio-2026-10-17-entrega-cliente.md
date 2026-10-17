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
   10:26:44 (3h08 sem poder alertar). Os avisos de pessoa/veículo seguem desligados em 3, 4, 5, 6 e 8 — escolha do dono.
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

## 5. Frente C — celular em rede móvel

`HORA_INICIO=0 bash scripts/bateria/noite.sh celular`, 11:21–11:46, pilha 4801 com 8 câmeras e 6
detectando, `medir4g.mjs` entrando como **aparelho de fora** (`x-forwarded-for`), 5 perfis de rede,
2 rodadas de cada modo, intercaladas (auto-1 · econ-1 · auto-2 · econ-2), 60 s por perfil.

| rede | modo | q/s por câmera | pior câmera | s abaixo de 11 q/s | atraso p50/p95 | Mbps | alerta p50 |
|---|---|---|---|---|---|---|---|
| 4G rápido e estreito 5 Mbps | auto | 13,9 | 12,0 | 2,5 / 472 | 18,5 / 29,5 ms | 1,67 | 52 ms |
| | econômico | 13,9 | 12,0 | 1,5 / 472 | 17,5 / 28,5 ms | 1,63 | 49,5 ms |
| 4G bom e nervoso 20–70 Mbps | auto | 13,9 | 12,1 | 6,5 / 472 | 67 / 203,5 ms | 1,81 | 115 ms |
| | econômico | 13,9 | 11,9 | 12 / 472 | 67 / 209 ms | 1,60 | 112,5 ms |
| 4G bom 8 Mbps | auto | 13,9 | 11,9 | 1,5 / 472 | 48,5 / 58 ms | 1,84 | 79 ms |
| | econômico | 13,9 | 12,0 | 0,5 / 472 | 47,5 / 57 ms | 1,63 | 72 ms |
| 4G médio e nervoso 2–8 Mbps | auto | 13,2 | 11,4 | 89,5 / 472 | 149,5 / 613,5 ms | 1,69 | 226,5 ms |
| | econômico | 13,5 | 11,7 | 59 / 476 | 93,5 / 473 ms | 1,58 | 123,5 ms |
| 4G médio 3 Mbps | auto | 13,4 | 11,4 | 92 / 472 | 104 / 554 ms | 1,57 | 131 ms |
| | econômico | 13,7 | 11,9 | 64,5 / 476 | 85,5 / 505 ms | 1,61 | 343 ms |

**O "Automático" está escolhendo certo:** em todos os 5 perfis ele passou ao econômico (H.264) por
conta própria — todas as linhas de hoje vieram com `tipos: {"video": …}`. As 8 câmeras ao vivo cabem
em **1,6–1,8 Mbps** e entregam **13,2–13,9 q/s**, com a pior câmera sempre **acima do piso de 11**.

Limite honesto: nas duas redes ruins (3 Mbps e 2–8 Mbps nervosa) o q/s cai abaixo de 11 em 13–19%
dos segundos medidos (59–92 s de 472), com o atraso p95 indo a 0,5–0,6 s. Nas outras três redes isso
fica em 0,1–2,5%.

**Armadilha registrada:** `scripts/bateria/saida/noite/celular.jsonl` **acumula rodadas**. Na
primeira leitura eu misturei as 20 linhas da rodada anterior com as 20 de hoje e cheguei à conclusão
errada de que o "Automático" não estava trocando de modo. Só valem as últimas 20 linhas (as de hoje
vêm com `tipos.video`; as antigas, com `tipos.frame`).

## 6. Zonas e som em uso de verdade (produção, 11:15–11:47)

Enquanto a bateria rodava na pilha, o dono testou no celular. A produção registrou:

- Alertas de zona saindo normalmente: campainha do Canal 3 e da Garagem, invasão da Chácara.
- Android tocando o som: `campainha: tocou (relógio andou 400 ms em 400; running)`.
- Um caso às 11:23:24 de `RELÓGIO PARADO (mudo?)` — e a **reserva `<audio>` cobriu**
  (`tocou pelo elemento de áudio`). É a correção de 16/10 funcionando em campo.
- A zona 3/invasão foi desligada pelo dono às 11:15:40 e **continua desligada** — não mexi.

## 7. O que mudou nesta rodada

| mudança | antes | depois | custo |
|---|---|---|---|
| favicon do painel | só PNG de 192 px (borrado em 16/32) | `favicon.ico` 16/32/48/64 + PNG de 32, desenhados em cada tamanho | +9 KB no painel, servidos uma vez |
| ícone dos atalhos | `cmd.exe` e Edge | escudo do Zelo (`scripts/zelo.ico`) nos três | 0 |
| atalho de iniciar/reiniciar | não existia | `ZELO_SECURY_LEVE(INICIAR-REINICIAR)` → `reinicia-producao.ps1`, janela com o resultado | 0 |
| atalho TERMINAL com o Zelo no ar | subia um 2º gateway e morria com a porta ocupada | `porta-livre.mjs` recusa e explica o que fazer | ~30 ms na partida |
| som de dois alertas | fila pela ordem de chegada | fila pela hora de **criação** do alerta (`ts`) | 0 (janela de espera medida e rejeitada) |
| credencial da câmera Xiongmai no registro | `user=<usuário>` saía inteiro | `user=***`, como a senha | 0 |
| ritmo dos canais 1 e 2 | 10/s (não medido acima disso) | 10/s **confirmado como teto**; 12 e 15/s rejeitados | 0 (nada mudou) |
| `instala-servico.ps1` | só gatilho de logon; falhava em silêncio | opção `-AoLigar` (boot, como SYSTEM) e recusa clara sem administrador | 0 |

## 8. COMO FICOU

Produção reconstruída e reiniciada às 11:51 por `scripts\reinicia-producao.ps1` (build + fumaça na
pilha + reinício + conferência). Conferido depois: `/saude` ok, licença **ativa**, teto Automático
com 6 ativas, 8 câmeras entregando quadro, detector com 3,38 s de CPU em 8 s e 296 MB,
`favicon.ico` servido em `http://localhost:4800/favicon.ico` (HTTP 200, 7.878 bytes).

Retrato de depois: `medicoes/2026-10-17_1153_base-depois/`, mesma ferramenta e mesmas 2 rodadas.

| fase | | detector CPU | detector RAM | gateway CPU/RAM | GPU | RAM livre | q/s médio | travadas |
|---|---|---|---|---|---|---|---|---|
| parado | antes | 102,6% | 698 MB | 5,8% / 34 MB | 10,4% | 827 MB | — | — |
| | depois | 39,9% | 649 MB | 0,1% / 52 MB | 11,3% | 990 MB | — | — |
| normal | antes | 120,5% | 693 MB | 8,0% / 33 MB | 12,4% | 618 MB | 13,7 | 46,5 |
| | depois | 64,4% | 656 MB | 3,4% / 60 MB | 11,8% | 1.089 MB | 13,9 | 23 |
| econômico | antes | 134,7% | 722 MB | 10,7% / 44 MB | 13,5% | 565 MB | 14,0 | 37 |
| | depois | 63,8% | 679 MB | 3,2% / 63 MB | 13,1% | 1.086 MB | 14,0 | 10,5 |

**Isto é um retrato, não um ganho atribuível — e a diferença não é desta rodada.** Nada do que
mudou aqui toca o caminho quente do detector (só uma expressão regular de registro) nem o do
gateway. O que mudou foi a máquina: de manhã o app do Claude consumia ~230% de um núcleo em 6
processos com ~1,5 GB, a RAM livre estava em 565–827 MB e o painel do dono estava aberto durante a
fase "parado" (por isso o gateway aparecia a 5,8% quando deveria estar perto de zero). À tarde
sobrava 1 GB. O que se pode afirmar é o contrário do ganho: **com a máquina folgada, o Zelo custa
menos da metade** — e isso mede o peso do que roda ao lado dele, não o do Zelo.

O que vale comparar, porque não depende da carga: **q/s por câmera igual** (1–5 em 14,8–15,0;
6 e 8 em 12,4–12,5; 7 em 11,9) e nenhuma câmera abaixo do piso de 11.

## 9. O Zelo precisa esperar o Tailscale para subir? (pergunta do dono, 17/10)

**Não precisa** — verificado no código e no Windows, não por suposição:

| o que | o que foi conferido | conclusão |
|---|---|---|
| Tailscale | serviço `Tailscale`, `StartMode=Auto`, `StartName=LocalSystem`, `DelayedAutoStart=False` | sobe no boot **sem ninguém entrar** |
| câmera fora do ar na partida | `camera.py:1228` — o laço é `while not self._parar.is_set()` e **nunca desiste**; espera 0,3 s dobrando até no máximo **15 s**; `_espera_caminho()` fica na sonda até a câmera aceitar conexão | conecta sozinho assim que o caminho existe |
| licença sem rede | `licenca.ts` — 1ª consulta **30 s depois** de subir, depois a cada 24 h, com cache em disco | boot sem rede é inofensivo |
| varredura de rede no boot | `busca.py` só roda em câmera com `ZELO_BUSCA_<n>`; o `.env` **não tem nenhuma** | não há risco de varrer a rede do cliente |
| painel | servido do `localhost:4800` | o Tailscale só é necessário para o **celular** chegar |

**Mesmo assim entrou um ajuste:** o gatilho de boot leva **30 s de espera** (`$boot.Delay = "PT30S"`).
Não é necessidade — é para o Zelo não disputar o boot do Windows com o Tailscale e não encher o
registro de "sem caminho até a câmera" nos primeiros segundos. Sem isso, no pior caso cada câmera
chegaria aos 15 s de espera e as primeiras imagens demorariam até ~1 min.

Entrou também `scripts/confere-apos-reinicio.ps1` (só lê): confere a tarefa, o Tailscale, os
processos, o `/saude`, a licença e as câmeras, e diz o caminho de volta se algo falhar. Validado
contra o estado de hoje: aponta certo o único item pendente (sem gatilho de boot) e aprova o resto.

## 10. Pendências do dono

1. **Aplicar o início automático ao ligar a máquina** (aprovado por você em 17/10, mas o Windows
   pediu administrador e o aviso de elevação foi cancelado — a tarefa **não** foi alterada). Abra o
   PowerShell **como administrador** na pasta do projeto e rode:

   ```
   powershell -ExecutionPolicy Bypass -File scripts\instala-servico.ps1 -AoLigar
   ```

   Depois **reinicie o PC sem entrar no Windows** e, da outra máquina ou do celular, confira que o
   painel abre. Se o detector não subir (risco real: a GPU na sessão 0, rodando como SYSTEM), volte
   com `schtasks /create /tn Zelo /xml medicoes\2026-10-17_tarefa-zelo-antes\Zelo.xml /f`.
2. **Zona 3/invasão está desligada** desde as 11:15:40 (você desligou durante o teste). Religar se
   não foi de propósito.
3. **RAM:** fechar o app do Claude quando não estiver usando devolve ~1,5 GB. Com ele aberto a RAM
   livre chegou a 565 MB e o Auto precisa de > 550 MB para ficar no 26s.
4. **Câmeras 6, 7 e 8 em 12–12,5 q/s** (teto 15): conferir no app/ONVIF de cada câmera se o limite
   é delas antes de mexer no Zelo.
5. Decisões antigas ainda abertas: DVR principal a 15 q/s, canal 4 detectando, app nativo para som
   com o app fechado, UDP 41641/IPv6 no roteador do escritório.
6. Falta você conferir no celular: caixa com carro passando nos canais 1 e 2, e "Todas ao vivo" no
   iPhone em 4G de verdade.

## 4. COMO FICOU

(preenchido na Fase 5)

## 5. Pendências do dono

(preenchido no fim)
