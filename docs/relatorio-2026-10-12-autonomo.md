# Relatório — quadros por segundo automáticos, falsos positivos e bateria final (12/10/2026, noite)

Branch `feat/autonomo`. Rollback: tag `backup/2026-10-12-antes-autonomo`.
Tudo medido com a versão buildada (gateway `dist`, painel `dist`; nenhum Vite ou turbo rodando).

## 1. O que entrou

- **Seletor de quadros por segundo do ao vivo normal** em Ajustes: Automático · 11 · 12 · 13 ·
  14 · 15. Vale para todos os aparelhos e fica salvo no gateway.
- **Automático** (`detector/fps.py`, padrão): começa em 15 e baixa (até 12) quando
  - nenhum painel em vídeo normal consegue receber os quadros (o gateway informa a fração
    descartada pelo painel mais bem ligado: um celular em 4G não baixa os quadros de quem está
    no computador), ou
  - a máquina está sem folga: CPU acima de 85%, RAM livre abaixo de 350 MB ou inferência
    acima de 120 ms.
  Volta a subir 1 a cada 10 s de folga. Sem ninguém assistindo não decide nada (custo zero).
  O piso do automático é 12 porque com teto 11 a entrega fica em 10–11 nos segundos ruins.
- **Aviso sem esperar a central de alarme:** com alguma câmera marcada para avisar (e aparelho
  inscrito), a vigia mantém o estado do alarme lido a cada 30 s. Antes, o primeiro aviso depois
  de 60 s parado esperava a leitura da central (~250 ms; segundos quando ela demora).

O ao vivo econômico (H.264) não passa pelo teto: é repassado no ritmo da câmera (15).

## 2. Produção, 5 câmeras ao vivo (60 s no normal, 45 s no econômico)

| | Início do dia (teto 12, sem folga) | Tarde (teto 15, folga) | Agora (automático) |
|---|---|---|---|
| Normal: quadros/s por câmera | 11,3 a 11,8 | 14,7 a 15,0 | 14,9 a 15,0 |
| Normal: pior segundo | 8 | 10 | 13 |
| Normal: segundos abaixo de 11 | 14 de 295 | 3 de 295 | 0 de 295 |
| Econômico: quadros/s por câmera | 15,0 | 14,9 a 15,0 | 15,0 |
| Econômico: pior segundo | 14 | 12 | 14 |

A medida de agora não pegou nenhum apagão do Tailscale; quando pega, todas as câmeras vão a
zero por 5–10 s (ver o relatório anterior, 6.4). Isso não mudou.

## 3. Bateria: teto fixo em 15 × automático (5 câmeras, dia e noite, 5 redes, dois modos)

Mesma pilha de teste da bateria anterior, 30 s por medida, fixo e automático intercalados.

| Normal (JPEG) | Quadros/s dia | Pior segundo dia | Atraso mediano/p95 dia | Quadros/s noite | Atraso mediano/p95 noite |
|---|---|---|---|---|---|
| Cabo/Wi-Fi | 15,7 → 15,7 | 15 → 15 | 2/4 → 1/4 ms | 15,8 → 15,7 | 2/3 → 1/3 ms |
| 5G | 15,6 → 16,0 | 14 → 14 | 26/35 → 29/40 ms | 15,6 → 15,6 | 28/36 → 28/35 ms |
| 4G bom (8 Mbps) | 7,3 → 7,3 | 4 → 2 | 369/745 → 327/603 ms | 9,9 → 10,0 | 333/600 → 350/622 ms |
| 4G médio (3 Mbps) | 2,6 → 2,6 | 0 → 0 | 289/712 → 281/722 ms | 3,6 → 3,6 | 349/883 → 325/800 ms |
| 4G ruim (1 Mbps) | 0,6 → 0,7 | 0 → 0 | 421/1.402 → 470/1.727 ms | 1,2 → 1,1 | 420/1.385 → 422/1.471 ms |

