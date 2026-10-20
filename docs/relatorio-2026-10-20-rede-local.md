# Rede local × Tailscale: por que as câmeras do DVR sumiam, e o conserto (20/10)

Relato do dono: *"de fora funciona bem; com o notebook dentro da rede local das câmeras, os
canais 1 a 4 não funcionam"*. Na hora do atendimento os canais 1–4 estavam há **36 minutos** em
"erro" (`/saude`), com o notebook no escritório.

## 1. O que estava acontecendo (duas coisas, não uma)

### 1.1 O endereço do `.env` estava morto

O DVR alterna entre `10.0.0.30` e `10.0.0.31` por DHCP. O `.env` apontava para `.30`:

| endereço | TCP 554 | TCP 37777 | TCP 80 | vídeo RTSP (DESCRIBE com a senha) |
|---|---|---|---|---|
| `10.0.0.30` (o do `.env`) | não abre (2,5 s) | não abre | não abre | **não** (4,0 s até desistir) |
| `10.0.0.31` | abre (5 ms) | abre (4 ms) | abre (4 ms) | **sim** (225 ms) |

O Zelo não tinha como perceber: o endereço era um só e fixo. A busca que já existia
(`busca.py`) nunca cobriu isso — ela é só para câmera de endereço próprio e tem a ordem
explícita de **nunca varrer a rede do DVR**.

### 1.2 Tudo sai pelo Tailscale, inclusive o que está ao lado

Mesma conexão TCP, uma deixando o Windows escolher a rota e outra presa na placa de rede:

| destino | rota padrão (o que o Zelo usava) | preso na placa de rede |
|---|---|---|
| `10.0.0.31:554` — DVR, canais 1–4 | sai por `100.64.135.122` (Tailscale) — **28,1 ms** | `192.168.1.151` — **14,7 ms** |
| `192.168.1.104:554` — câmera 6, **na mesma rede do notebook** | pelo Tailscale | pela placa |
| `192.168.1.103:554` — câmera 7, idem | pelo Tailscale | pela placa |
| `10.0.0.137:8554` — câmera 5 (Chácara) | pelo Tailscale | **não há** (certo: é de outro lugar) |

**Causa:** o Tailscale aceita as rotas dos subnet routers (`RouteAll: true`). O
`DESKTOP-MGICTV7` anuncia `10.0.0.0/24`, `192.168.1.103/32` e `192.168.1.104/32`. O Windows usa
a rota mais específica e, no empate, a de menor métrica — a da interface do Tailscale é **5**, a
da placa de rede é **35/40**. Um `/32` do túnel ganha de qualquer rede local, e dentro da própria
`10.0.0.0/24` o `/24` do túnel empata em tamanho e ganha na métrica.

Efeito prático: dentro da rede local, as câmeras **dependem de outro computador estar ligado** —
e o PC do escritório é desligado à noite. Câmera ao lado, caminho dando a volta.

## 2. O que foi feito

### 2.1 Vários endereços por câmera, escolhidos por sonda

`DVR_HOST` e `ZELO_HOSTS_<n>` aceitam uma lista. O detector pergunta a cada endereço, com a
credencial da própria câmera (o mesmo `DESCRIBE` do `busca.py`), **se ele entrega vídeo** e
**por onde se chega nele** (`direto`, `tailscale`, ou `tailscale` com `desvio` quando também
responde direto). Novo módulo `apps/detector/zelo_detector/rede.py`.

### 2.2 Opção no painel: Rede das câmeras — Local · Automático · Externa

Em Ajustes. **Automático** (padrão) fica com o endereço que responder, preferindo o caminho
direto e, no empate, o mais rápido. **Local** e **Externa** forçam a preferência.
**Nenhum modo derruba câmera**: sem endereço do caminho preferido, vale qualquer um que responda.

### 2.3 O modo vale para a máquina que lê as câmeras

