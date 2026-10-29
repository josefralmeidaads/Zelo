# Câmera fora do DVR (endereço RTSP próprio) — e a câmera do app CareCam Pro

Pedido (12/10/2026): ligar ao Zelo a câmera "Chácara Rodrigues", que hoje só aparece no app
CareCam Pro, com o mesmo padrão das câmeras Intelbras (detecção, avisos, zonas, ao vivo
econômico, mesma latência) e sem piorar nada. Sem PTZ. Regras que continuam valendo: **no
máximo 4 câmeras detectando ao mesmo tempo** e **no máximo 8 câmeras** no painel.

## O que o Zelo passou a aceitar

Qualquer câmera que entregue **RTSP** entra como câmera de endereço próprio, no `.env`:

```
ZELO_RTSP_5="rtsp://usuario:SENHA@endereco:porta/caminho-da-deteccao|rtsp://usuario:SENHA@endereco:porta/caminho-do-ao-vivo"
ZELO_CAMERA_5="|Chácara Rodrigues"
```

- A 1ª URL faz o papel do stream principal do DVR (**detecção**: o de mais definição); a 2ª,
  o do substream (**ao vivo**: o menor, de preferência H.264). Uma URL só = a mesma para os dois.
- O número é a posição no painel, contínua (com 4 canais do DVR, a próxima é a 5).
- Dali para a frente é o mesmo caminho das outras: portão de movimento, modelo, zoom, avisos,
  zonas, foto de perto, ao vivo econômico (se o ao vivo for H.264), reconexão, cães de guarda.
  As câmeras do DVR não mudam (o endereço delas é montado como sempre; há teste disso).
- **Parada, custa zero**: como qualquer câmera, só abre conexão se estiver entre as que
  detectam ou se alguém abrir o ao vivo dela.
- A senha fica só no `.env`. Em log e no painel a URL sai como `rtsp://usuario:***@…`.
- Caractere especial na senha vai escapado na URL (`@` = `%40`, `#` = `%23`, `:` = `%3A`).

Ferramentas:

- **Sonda** (não altera nada na câmera; a senha é perguntada, não vai na linha de comando):
  ```
  cd apps\detector
  .venv\Scripts\python -m zelo_detector.sonda <endereço da câmera>
  .venv\Scripts\python -m zelo_detector.sonda --camera 5      (confere a ZELO_RTSP_5 do .env)
  ```
  Pergunta os streams por ONVIF (portas 6688, 80, 8899, 2020) e, sem ONVIF, tenta os caminhos
  comuns (porta 8554: `/profile0`, `/profile1`). Para cada stream diz codec, tamanho,
  quadros/s, kbps, intervalo entre quadros-chave, tempo para abrir e custo de decodificar, e
  imprime as duas linhas do `.env` com `<SENHA>` no lugar da senha.
- **Câmera RTSP de mentira** (`scripts/rtsp-teste.py`): serve gravações por RTSP em 127.0.0.1,
  para testar esse caminho sem a câmera. Foi com ela que a bateria de 12/10 rodou.

## A câmera "Chácara Rodrigues" (dos prints)

| | |
|---|---|
| App | CareCam Pro |
| Firmware | `ZJ_CG32-2201_V8.57.83` (SDK 3252000), modelo "Test0001" |
| Rede | Wi-Fi "Imicro Chacara Rodrigues", IP **10.0.0.137**, modo P2P / Encaminhar |
| Tipo | duas lentes ("Modo de Ecrã Dividido"), com PTZ (que não será usado) |

### O que foi verificado daqui (12/10, 11h50)
- **10.0.0.137 não responde deste PC** (nem ping, nem as portas 8554, 6688, 554, 80, 8080,
  8899, 5000), enquanto o DVR (10.0.0.30) responde. A câmera está em **outra rede** — a da
  chácara — que por acaso usa a mesma faixa 10.0.0.x do escritório. O Tailscale de hoje só
  leva este PC até a rede do escritório.