| Econômico (H.264) | Quadros/s dia | Pior segundo dia | Atraso mediano/p95 dia | Quadros/s noite | Pior segundo noite |
|---|---|---|---|---|---|
| Cabo/Wi-Fi | 15,6 → 15,5 | 15 → 15 | 0/1 → 1/2 ms | 15,7 → 15,7 | 15 → 15 |
| 5G | 15,6 → 15,5 | 15 → 14 | 26/35 → 27/35 ms | 15,6 → 15,6 | 14 → 14 |
| 4G bom | 15,6 → 16,0 | 14 → 14 | 48/58 → 47/55 ms | 15,6 → 15,8 | 15 → 14 |
| 4G médio | 15,6 → 15,6 | 11 → 12 | 81/415 → 82/334 ms | 15,7 → 16,2 | 13 → 9 |
| 4G ruim | 5,1 → 4,7 | 0 → 0 | 1.507/6.447 → 733/3.188 ms | 4,6 → 5,5 | 0 → 0 |

Leitura honesta: em rede boa o automático é igual ao fixo em 15; em 4G, no vídeo normal, ele
baixou o teto (15 → 13 → 12) e voltou a 15 quando a rede melhorou, com ganho pequeno e dentro
da variação entre rodadas. CPU do detector na média das 20 medidas: 42,8% → 44,0% de um núcleo
(igual). Os números do 4G médio e ruim balançam com os engasgos sorteados da rede de mentira.

Primeira versão do automático, corrigida depois de medir: baixava os quadros de todo mundo por
causa de um painel em rede ruim e levava 2 minutos para voltar ao máximo.

## 4. Estresse: 8 câmeras (4 detectando, 4 só ao vivo), 40 s por medida

| | Quadros/s (pior câmera) | Pior segundo | Abaixo de 11 | Atraso mediano/p95 | Banda | CPU detector |
|---|---|---|---|---|---|---|
| Normal, cabo | 15,6 (15,6) | 15 | 0 de 320 | 2/4 ms | 16,8 Mbps | 88% de um núcleo |
| Normal, 4G bom | 5,0 (4,1) | 1 | 312 de 312 | 403/687 ms | 5,4 Mbps | 84% |
| Econômico, cabo | 15,5 (15,4) | 15 | 0 de 320 | 0/2 ms | 1,8 Mbps | 59% |
| Econômico, 4G bom | 15,6 (15,6) | 14 | 0 de 312 | 48/59 ms | 1,9 Mbps | 67% |
| Econômico, 4G médio | 15,6 (15,6) | 10 | 8 de 312 | 86/418 ms | 1,8 Mbps | 75% |

Na rodada da manhã (teto 12) as mesmas 8 câmeras davam ~12,3 quadros/s no normal e ~15,4 no
econômico. A primeira tentativa deste estresse deu uma câmera sem vídeo no econômico: era a
pilha de teste herdando do `.env` a câmera da chácara de verdade; corrigida a pilha, sumiu.

## 5. Atraso dos avisos (do evento até chegar ao serviço de push, pilha de teste)

| Tipo | Dia: mediana / p95 / pior | Noite: mediana / p95 / pior |
|---|---|---|
| Aviso de pessoa/veículo (105 e 48 avisos) | 26–28 / 46 / 82 ms | 22–23 / 36 / 43 ms |
| Campainha (zona) | 39–41 / 67 / 85 ms | 24–28 / 26 / 30 ms |
| Invasão (zona) | 26–29 / 43 / 50 ms | 26–32 / 31 / 34 ms |

Dentro do Zelo o aviso já sai em 20–40 ms. O que o usuário sente a mais é o caminho até a
Apple (~195 ms com a conexão aquecida, medido em 11/10) e o momento em que a detecção acontece.
O envio já usa `Urgency: high` e validade curta, como a Apple recomenda para entrega imediata.
O que ainda podia atrasar — esperar a central de alarme — foi tirado nesta rodada (item 1).

## 6. Falsos positivos: o que as fotos reais dos avisos mostram

As 200 fotos de avisos guardadas pela produção (10 e 11/10):

- **Câmera 4, "pessoa": 22 de 30 fotos são as telhas do telhado**, de noite (10/10,
  22h03–22h26) e de dia (11/10, 6h36–7h18). Pessoas de verdade: 5; 3 não dá para dizer.
