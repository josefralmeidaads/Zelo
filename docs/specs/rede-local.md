# Rede das câmeras: dentro e fora da rede local (20/10)

## O relato

> "Se conectamos o notebook numa rede de fora, funciona bem. Se o notebook fica na mesma rede
> local das câmeras do DVR (canais 1 a 4), elas não funcionam."

## O que foi medido (20/10, 11h, nesta máquina)

A máquina estava na rede do escritório: `192.168.1.151` (cabo) e `192.168.1.146` (Wi-Fi).

**1. O endereço do `.env` estava morto.** O DVR alterna entre `.30` e `.31` por DHCP e o `.env`
apontava para `.30`:

| endereço | porta 554 | porta 37777 | vídeo RTSP (DESCRIBE com a senha) |
|---|---|---|---|
| `10.0.0.30` (o do `.env`) | não abre (2,5 s) | não abre | **não** (4,0 s até desistir) |
| `10.0.0.31` | abre (5 ms) | abre (4 ms) | **sim** (225 ms) |

Os canais 1 a 4 estavam há 36 min em "erro" (`/saude`), enquanto o DVR respondia no outro
endereço. Nenhuma parte do Zelo tinha como perceber: o endereço era fixo.

**2. Tudo passa pelo Tailscale, mesmo o que está ao lado.** A mesma conexão TCP, uma deixando o
Windows escolher a rota e outra presa na placa de rede desta máquina:

| destino | pela rota padrão | preso na placa de rede |
|---|---|---|
| `10.0.0.31:554` — DVR (canais 1–4) | sai por `100.64.135.122` (Tailscale), **28,1 ms** | sai por `192.168.1.151`, **14,7 ms** |
| `192.168.1.104:554` — câmera 6, **na mesma rede desta máquina** | sai pelo Tailscale | sai pela placa |
| `192.168.1.103:554` — câmera 7, idem | sai pelo Tailscale | sai pela placa |
| `10.0.0.137:8554` — câmera 5 (Chácara) | sai pelo Tailscale | **não há caminho** (certo: ela é de outro lugar) |

**Por quê:** o Tailscale aceita as rotas anunciadas pelos subnet routers (`RouteAll: true`). O
`DESKTOP-MGICTV7` anuncia `10.0.0.0/24`, `192.168.1.103/32` e `192.168.1.104/32`. O Windows
escolhe a rota mais específica e, no empate, a de menor métrica — a da interface do Tailscale é
**5**, a da placa de rede é **35/40**. Um `/32` ganha de qualquer `/24` local; e, quando o
notebook está na própria `10.0.0.0/24`, o `/24` do túnel empata em tamanho e ganha na métrica.

Consequências dentro da rede local: mais atraso que o necessário e, pior, **as câmeras passam a
depender de outro computador estar ligado** — o PC do escritório é desligado à noite
(`memory/site-dvr-offline-a-noite.md`). Câmera ao lado, caminho dando a volta.

## O que o Zelo passou a fazer

`apps/detector/zelo_detector/rede.py`, com a opção **Rede das câmeras** em Ajustes:

- Cada câmera pode ter **mais de um endereço** (`DVR_HOST=10.0.0.31,10.0.0.30`,
  `ZELO_HOSTS_<n>`). A sonda pergunta a cada um, com a credencial da própria câmera (o mesmo
  `DESCRIBE` do `busca.py`), **se ele entrega vídeo** e **por onde se chega nele**.
- Modo **Local**: prefere endereço que responde por uma placa desta máquina.
  **Externa**: prefere o caminho de fora (como era antes). **Automático** (padrão): fica com o
  que responder, preferindo o caminho direto e, no empate, o mais rápido.
- **Nenhum modo derruba câmera.** A regra é de preferência: sem endereço do caminho preferido,
  vale qualquer um que responda. É o que segura o caso de o dono apertar "Local" no celular, na
  rua, com o computador do Zelo também fora da rede das câmeras.
- Quando o endereço vai pelo túnel **mas também responde direto**, o painel mostra
  "dando volta pelo Tailscale" e a `/saude` lista o canal em `rede.desvios`.

### O modo vale para a máquina que lê as câmeras

Quem lê as câmeras é o computador do Zelo; o celular só recebe a imagem pelo gateway. Então:

- notebook dentro da rede local, celular fora (4G): o modo vale para o notebook; o celular vê
  tudo igual, pelo Tailscale, como sempre;
- os dois fora, ou os dois dentro: idem — o modo nunca olha para a rede do aparelho que assiste.

Por isso o modo fica no estado da máquina (`.zelo-estado.json`), e não por painel como o alvo do
ao vivo econômico ("Vídeo no celular"), esse sim decidido pelo caminho de cada aparelho.

### Custo