- Não entrei na conta do CareCam Pro (derrubaria quem está usando, e senha de conta não é
  coisa para o Zelo guardar). A senha que veio na conversa não foi usada nem gravada em
  lugar nenhum; **vale trocá-la**, já que ficou escrita num chat.

### O que a pesquisa indica (precisa ser conferido na câmera)
Câmeras desta família costumam ter, na rede local, sem depender da nuvem:
- **RTSP na porta 8554**: `/profile0` (principal) e `/profile1` (secundário);
- **ONVIF na porta 6688**, usuário `admin` e uma senha de fábrica conhecida (está nas fontes
  abaixo; não a repito aqui).

Achado depois (12/10, tarde): um projeto aberto de integração local para câmeras CareCam /
Huiyun / YGTek (app CareCam Pro, SDK "ZJ" — o mesmo prefixo do firmware desta câmera) usa o
**servidor RTSP embutido na câmera, porta 8554, `/profile0`**, com dois streams (principal e
secundário), testado num modelo de duas lentes. Segundo ele: **não há chave no app** — o RTSP
já vem ligado; o usuário e a senha do RTSP são **fixos do firmware** (não aparecem no app e
mudam de modelo para modelo; vale testar no VLC antes); a câmera também expõe telnet, então
**não deve ficar exposta à internet**. A troca de lente e o PTZ usam outro canal (com um
"token do dono" tirado dos registros do app) — o Zelo não usa isso.

Isso vem de relatos de donos de câmeras CareCam e de um projeto testado num modelo só, não
de documentação do fabricante, e varia com o firmware. **Não há confirmação para o `ZJ_CG32-2201_V8.57.83`.** Se esta câmera não
servir RTSP nem ONVIF, ela não entra no Zelo sem trocar o firmware — e isso eu não
recomendo (risco de perder a câmera). O caminho pela nuvem/P2P do app fica fora por regra do
projeto: não dá a mesma latência e exigiria a conta.

### Pesquisa aprofundada (12/10, tarde)

Fontes principais: o código do projeto `carecam-ptz` (integração local para câmeras do app
CareCam Pro) e o desmonte de uma câmera ANJIA que usa o mesmo app e a mesma nuvem.

**O que liga essas fontes à câmera da chácara**
- O app é o mesmo (CareCam Pro, da ShenZhen Huiyun Communication Technology).
- A nuvem é a mesma: o firmware desmontado tem a chave `cloud_zj` e aponta para
  `svr.smartcloudcon.com`; o firmware da chácara chama-se `ZJ_CG32-2201_V8.57.83`.
- O projeto `carecam-ptz` lê um arquivo `ZJCONF/config/groupcfg.db` dos registros do app.
- O que **não** bate: modelo e chip. As fontes testaram câmeras com chip Fullhan (AJL33PQ0866 e
  AJ-L73PA1250); a da chácara aparece como "Test0001", chip desconhecido. É a mesma família
  de software, não necessariamente o mesmo aparelho.

**Portas que essas câmeras abrem na rede local**

| porta | serviço | observação |
|---|---|---|
| 8554/TCP | RTSP | ligado de fábrica (`rtsp` no `app.cfg`); `/profile0` = principal (HD), `/profile1` = secundário (SD), `/profile2` existe |
| 6688/TCP | ONVIF | ligado de fábrica |
| 16668/TCP | canal de comando do app (PTZ, lente, visão noturna) | exige o "token do dono", que a nuvem entrega no pareamento |
| 23/TCP | telnet | ligado de fábrica |
| 1300/TCP | serviço de comando | **aceita ordens como administrador sem senha** (CVE-2026-31077) |
| 843, 8699/TCP; 16658, 3702, 5012/UDP | serviços auxiliares e descoberta | o 5012 também executa comandos |

- **Não existe chave de RTSP/ONVIF no app**: são opções de um arquivo interno da câmera, já
  ligadas. O usuário e a senha do RTSP ficam embutidos no programa da câmera e mudam de modelo
  para modelo.
