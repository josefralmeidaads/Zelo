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