Quem lê as câmeras é o computador do Zelo; o celular só recebe a imagem pelo gateway. O modo fica
no estado da máquina (`.zelo-estado.json`) e **não** por painel. Caso coberto por teste: o dono
aperta "Local" **no celular, na rua**, com o computador do Zelo também fora da rede das câmeras —
nenhuma câmera pode cair por causa disso. (O que é por aparelho continua sendo o "Vídeo no
celular", que decide pelo caminho de cada painel.)

### 2.4 O que o Zelo NÃO faz

Quando a câmera está ao lado e o túnel está no caminho, quem resolve é uma **rota de host** no
Windows, e isso exige administrador — a tarefa "Zelo" roda com privilégio limitado, de propósito.
O Zelo **aponta** o desvio (painel e `/saude`) e deixa o conserto com o dono:
`scripts/rede-local.ps1` (prévia sem mudar nada, `-Aplicar`, `-Desfazer`, estado anterior em
`medicoes/`, rotas não persistentes). **Ainda não foi aplicado: é decisão do dono.**

## 3. Antes × agora

### 3.1 Câmeras (produção)

| | antes (11h23) | agora (11h32) |
|---|---|---|
| canais 1–4 (DVR) | **erro há 36 min**, nenhum quadro | **streaming**, 14,4–14,8 q/s |
| câmeras com imagem | 4 de 8 | **8 de 8** |
| média de quadros/s do ao vivo | 6,5 | **13,7** |
| `conexoes_com_problema` (`/saude`) | 4 | **0** |
| endereço do DVR | `10.0.0.30` fixo no `.env` (morto) | `10.0.0.31`, escolhido por sonda |

Quadros por segundo por câmera, 30 s de medição com as 8 ao vivo (produção, `fluidez.mjs`):

| câmera | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| q/s | 14,8 | 14,8 | 14,4 | 14,4 | 14,8 | 12,3 | 11,8 | 12,4 |
| travadas na pintura | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

### 3.2 Custo do recurso

| | antes | agora |
|---|---|---|
| threads em repouso | — | **nenhuma a mais** (o módulo só cria thread durante uma sonda) |
| RAM do objeto de rede | — | **0,9 KB** |
| montar a URL do stream (uma vez por abertura) | 5,97 µs | **5,96 µs** (uma consulta a dicionário) |
| uma sonda dos 2 endereços do DVR | — | 4,15 s de relógio, **31 ms de CPU**, em segundo plano |
| quando a sonda roda | — | falha do stream (2 seguidas), troca de modo, botão do painel, e na partida **só para câmera com mais de um endereço** |

CPU/RAM da produção **não são comparáveis** entre as duas medições: antes havia 4 câmeras
mortas e 2 detectando; agora há 8 câmeras no ar e 6 detectando — o trabalho dobrou, por isso o
detector saiu de 31,9% para 65% (normal). O custo do recurso em si está na tabela acima. Um
A·B·B·A intercalado na pilha 4801 com o mesmo conjunto de câmeras fica para depois das 19h,
quando dá para rodar bateria pesada sem derrubar a produção.

## 4. Testes

| teste | o que cobre | resultado |
|---|---|---|
| `apps/detector/tests/test_rede.py` (24) | escolha por modo, "Local" do celular fora de casa, URL do DVR e da câmera própria, arquivo ilegível, endereço que saiu do `.env`, sonda que estoura, senha fora da mensagem | ok |
| `scripts/bateria/rede-modo.mjs` (11) | ponta a ponta: gateway + detector falso + 3 painéis (notebook, celular em outra rede, painel que chega depois), estado gravado, `/saude`, modo inválido, botão de testar | ok |
| testes que já existiam | detector (config, busca, caminho, vivo, recodifica), gateway (97), painel (54) | ok |
| produção | reinício pelo `reinicia-producao.ps1`, fumaça leve e completa, 8 câmeras, botão "Testar os endereços agora" | ok |

## 5. O que o painel mostra agora

```
Rede das câmeras            [ Local ] [ Automático ] [ Externa ]
Canal 1   10.0.0.31   pelo Tailscale  112 ms   dando volta pelo Tailscale
Canal 2   10.0.0.31   pelo Tailscale  1926 ms  dando volta pelo Tailscale
...
Chácara Rodrigues  10.0.0.137  pelo Tailscale
Casa da Roça       10.0.0.155  pelo Tailscale
```

`/saude` traz o mesmo em `rede.modo`, `rede.desvios` e `rede.cameras`. Hoje: **6 desvios**
(canais 1–4 e as câmeras 6 e 7, todas na rede do escritório); as da chácara (5 e 8) não têm
desvio — para elas o Tailscale é o único caminho mesmo, e está certo.

## 6. Pendente de decisão do dono

1. Aplicar `scripts/rede-local.ps1 -Aplicar` (rota de host; ganho medido: 28,1 → 14,7 ms no DVR
   e independência do PC do escritório estar ligado). Reversível com `-Desfazer` e some sozinho
   no próximo reinício do Windows.
2. A·B·B·A intercalado na pilha 4801 depois das 19h, se quiser o número de CPU com o mesmo
   conjunto de câmeras.

## 7. Aplicado no fim do dia (20/10, 13h20)

O dono instalou a tarefa (`instala-rede-local.ps1 -Instalar -ComMetrica`, como administrador).
Três coisas que só a instalação de verdade mostrou, e que estão consertadas:

1. **Tarefa de SYSTEM é fechada**: o gateway levava "Acesso negado" no `schtasks /run`. A
   tarefa passou a dar ao dono do Zelo o direito de **ler e executar** (e só isso).
2. **Pôr SYSTEM como DONO da tarefa dá `0x8007051B`** — nem administrador faz sem privilégio
   de restauração, e não é preciso: basta a lista de permissões.
3. **A rota de host sozinha não resolvia as câmeras 6 e 7**: o Tailscale anuncia as duas em
   `/32`, o prefixo mais específico que existe, então empata com a nossa rota e decide a
   métrica (5 do túnel contra 35/40 das placas). `-ComMetrica` baixou Ethernet para 2 e Wi-Fi
   para 3. O DVR não precisava disso: para ele o anúncio é `/24`, e `/32` ganha de `/24`.

### Antes × agora, com tudo aplicado

| câmera | caminho antes | caminho agora | q/s |
|---|---|---|---|
| 1–4 (DVR) | Tailscale, 28,1 ms | **direto** | 15,0 |
| 5 Chácara | Tailscale | Tailscale (único caminho) | 15,0 |
| 6 Garagem | Tailscale | **direto** | 12,5 |
| 7 Recanto | Tailscale | **direto** | 11,6 |
| 8 Casa da Roça | Tailscale | Tailscale (único caminho) | 12,5 |

`/saude`: `ok: true`, 0 conexões com problema, **0 desvios**, média de 14 q/s com as 8 ao vivo
(eram 6,5 no começo do dia, com 4 câmeras mortas). Registro do gateway na partida:
`[rota] tarefa "Zelo rede" encontrada: o Zelo pode pedir reavaliação das rotas`.

### Como desfazer

```bash
powershell -File scripts\instala-rede-local.ps1 -Remover
```
Tira as rotas, devolve as métricas (Ethernet 35 e Wi-Fi 40, as duas automáticas, guardadas em
`.zelo-metricas.json`) e apaga a tarefa. As rotas também somem sozinhas num reinício do
Windows — a tarefa as repõe.