- **Duas lentes:** no modelo testado o RTSP entrega **uma lente por vez** (a grande-angular
  por padrão); a troca para a outra é um comando pelo canal 16668. Não vem tudo empilhado
  num quadro só. Falta confirmar nesta câmera ("Modo de Ecrã Dividido" é do app).
- **Vídeo:** o chip do modelo testado codifica H.264 (até 1080p a 15 quadros/s; 1280×720 a
  25 no modo exercitado). H.264 no secundário é o que o ao vivo econômico do Zelo precisa.
  Nesta câmera, só a sonda diz.
- **Nuvem:** a câmera mantém conexão com o servidor do fabricante e o vídeo do app vai por UDP
  direto ou por relay ("P2P"/"Encaminhar" nos prints), cifrado; não há cliente aberto para esse
  caminho. Movimento e pessoa do app só existem pela nuvem.
- **Visualização no PC pelo fabricante:** há programa de PC para a linha CareCam antiga; para a
  CareCam Pro as fontes só mostram o app do celular (ou emulador de Android).

**O que isso muda no plano**
1. **O teste de daqui já diz algo:** as portas 8554 e 6688 não responderam em 10.0.0.137 pela
   rota do escritório. Como essas câmeras as deixam abertas, é mais um sinal de que ela não
   está na rede do escritório.
2. **Segurança:** por causa da porta 1300 e do telnet, a câmera deve ficar numa rede só dela.
   A opção do mini-roteador (rede própria) passa de "recomendada" para "a certa", e no
   Tailscale convém liberar para este PC só a porta 8554 dela.
3. **Recorte por lente pode não ser preciso** (uma lente por vez no RTSP).
4. Continua valendo: sem um aparelho sempre ligado na chácara não há caminho até este PC.

### Duas lentes
O app mostra duas imagens, uma em cima da outra. Câmeras assim costumam mandar no RTSP **um
quadro só com as duas lentes empilhadas**. Se for o caso, a detecção perde precisão (cada
lente fica com metade da altura na entrada do modelo) e o certo é tratar cada lente como
uma câmera, com recorte. Isso **ainda não está feito**: só dá para acertar vendo o stream de
verdade. A sonda avisa quando a imagem vem mais alta que 4:3.

## Passo a passo para você

1. **Na chácara, com um notebook no Wi-Fi de lá** (com este repositório, ou só a pasta
   `apps/detector` com a `.venv`): rode a sonda no IP da câmera.
   ```
   cd apps\detector
   .venv\Scripts\python -m zelo_detector.sonda 10.0.0.137
   ```
   Na senha, tente a de fábrica do ONVIF dessa família (fontes abaixo). Me mande a saída —
   ela não mostra senha. Se não abrir nada, veja no app CareCam Pro se existe alguma opção
   de ONVIF/RTSP/NVR em "Configurações do dispositivo" ou "Outro" e me diga o que aparece.
2. **Se abriu:** troque a senha de fábrica (se o app deixar) e me diga se na chácara existe
   algum computador que fique sempre ligado. É ele que leva o vídeo até este PC:
   - instalar o Tailscale nele, na mesma conta do escritório;
   - como as duas redes usam 10.0.0.x, anunciar a rede da chácara pelo **4via6** do Tailscale
     (ele dá a cada local um endereço próprio, sem conflito) — ou mudar a faixa do roteador
     da chácara para outra (ex.: 10.0.50.x) e anunciar como sub-rede comum;
   - aprovar a rota no painel de administração do Tailscale.
   São mudanças de rede/Tailscale: quem faz é você (ou o administrador da conta). Eu acompanho
   e confiro daqui com `tailscale ping` e com a sonda.
3. **No `.env` deste PC** (eu ajudo com as linhas exatas quando houver o endereço):
   `ZELO_RTSP_5=...` e `ZELO_CAMERA_5="|Chácara Rodrigues"`. Reiniciar pelo atalho.
4. **No painel:** a câmera aparece como a 5ª. Para ela detectar, marque-a em Ajustes — como o
   teto é de 4 detectando, a que estava há mais tempo sai (o painel avisa qual). Avisos e
   zonas se configuram nela como nas outras.