Parado não custa nada: nenhum laço e nenhuma thread em espera. A sonda roda só quando o stream
falha 2 vezes seguidas, quando o modo muda, pelo botão do painel, e uma vez na partida — e, na
partida, só para câmera com mais de um endereço. Descobrir a origem da rota padrão não manda
pacote (UDP `connect`); o teste de caminho direto é um TCP na porta, não um stream. No caminho do
vídeo entrou **uma consulta a dicionário** por abertura de stream (`Config.rtsp_url`).

### A sonda não incomoda câmera frágil

Câmera com **um endereço só** não tem escolha a fazer: a sonda olha a porta e o caminho, e
**não abre sessão RTSP**. Isso veio de um susto de 20/10: a CareCam da chácara estava levando
10,6 s para abrir e entregando 0,4 q/s (medido com um leitor independente do Zelo, com o túnel
em 3 ms — ou seja, problema da câmera/rede de lá, não do Zelo), e não faz sentido o Zelo pôr
mais uma sessão numa câmera assim para contar uma coisa que ele já sabe. RTSP só onde há mais
de um endereço e, portanto, uma escolha real.

## Fazer sozinho: a tarefa "Zelo rede" (opcional)

O conserto de verdade do desvio é uma **rota de host**, e escrever rota exige administrador —
que o Zelo não tem, de propósito. A saída é uma tarefa separada, minúscula, com privilégio
alto, que o **Windows acorda** (`scripts/instala-rede-local.ps1 -Instalar`, uma vez):

| acorda quando | para quê |
|---|---|
| a máquina liga | sobe com a rota certa, antes de qualquer usuário entrar |
| uma rede conecta (evento 10000) | chegou na rede das câmeras → aplica |
| uma rede cai (evento 10001) | saiu da rede → desfaz |
| o Zelo pede (`schtasks /run`) | câmera sem resposta ou dando a volta → reavalia |

O último é a rede de segurança: um programa **sem** privilégio pode mandar executar uma tarefa
que **tem** privilégio. Então o gateway (`gateway/src/rota.ts`) pede a reavaliação quando o
detector relata câmera sem resposta ou com desvio — e o decisor, que confere antes e depois de
mexer, tira a rota que não entrega. Sem esse gatilho a rota velha poderia esconder o Tailscale
até a próxima mudança de rede; com ele, a janela é de segundos.

Quem decide é `scripts/rede-rotas.mjs` (Node, não PowerShell: abre em ~40 ms em vez de ~500 ms).
Regras que ele nunca quebra: só põe rota para endereço que **respondeu direto agora**; confere
depois de pôr e **tira na hora** se o caminho novo não entregar; as rotas não são persistentes;
e qualquer surpresa desfaz tudo e sai.

Custo: **nada parado** — nenhum processo de pé, nenhuma verificação de tempos em tempos. Cada
acordada são ~1,6 s de relógio e ~45 ms de CPU (as perguntas vão todas de uma vez; em fila eram
6,6 s). No gateway: uma pergunta na partida (57 ms de relógio, 16 ms de CPU) para saber se a
tarefa existe — sem ela, o recurso fica inerte e nunca mais pergunta nada. E, no máximo, um
pedido por minuto.

## O que o Zelo NÃO faz (decisão do dono)

O Zelo **nunca** mexe em rota por conta própria, e nunca ganha privilégio de administrador. Ele
só aponta o desvio e, no máximo, **pede** à tarefa acima — que só existe se o dono a tiver
criado. Sem a tarefa, "Local" continua valendo para a **escolha do endereço**, que é o que
resolveu o caso de 20/10. Para mexer na mão: `scripts/rede-local.ps1` (prévia, `-Aplicar`,
`-Desfazer`; guarda o estado anterior em `medicoes/`).

## Variáveis

| variável | para quê |
|---|---|
| `DVR_HOST` | um ou mais endereços do DVR, separados por vírgula. O 1º é o padrão |
| `ZELO_HOSTS_<n>` | endereços alternativos de uma câmera de endereço próprio |
| `ZELO_REDE` | ponto de partida do modo (`automatico`, `local`, `externa`) |

Arquivo de estado: `.zelo-rede.json` (modo e endereço em vigor por câmera), ao lado dos outros
dados, fora do `.env`. Endereço que saiu do `.env` não volta: o `.env` manda.

## Como testar

```bash
node scripts/bateria/rede-modo.mjs          # ponta a ponta: gateway + detector falso + 3 painéis
node scripts/rede-rotas.mjs                 # prévia do decisor de rotas, sem mudar nada
cd apps/detector && PYTHONPATH=. .venv/Scripts/python tests/test_rede.py
cd apps/gateway  && pnpm test               # inclui test/rota.test.ts (o pedido é raro e opcional)
```