- **Câmera 3, "pessoa": 24 de 30 fotos são falsas** — prateleiras no canto de baixo à
  esquerda em infravermelho (10) e o banco de um carro parado dentro da loja visto pelo
  para-brisa (16, entre 5h55 e 6h15 de 11/10). Pessoas de verdade: 4.

Depois de 11/10 de manhã não há foto nova dessas câmeras: os avisos delas estão desligados no
painel (e nas outras nunca foram ligados), então **hoje a produção não manda aviso nenhum de
pessoa ou veículo**. O que já existe contra esses falsos, conferido nas gravações:

- telhas: as três caixas de `ZELO_IGNORAR_4` (de 11/10) cobrem a detecção típica (sobreposição
  de 78%); na gravação da tarde de 11/10 o 26s vê a telha 21 vezes e o resultado final é 0
  eventos de pessoa. A pessoa pequena no fundo do corredor continua detectada;
- banco do carro: é falso do modelo leve (26n); o 26s, que o Automático usa quando há memória,
  não o vê (gravação de 11/10, 5h55: 26n 1 evento de pessoa, 26s nenhum);
- parado que pisca: desde 11/10 avisa no máximo uma vez a cada 30 min.

Gravações novas de hoje (5 min de dia e 5 min de noite, câmeras 1 a 4), 26s × 26n, por eventos
e com as amostras conferidas a olho: de noite o 26n inventa uma pessoa numa rua vazia e perde
uma moto e um motociclista que o 26s vê; de dia empatam (12–13 eventos de pessoa por câmera).
Câmeras 3 e 4 sem ninguém: 0 eventos nos dois. Câmera da chácara vazia: 0 eventos, dia e noite.
É pouca amostra (10 min por câmera); serve para dizer que o 26s segue sendo a escolha certa,
não para medir taxa de acerto.

**Nenhuma regra de detecção mudou nesta rodada**: não achei falso positivo que o estado atual
(26s + caixas ignoradas + regra do parado) ainda deixe passar. Para avançar daqui é preciso
aviso ligado na produção por um ou dois dias e olhar as fotos novas.

## 7. Pesquisa