5. **Medir antes de deixar** (eu faço): `sonda --camera 5`, linha de base e A/B com e sem a
   câmera, e os avisos dela conferidos a olho por um dia.

## Sem computador na chácara: como levar o vídeo até este PC (12/10, tarde)

Na chácara não há computador nem celular fixo, e o escritório e a chácara usam a mesma faixa
10.0.0.x. As câmeras não precisam estar na mesma rede física: o Tailscale junta os locais,
mas **cada local precisa de um aparelho sempre ligado** que faça a ponte.

| opção | o que é | prós e contras |
|---|---|---|
| **A (recomendada): mini-roteador com Tailscale** (GL.iNet e parecidos) | ligado por cabo ao roteador da chácara; a câmera passa a usar o Wi-Fi dele | rede própria (192.168.8.x): **sem conflito com o escritório**, e a câmera fica isolada do resto da rede de lá (ela expõe telnet). Exige refazer o Wi-Fi da câmera no app, no local |
| B: TV box Android (ou celular Android velho na tomada) com Tailscale como roteador de sub-rede | fica no Wi-Fi da chácara | mais barato; mas anuncia a rede 10.0.0.x de lá, a mesma do escritório: só com 4via6 ou mudando a faixa do roteador da chácara |
| C: mudar a faixa do roteador da chácara (ex.: 10.0.50.x) + qualquer aparelho com Tailscale | sem refazer o Wi-Fi da câmera | precisa da senha de administrador do roteador (às vezes só o provedor tem) |

**Nunca anunciar `10.0.0.0/24` a partir da chácara.** O Tailscale trataria as duas rotas como
a mesma rede com reserva e o tráfego das câmeras Intelbras poderia ir parar na chácara: as 4
câmeras do Zelo cairiam. No painel de administração, só aprovar rota de faixa diferente (ou
a rota 4via6 da chácara, que para o local nº 1 é `fd7a:115c:a1e0:b1a:0:1:a00:0/120`).

Ordem sugerida, para uma ida só: (1) quem for à chácara testa no VLC do celular, no Wi-Fi de
lá, `rtsp://admin:<senha de fábrica>@10.0.0.137:8554/profile0`; (2) se abrir, instala o
aparelho da ponte; (3) daqui eu confiro com `tailscale ping` e a sonda e ponho a câmera no `.env`.
Portas abertas no roteador da chácara para a internet: não (senha fixa de fábrica + telnet).

## Decidido em 12/10 (tarde): ida à chácara com o notebook

O usuário vai levar o notebook. O mini-roteador foi descartado. Entrar na conta do app para
o Zelo pegar o vídeo **não é caminho**: não existe API nem programa aberto para a nuvem do
CareCam Pro, e o compartilhamento de dispositivo do app serve para pessoas, não para o Zelo.

### Antes de sair
- No notebook: Tailscale instalado e ligado na conta do escritório (a mesma deste PC).
- Se for um notebook que não tem o Zelo: basta o Tailscale e o VLC (a sonda eu rodo daqui,
  pelo passo 4). Se tiver a pasta `apps/detector` com a `.venv`, dá para rodar a sonda lá.
- Se o notebook for **este PC do Zelo**: enquanto ele estiver fora, as câmeras Intelbras ficam
  sem detecção e sem avisos. Combinar o horário.

### Na chácara (uma ida só)
0. Conectar no Wi-Fi "Imicro Chacara Rodrigues" e rodar, num PowerShell de administrador:
   ```
   tailscale set --accept-routes=false
   ```
   Sem isso o notebook manda tudo o que é 10.0.0.x para o escritório (pela rota do Tailscale)
   e a câmera, que está ali do lado, não responde. **Ao voltar: `--accept-routes=true`.**
1. **A câmera tem RTSP?** No VLC: `rtsp://admin:<senha de fábrica>@10.0.0.137:8554/profile0`
   e depois `/profile1`. Ou a sonda: `.venv\Scripts\python -m zelo_detector.sonda 10.0.0.137`.
   Guardar um print de cada stream e a saída da sonda (ela não mostra senha).
2. **Roteador:** foto da etiqueta (marca e modelo); há senha de administrador?
3. **IP público?** Comparar o IP "WAN" do painel do roteador com o de um site "qual é meu IP".
   Diferentes = o provedor não dá IP público (redirecionar porta não funciona).
4. **Teste completo pelo Tailscale** (se o passo 1 abriu), com o notebook como ponte:
   ```
   tailscale set --advertise-routes=10.0.0.137/32
   ```
   e aprovar essa rota no painel de administração do Tailscale. É `/32`, só a câmera: a faixa
   inteira derrubaria as câmeras Intelbras. Daí o PC do Zelo alcança a câmera e eu rodo a
   sonda, ligo a câmera como a 5ª, meço detecção, avisos e custo, e confiro que o DVR segue
   normal. Ao sair: `tailscale set --advertise-routes=` (vazio) e remover a rota no painel.

### Depois da ida: o que fica na chácara
| caminho | fica lá | depende de |
|---|---|---|
| celular Android velho ou TV box na tomada, com Tailscale anunciando `10.0.0.137/32` (preferido) | um aparelho barato | nada do provedor |
| redirecionar uma porta do roteador para a 8554 da câmera | nada | senha do roteador, IP público e filtro pelo IP deste PC (a senha do vídeo é fixa de fábrica) |
| VPN do próprio roteador | nada | o modelo ter esse recurso |

## Decidido em 12/10 (fim da tarde): o PC do Zelo vai para a chácara, como central

O usuário vai levar **este PC** para a chácara: ele passa a ler a câmera de lá direto na rede
local e as 4 Intelbras do escritório pelo Tailscale, como hoje. Isso dispensa ponte, celular
velho e redirecionamento de porta. (O roteiro de "ida com o notebook" acima vale só para uma
visita de teste; **não** desligar o `accept-routes` neste cenário, senão o DVR some.)

### O nó: as duas redes são 10.0.0.x
Na chácara este PC fica com um endereço 10.0.0.x na placa de rede **e** com a rota 10.0.0.0/24
do escritório pelo Tailscale. No Windows, com prefixos iguais, a rota do Tailscale ganha: tudo
que é 10.0.0.x vai para o escritório e a câmera, ali do lado, não responde. A rota mais
específica sempre vence, então a saída é **uma rota só para a câmera** (e outra para o
roteador de lá), pela placa de rede local. O DVR (10.0.0.30/.31) continua indo pelo Tailscale.

### Conferência automática
`powershell -ExecutionPolicy Bypass -File scripts\chacara-confere.ps1` — só lê (não cria rota,
não muda o Tailscale, não toca no `.env`). Diz em que pé está cada passo abaixo e imprime os
comandos de rota já com a placa e o roteador certos. Fora da rede da câmera ela para no
passo 1 e não testa nada, para não bater na rede do escritório.

### Passo a passo
**Antes de sair**
1. Fechar o Zelo e desligar o PC normalmente. Levar carregador e um cabo de rede.

**Na chácara**
2. Ligar o PC **por cabo** no roteador (Wi-Fi só se não houver jeito) e conferir a internet.
3. Conferir que o Tailscale está ligado e que o DVR responde: `ping 10.0.0.30` (ou `.31`).
4. PowerShell **como administrador** (troque `Ethernet` por `Wi-Fi` se for sem fio):
   ```
   New-NetRoute -DestinationPrefix 10.0.0.137/32 -InterfaceAlias "Ethernet" -NextHop 0.0.0.0
   New-NetRoute -DestinationPrefix 10.0.0.1/32   -InterfaceAlias "Ethernet" -NextHop 0.0.0.0
   ```
   A 1ª é a câmera; a 2ª é o roteador da chácara (se o endereço dele for outro, usar o que
   aparece em "Gateway Padrão" no `ipconfig`). Ficam gravadas e sobrevivem a reinício.
   Desfazer: `Remove-NetRoute -DestinationPrefix 10.0.0.137/32 -Confirm:$false` (e a outra).