- A Apple pede `Urgency: high` para entrega imediata de web push e descarta o que não consegue
  entregar ([documentação](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)); a RFC 8030 define o padrão como "normal"
  ([RFC 8030](https://datatracker.ietf.org/doc/html/rfc8030)). O Zelo já manda `high`.
- Baixar quadros por segundo quando a CPU ou a rede apertam, com histerese para não ficar
  indo e voltando, é o que o WebRTC faz ("degradation preference")
  ([testes de CPU do libwebrtc](https://webrtc.googlesource.com/src/+/main/video/cpu_scaling_tests.cc),
  [discussão no W3C](https://lists.w3.org/Archives/Public/public-webrtc-logs/2025Sep/0003.html)).

## 8. Testes

Detector 88 testes (4 novos do teto automático), gateway 33, painel 10; tipos conferidos nos
três pacotes. Painel: JavaScript inicial 91,5 KB (brotli), dentro do teto de 100 KB.

## 9. O que não foi feito

- Reduzir a latência da inferência: nada novo testado nesta rodada (ela está em 10–20 ms no
  26n e 14–28 ms no 26s com 4 câmeras).
- Tempo de abertura a frio do ao vivo: continua sem medida limpa.
- Acerto de detecção na câmera da chácara: sem gravação com gente ou carro.
- Apagões do Tailscale e câmera da chácara lenta por minutos: como no relatório anterior.

## 10. Segunda parte (12/10, 22h–23h): escada automática, resolução, classes novas e o que foi rejeitado

### 10.1 Vídeo normal: a escada do automático

O regulador (`detector/fps.py`) virou uma escada. O que estiver em "automático" desce um degrau
a cada 10 s de aperto e sobe um a cada 10 s de folga: **resolução menor → 13 quadros/s → 12
quadros/s → JPEG mais comprimido** (qualidade 55). Dois seletores em Ajustes: quadros por
segundo (Automático · 11 a 15) e resolução (Automática · Inteira · Menor). "Menor" = 352 px de
largura; só muda câmera com imagem maior (hoje, a da chácara: 640×360 → 352×198). O que é
escolhido à mão não entra na escada.

Resolução, 5 câmeras, 2 rodadas de cada (quadros em automático nas três):

| Rede (vídeo normal) | Inteira | Menor | Automática |
|---|---|---|---|
| Cabo: banda | 16,5–16,9 Mbps | 11,7–11,8 Mbps | 16,7 Mbps (fica na inteira) |
| Cabo: quadros/s, pior segundo | 15,6–15,9 / 15 | 15,5–15,6 / 14 | 15,7–15,9 / 14–15 |
| 5G: banda, atraso mediano | 16,4 Mbps, 29 ms | 11,8 Mbps, 28 ms | 16,4 Mbps, 28 ms |
| 4G bom: quadros/s (câmera da chácara) | 6,9–7,1 (4,7–4,9) | 8,9–9,0 (8,2–8,7) | 9,0 (9,1–9,2) |
| 4G bom: atraso mediano / p95 | 301–331 / 499–571 ms | 304–326 / 502–533 ms | 372–412 / 601–709 ms |
| Econômico no cabo (não muda) | 15,7–15,9 quadros/s | 15,7 | 15,6 |

Em rede boa a automática usa a imagem inteira; em 4G desce a escada e entrega os mesmos 9
quadros/s da "menor" (a inteira fica em 7). O atraso das três no 4G gira em torno dos 300 ms
que o controle de atraso do gateway persegue; a diferença entre "menor" e "automática" (as
duas terminam no mesmo estado) é variação entre rodadas.

Escada inteira contra o teto fixo em 15 (resolução menor nas duas), em regime, 2 rodadas:

| Vídeo normal | Teto fixo 15 | Automático |
|---|---|---|
| 4G bom: quadros/s | 7,0 e 7,0 | 8,9 e 9,1 |
| 4G bom: atraso mediano / p95 | 561/1.824 e 367/711 ms | 437/821 e 401/690 ms |
| 4G médio: quadros/s | 2,5 e 2,6 | 3,1 e 3,1 |
| 4G médio: buracos de mais de 1 s | 47 e 46 | 21 e 24 |

### 10.2 "Não é veículo" / "Não é pessoa" no cartão do aviso

Caso real (câmera 3, 21h59): uma pilha de mercadoria estourada de branco no infravermelho
virou "CARRO 35%" e avisou duas vezes, com caixas de 13×25% e de 24×63% do quadro. A caixa
ignorada antiga (sobreposição de 50%, qualquer classe) cobria só uma das duas.

- Botão no cartão do aviso aberto pela notificação: **Não é veículo** / **Não é pessoa**. O
  gateway guarda a caixa de cada aviso (`.zelo-eventos/caixas.json`, 300 últimos) e passa a
  ignorá-la **só para aquele tipo** — a pessoa que passar ali continua detectada — com regra
  mais tolerante ao tamanho (`camera._no_lugar`: sobreposição de 30%, ou o centro dentro da
  caixa com uma cobrindo metade da outra). Teste com as duas caixas reais: qualquer uma
  marcada pega as duas.
- O botão da câmera passou a se chamar "não é pessoa/veículo" (já valia para os dois).
- A pilha de mercadoria da câmera 3 ficou marcada como "não é veículo" (desfaz-se no painel).

### 10.3 Classes novas

- **Caminhão e carreta são rótulo, não classe nova por dentro.** O "truck" do modelo continua
  sendo CARRO para rastreio, histerese e avisos (o mesmo veículo que o modelo chama de "car"
  num quadro e de "truck" no outro não vira dois); a caixa leva `sub` e a tela e o texto do
  aviso mostram CAMINHÃO ("1 caminhão"). Nas gravações: o baú do canal 1 sai CAMINHÃO em
  1.253 quadros de dia (confiança mediana 0,96) e 988 à noite (0,74).
- **Carreta** não existe no modelo: é o caminhão muito comprido que toma mais da metade do
  quadro (largura ≥ 3,2× a altura). Com a primeira regra (2,4× e 40%) o baú virava "carreta"
  em 9 de 988 quadros à noite; com a atual, nenhum. **Não há carreta nas gravações para
  conferir se ela acerta**: fica sem validação.
- **Limite conhecido:** caminhonete com carroceria às vezes sai CAMINHÃO (o "truck" do COCO
  inclui picape).
- **Cachorro:** grupo novo ("animais"), desligado por padrão e disponível só nas câmeras fora
  do DVR (`ZELO_CACHORRO` muda isso). Ligado na da chácara. Sem cachorro nas gravações: 0
  falsos com a cena vazia (dia e noite), acerto não medido. Não gera aviso no celular ainda.

### 10.4 Rejeitado, com medida

Decodificar o vídeo principal do DVR sem o filtro de suavização (6 gravações, dia e noite,
1.896 caixas do 26s como referência):

| Opção do decodificador | Tempo por quadro | Caixas perdidas | Caixas novas |
|---|---|---|---|
| Normal | 3,25 ms (9,7% de um núcleo por câmera a 30 quadros/s) | — | — |
| Sem filtro nos quadros não-referência | 3,03 ms (−6,6%) | 43 | 24 |
| Sem filtro fora dos quadros-chave | 2,75 ms (−15,5%) | 126 (25% numa gravação noturna) | 34 |
| Sem filtro em tudo | 2,84 ms (−12,6%) | 204 | 25 |

Ganha no máximo 1,5 ponto de um núcleo por câmera e perde detecção, principalmente à noite.
Não entra.

Qualidade do JPEG (quadros reais): de 70 para 60 são 15% menos bytes por 1,2 dB; para 50,
25% por 2,1 dB. A qualidade normal continua 70; a 55 só entra no último degrau da escada.

### 10.5 Quedas de conexão: o que as medidas dizem

- 21h35–22h09: 11 apagões em 34 min. 22h40–23h02: 5 em 22 min; de 22h53 em diante, nenhum.
- Todo apagão é o caminho **direto** do Tailscale até o escritório morrendo e o relay
  assumindo 5–8 s depois (anotado a cada 20 s: direto → relay nos mesmos segundos dos
  erros). Minutos depois ele volta ao direto e o ciclo se repete.
- O caminho até a TV box da chácara, que é direto por **IPv6**, ficou de pé em 217 de 220
  medidas. A diferença entre os dois é essa: o escritório só oferece IPv4 atrás do NAT do
  provedor.

Saídas que não são o relay, todas fora do Zelo (decisão do usuário):

1. **Ligar o IPv6 no roteador do escritório** (o mesmo provedor entrega IPv6 na chácara). Com
   IPv6 nas duas pontas o Tailscale não depende de furar NAT. É a aposta mais barata.
2. Pedir IP público ao provedor do escritório e abrir a porta UDP 41641 para o PC de lá.
3. Rodar a detecção no PC que fica ao lado do DVR (o vídeo deixa de atravessar a internet;
   só avisos e painel atravessam). Muda a arquitetura e precisa de uma máquina à altura.

Dentro do Zelo não há mais o que tirar: os streams já religam em ~2,5 s depois que o caminho
volta.

### 10.6 Moto à noite ao lado do caminhão (canal 1)

Não resolvido. A heurística do farol (`ZELO_FAROL`) **já estava ligada** na produção. Nas
gravações noturnas ela acrescenta veículos reais que aparecem só como clarão (6 visitas a
mais numa gravação do canal 1, todas conferidas a olho, nenhuma falsa em quatro gravações),
mas o caso do print — moto com farol colada num caminhão grande — passou sem caixa mesmo
com ela e com o 26s.

### 10.7 Produção no fim da rodada (5 câmeras ao vivo)

| | Antes desta rodada | Agora |
|---|---|---|
| Normal: quadros/s por câmera | 14,9 a 15,0 | 15,0 |
| Normal: pior segundo / abaixo de 11 | 13 / 0 de 295 | 13 / 0 de 225 |
| Normal: banda | 8,8 Mbps (chácara em 352×198) | 12,1 Mbps (chácara em 640×360, automático) |
| Econômico: quadros/s / pior segundo | 15,0 / 14 | 15,0 / 14 |

Testes: detector 91, gateway 33, painel 10. Painel: 91,9 KB (brotli).