5. VLC → Mídia → Abrir Fluxo de Rede: `rtsp://admin:<senha de fábrica>@10.0.0.137:8554/profile0`
   e depois `/profile1`.
6. Abrir o Zelo pelo atalho e conferir as 4 câmeras Intelbras no painel.
7. Chamar o Claude: sonda na câmera, `ZELO_RTSP_5` e `ZELO_CAMERA_5` no `.env`, reinício,
   conferência das 5 câmeras, medição (linha de base, A/B com e sem a 5ª, avisos a olho).
8. No roteador da chácara, **reservar o IP 10.0.0.137 para a câmera** (reserva de DHCP pelo
   MAC `48:8F:4C:C6:08:D7`). Se o IP dela mudar, a rota e o `.env` deixam de valer.

### O que muda com o PC lá (medir no local)
- **A internet da chácara passa a carregar as Intelbras:** ~3,5 Mbps de descida o tempo todo
  (4 streams de detecção) e a subida para os celulares (até ~2 Mbps com 8 câmeras em
  econômico; até ~13 em normal). Se o link for fraco, as Intelbras caem mais. Fazer um teste
  de velocidade lá antes de decidir que ele fica.
- **O PC do escritório (o que leva até o DVR) continua precisando ficar ligado**; hoje é
  desligado à noite, e nesse horário as Intelbras somem, como já acontece.
- **PC sozinho num lugar sem ninguém:** já está configurado para nunca suspender, mas o Zelo
  sobe pelo atalho, à mão. Para voltar sozinho depois de uma queda de energia falta: entrar
  no Windows sem senha e o atalho na inicialização (decisão sua; hoje não está assim).
- **Segurança:** o PC fica na mesma rede de uma câmera com telnet e serviço de comando sem
  senha. O gateway do Zelo só escuta em 127.0.0.1 e o firewall do Windows fica ligado; não
  compartilhar pastas nessa rede.
- **Alternativa mais limpa** às duas rotas: mudar a faixa do roteador da chácara (ex.:
  192.168.50.x). Acaba o conflito de vez; precisa da senha de administrador do roteador.

## Ligada em 12/10 (15h) e ponte pela TV box (16h30)

- **Vídeo:** a senha de fábrica da família abre o RTSP, mas neste firmware os caminhos são
  **`/main`** (H.264 2304×1296, 15 quadros/s, ~1.170 kbps, 3,1 ms para decodificar um
  quadro) e **`/sub`** (H.264 640×360, 15 quadros/s, ~250 kbps, 0,46 ms). Uma lente só,
  quadro inteiro. A câmera confere a senha antes do caminho (401 = senha, 404 = caminho).
  ONVIF, telnet e a porta 1300 estão fechados nela.
- **Rede da chácara:** CGNAT (2º salto 100.72.0.1), NAT que muda de porta por destino, IPv6
  disponível; roteador Intelbras residencial. Não há redirecionamento de porta possível nem
  VPN no roteador: só um aparelho lá dentro com túnel de saída.
- **Ponte:** a TV box (Android 10, Tailscale 1.104.1 pelo APK oficial) na rede Tailscale **do
  Mateus**, anunciando só `10.0.0.137/32`. Precisa de "Use Tailscale subnets" **desligado**
  nela (senão aceita o `10.0.0.0/24` do escritório e não repassa nada). Pela ponte: principal
  a 15,4 quadros/s, abre em 1,2 s; secundário abre em 0,8 s.
- **Cuidado:** as rotas `10.0.0.30/32` e `10.0.0.31/32` que o notebook anuncia nunca podem
  ser aprovadas no painel do Tailscale (o PC do escritório devolve o tráfego do DVR ao
  notebook e as Intelbras caem). A TV box não liga o Tailscale sozinha depois de reiniciar
  sem a "VPN sempre ativa" do Android.

## Busca da câmera que mudou de endereço (12/10, fim da tarde)

Câmera Wi-Fi sem reserva no roteador troca de IP quando o roteador reinicia. Com
`ZELO_BUSCA_<n>="<rede dela em CIDR>"` (até 256 endereços) a câmera ganha:

- **busca automática:** 3 tentativas seguidas sem vídeo → o detector percorre a faixa (porta
  primeiro, em paralelo; depois um `DESCRIBE` do RTSP com a senha e o caminho dela, só em
  quem tem a porta aberta). No máximo uma a cada 10 min. Parado = custo zero;
- **botão "Procurar câmera"** no painel, quando ela está sem sinal;
- achou uma só → troca o endereço das duas URLs (guardado em `.zelo-enderecos.json`, fora do
  `.env`) e o stream religa na tentativa seguinte. Achou no endereço de sempre → avisa que o
  problema é outro. Achou duas iguais → não troca.

### Desempate pela placa de rede (29/10)

O MAC entra na conta **quando aparece**: a máquina do Zelo está na mesma rede das câmeras do
escritório (`192.168.1.102`), e ali a tabela ARP diz quem é quem. `ZELO_MAC_<n>` resolve dois
casos que antes paravam a busca em "varias", sem custo nenhum quando não há busca rodando:

- **a mesma câmera em dois endereços.** A Recanto atendia no `.10` (DHCP novo) e no `.104`
  (o antigo) ao mesmo tempo: dois achados, um aparelho só. Placas iguais → escolhe e segue;
  placas diferentes → continua sendo "duas câmeras iguais, não troco";
- **duas câmeras com a mesma senha**, que o teste de vídeo não separa.

A placa também é um **atalho**: antes de varrer a faixa, a busca olha se a máquina já sabe onde
essa placa está (a câmera fala sozinha na rede). Medido em 29/10, as duas câmeras do escritório:
**12,7 s → 1,3 s**, e o custo em CPU do detector caiu de ~2 s para ~0,2 s por câmera por busca.
Fora da rede da câmera a tabela vem vazia e tudo funciona como antes, só pelo vídeo.

O endereço achado **entra na frente da lista da sonda de rede** (`rede.py`) e apaga a escolha
dela para aquele canal. Sem isso (medido em 29/10) a sonda escolhia entre endereços do `.env`
que podem não existir mais, e o painel mostrava o endereço velho enquanto o vídeo vinha do novo.

### Onde se mexe nisso

- **Painel → Ajustes → "Endereço das câmeras":** o endereço de cada uma, o resultado da última
  busca, **Procurar** por câmera, **Procurar todas agora** e a chave **"Procurar sozinho quando a
  câmera sumir"** (guardada no estado; desligada, só o botão procura).
- **Terminal:** `node scripts/busca-camera.mjs` lista; `… 6` ou `… todas` procura; `… auto on|off`
  liga e desliga a procura sozinha. Fala com o gateway que já está no ar, como um painel — não
  sobe processo nem mexe na produção. Serve para quem entrou por SSH, sem painel na frente.

**A faixa tem de ser só da câmera.** Como a chácara e o escritório usam `10.0.0.x`, uma busca
em `10.0.0.0/24` iria para a rede do DVR. Por isso a faixa da chácara é a do **4via6** do
Tailscale (`fd7a:115c:a1e0:b1a:0:2:a00:0/120` = `10.0.0.0/24` do "site 2"), que a TV box
precisa anunciar além do `/32`. **Pendente:** essa rota ainda não foi criada na TV box, e o
caminho 4via6 pelo Android não foi testado; sem ela a busca não tem onde procurar. A saída
mais simples continua sendo a reserva de DHCP no roteador da chácara.

Testes: `apps/detector/tests/test_busca.py` (câmera RTSP de mentira com senha em 127.0.0.x), 17
casos, incluindo o atalho pela tabela ARP, a mesma câmera em dois endereços e a precedência
sobre a sonda de rede. Prova em rede de verdade (29/10): com o `.env` apontando para um
endereço morto, o Zelo achou a câmera 7 sozinho em 33 s e voltou a transmitir.

## O que foi medido sem a câmera (12/10)
Bateria de 8 câmeras com as câmeras 1 (detectando, com avisos e zonas) e 5 (só ao vivo) como
câmeras de endereço próprio, servidas por RTSP pela câmera de mentira com as mesmas gravações
das outras baterias. Números em `docs/relatorio-2026-10-12-camera.md`.

O que essa bateria **não** diz: quanto custa decodificar o stream desta câmera de verdade
(depende da resolução, do codec e dos quadros por segundo dela — a sonda mede) nem como a
rede da chácara se comporta.

## Fontes
- [CareCam Pro and Onvif (F1ATB)](https://f1atb.fr/carecam-pro-and-onvif/) — ONVIF pelo ONVIF Device Manager, usuário, senha de fábrica e a porta 6688.
- [carecam-ptz (GitHub): integração local para câmeras CareCam/Huiyun/YGTek](https://github.com/dbuezas/carecam-ptz) — RTSP embutido na 8554, senha fixa do firmware, telnet exposto.
- [Desmonte de uma câmera ANJIA com o app CareCamPro (portas, arquivos de configuração, nuvem, falhas)](https://innerfirez.github.io/posts/china-camera-full-teardown/).
- [Engenharia reversa da ANJIA AJL33PQ0866 (chip FH8626V100, duas lentes, 1280×720 a 25 quadros/s)](https://github.com/ArthurKoba/anjia-ajl33pq0866-fh8626v100-reverse) e [o chip FH8626V100 (Fullhan)](https://www.fullhan.com/en/index.php?c=article&id=277).
- [CareCam Pro na App Store (ShenZhen Huiyun Communication Technology)](https://apps.apple.com/us/app/carecam-pro/id1515229115), [CareCam para PC](https://carecam.cc/carecam-for-pc), [fabricante do prefixo de MAC 48:8F:4C (Shenzhen Trolink)](https://maclookup.app/macaddress/488f4c).
- [ipcamtalk: câmera "Care Cam" Wi-Fi/ONVIF](https://ipcamtalk.com/threads/need-help-for-wi-fi-ethernet-onvif-2-4-complaint-chinese-pan-tilt-ip-camera-care-cam.75265) — porta 6688 e `rtsp://…:8554/profile0`.
- [ipcamtalk: ONVIF/RTSP em câmera "V360 Pro"](https://ipcamtalk.com/threads/how-to-enable-onvif-rtsp-etc-on-alliexpress-v360-pro-camera.75308/) — `/profile0` e `/profile1` na porta 8554.
- [ipcamtalk: câmera de duas lentes, como pegar uma lente só](https://ipcamtalk.com/threads/chinese-camera-2-lens-how-to-fetch-only-one-len.73842/) e [duas lentes com RTSP](https://ipcamtalk.com/threads/dual-lens-china-camera-with-rtsp-access.66731/).
- [Elektroda: firmware só atualiza pelo app CareCamPro](https://www.elektroda.com/rtvforum/topic3724699.html).
- [GL.iNet: Tailscale no roteador (acesso remoto à LAN)](https://docs.gl-inet.com/router/en/4/interface_guide/tailscale), [Tailscale: roteador de sub-rede, inclusive Android na tomada](https://tailscale.com/kb/1019/subnets).
- [Tailscale: tráfego da rede local com sub-redes sobrepostas (a rota mais específica vence)](https://tailscale.com/docs/reference/troubleshooting/network-configuration/lan-traffic-overlapping-subnets), [relato: no Windows a rota do Tailscale ganha da rede local](https://github.com/tailscale/tailscale/issues/12248).
- [Tailscale: 4via6 (duas redes com a mesma faixa)](https://tailscale.com/kb/1201/4via6-subnets), [sub-redes sobrepostas](https://tailscale.com/kb/1092/overlapping-ip-ranges), [site a site](https://tailscale.com/docs/features/site-to-site), [tailscale serve](https://tailscale.com/kb/1242/serve).
