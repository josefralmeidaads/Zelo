# Relatório — 12/10/2026 (manhã): alerta de zona no toque, foto de perto, 8 câmeras e o detector que parava

Branch `feat/ultra-8-cameras`, criada sobre `feat/rede-4g-2` (a versão aprovada no celular, guardada
nas tags `aprovado/2026-10-12-4g-no-celular` e `backup/2026-10-12-antes-ultra`). Nada foi para a `main`.

Pedido: mais desempenho no PC e no celular (4G/5G), push de pessoa imediato com foto nítida de
perto, alerta de zona só quando a pessoa toca a área e com menos atraso, repetir a bateria de
testes com 8 câmeras (4 com tudo, 4 só ao vivo), mostrar no painel se o vídeo está em econômico
ou normal, e ver o que mais dá para fazer pelas quedas de rede. Portas: última pendência.

## 1. Resumo: como estava × como ficou

| | como estava (`feat/rede-4g-2`) | como ficou |
|---|---|---|
| **Alerta de zona** (invasão/campainha) | 2 inferências seguidas com os pés dentro (a 2ª em 66 ms) | **1ª inferência com os pés dentro** para quem veio andando; rente à borda ou quem aparece já dentro: 2ª em 66 ms. Nas gravações: nenhum alerta perdido, **44 → 49** alertas, os mesmos **67–285 ms antes** em média |
| Quem cruza a zona depressa | podia passar sem alerta (só 1 inferência dentro) | alerta (os 5 a mais são motociclistas e uma pessoa no portão, conferidos a olho) |
| Quem está colado na câmera (pés cortados pela borda da imagem) | alertava ou não conforme o arredondamento da caixa | conta sempre como dentro; zona desenhada "até embaixo" vai até a borda |
| **Foto do aviso de pessoa** | a do 1º instante (às vezes longe); a melhor só chegava quando a pessoa saía | trocada **enquanto a pessoa se aproxima** (até 3 por visita), sem notificação a mais; ao tocar no aviso abre a de perto |
| Avisos comuns de pessoa e veículo | — | iguais: **140 e 255** dos dois lados nas gravações |
| Inferências (custo) | — | **+0,3% a +2,6%** conforme o desenho da zona; zero sem ninguém junto de zona |
| **Detector parado na partida / troca de modelo** | travava em **4 de 25** partidas no modo 26s (Python inteiro congelado; em 11/10 a produção ficou 16 min sem detectar) | causa achada e corrigida: **0 em 80** partidas e 120 trocas de modelo |
| Ao vivo, 8 câmeras, celular (H.264) | 15,7 q/s e 0 ms sem limite; 14,8 q/s e 384 ms em 3 Mbps | 15,5 q/s e 0 ms; 15,7 q/s e 367 ms — igual |
| Ao vivo, 8 câmeras, PC (JPEG) | 12,6 q/s e 1 ms sem limite | 12,4 q/s e 1 ms — igual (ver 3.3) |
| Sirene/campainha no painel aberto | 21–52 ms sem limite; 0,07–0,65 s em 4G bom/médio | 18–35 ms; 0,07–0,69 s — igual |
| Painel | o modo do vídeo só aparecia em Ajustes | **"Econômico" ou "Normal"** ao lado do ao vivo (o toque leva aos Ajustes) |
| Produção, detector (26s) | 00h30: 3,2% parado · 3,3% com 4 ao vivo · 333 MB | 11h40: 2,7% · 3,8% · 279–289 MB (horários diferentes: faixa, não A/B) |
| Peso do painel (JS, brotli) | — | 90,1 KB (limite 100) |

## 2. O que mudou

1. **Alerta de zona no toque** (`avisos.py`, `camera.py`; chave `ZELO_ZONA_CEDO`, padrão ligado).
   - Quem **já vinha sendo seguido** fora da zona alerta na 1ª inferência com os pés dentro. A
     2ª inferência só protegia da caixa que nasce do nada dentro da zona; para quem veio andando
     era só espera.
   - **Rente à borda** (pés a menos de 1,5% do quadro da linha — o tremor da caixa de quem está
     parado é ~1%) e **quem aparece já dentro** continuam precisando de 2 inferências, e a 2ª
     vem em 66 ms. Quem só passa junto da linha não dispara.
   - **Ritmo rápido junto da borda**: com alguém ainda não alertado a menos de 6% do quadro de
     uma zona que pode alertar, a inferência seguinte vem em 2 quadros (66 ms) em vez de 200 ms,
     até 8 seguidas. É inferência **a mais e sem rastro**: a vez regular não sai do lugar, o
     aviso comum e a histerese não a contam, e o zoom segue a regra de sempre. Zona descansando
     (acabou de alertar) não acelera.
   - A confirmação de 66 ms depois da 1ª vista dentro da zona ficou exatamente como era.
2. **Zona até a borda da imagem** (`avisos._encosta`, `_pes`): vértice a menos de 2,5% da borda
   vai para a borda, e os pés cortados pela borda de baixo contam como dentro. O teste de ponto
   em polígono não conta a própria aresta: a pessoa mais perto da câmera (caixa cortada
   embaixo, pés em y = 1,0) ficava de fora. O lado da zona que é a borda da imagem não conta
   como "borda" para acelerar.
3. **Foto de perto** (`ZELO_FOTO_PERTO`, padrão 3): quando a pessoa ocupa 1,6× mais área que na
   última foto, o detector manda outra (`fase: "perto"`); o gateway só troca o arquivo em
   `/eventos/<id>.jpg`. Nenhum push a mais. 2–4 ms por foto.
4. **Detector que parava** (`model._Passagem`): ver seção 4.
5. **Painel**: indicador "● Econômico" / "● Normal" ao lado do ao vivo (todas as câmeras e uma
   câmera); em telas estreitas o contador vira "det. 4/4".
6. Testes novos: 9 em `test_avisos.py`, `tests/test_rapido.py` (4, ritmo da detecção com relógio
   e quadros de mentira), 1 no gateway (foto de perto). Detector: todos passam; gateway: 33 de 33.

## 3. Medidas

### 3.1 Regras de alerta: código do commit anterior × código novo, nas mesmas gravações
O `Canal` do runtime sobre gravações do DVR (dia, noite em IR, loja, canais 1 a 4), com o relógio
do vídeo; os dois códigos em processos paralelos. Três desenhos de zona:

| desenho da zona de teste | gravações | alertas de zona | os mesmos alertas | aviso de pessoa | aviso de veículo | inferências |
|---|---|---|---|---|---|---|
| A: metade de baixo do quadro, descanso de 60 s | 8 (53 min) | 17 → 17 | 5 mais cedo, 1 mais tarde (média −73 ms); outros 2 saíram 1,7 s e 19 s antes | 41 → 41 | 98 → 100 | +0,3% |
| B: terço do meio, descanso de 10 s | 6 (45 min) | 14 → 19 | 8 mais cedo, nenhum mais tarde (média −285 ms) | 47 → 46 | 79 → 79 | +1,1% |
| C: duas zonas lado a lado (a da pilha de 8 câmeras) | 4 de rua (30 min) | 13 → 13 | 3 mais cedo, nenhum mais tarde; outros 6 saíram 1,8–19 s antes | 52 → 53 | 78 → 76 | +2,6% |
| **soma** | | **44 → 49** | | **140 → 140** | **255 → 255** | |

- **Nenhum alerta de zona perdido.** O único que só o código antigo deu (desenho B, canal 1,
  327,8 s) era uma segunda caixa piscando sobre um motociclista que já estava dentro da zona e
  já tinha alertado; conferido no registro das inferências.
- **Os alertas a mais e os adiantados, vistos a olho** (folhas de fotos): todos são gente de
  verdade com os pés na zona — motociclistas que cruzam depressa, uma pessoa no portão do canal
  4 e quatro pessoas coladas na câmera (cortadas pela borda de baixo).
- Avisos comuns: as diferenças de ±1–2 por gravação são o mesmo objeto reagrupado (dois carros
  em 5 s viram um aviso) ou trocado de grupo (motociclista como pessoa ou como moto); a soma é
  igual.
- Fotos de perto: 0 a 22 por gravação (rua movimentada do canal 1: ~20 em 8 min).

O caminho até aqui teve várias versões. O que cada uma ensinou está em "Testado e não ficou".

### 3.2 Custo no detector
- Inferências: tabela acima. O pior caso (+2,6%) é zona cobrindo a rua inteira em rua
  movimentada; com a cena sem ninguém perto de zona, zero.
- A/B intercalado na pilha de teste (8 câmeras ao vivo, 4 detectando com avisos e 8 zonas; 3
  rodadas, 40 s cada, regras novas desligadas × ligadas): detector **45,3% × 46,4%** de um
  núcleo (cada medida varia de 35 a 57: está dentro do ruído); quadros por segundo iguais
  (12,2–12,3 em JPEG, 15,2–15,3 em H.264).
- Trava da criação de InferRequest: 1,2 µs por inferência.

### 3.3 Bateria de 8 câmeras (4 com detecção, avisos e zonas + 4 só ao vivo)
Pilha de teste isolada (porta 4801, gravações em laço, push e central de mentira), rede simulada
por `scripts/rede4g.mjs`. Quadros por segundo por câmera · atraso mediano de cada quadro.

| rede | câmeras | celular (H.264): rodada 2 → agora | PC (JPEG): rodada 2 → agora |
|---|---|---|---|
| sem limite | 4 | 15,8 · 0 ms → 15,4 · 0 ms | 12,6 · 1 ms → 12,4 · 1 ms |
| sem limite | 8 | 15,7 · 0 ms → 15,5 · 0 ms | 12,6 · 1 ms → 12,4 · 1 ms |
| 4G 8 Mbps | 2 | 15,8 · 49 ms → 15,5 · 48 ms | 12,7 · 49 ms → 12,4 · 49 ms |
| 4G 8 Mbps | 4 | 15,7 · 49 ms → 15,4 · 50 ms | 9,7 · 254 ms → 9,7 · 364 ms |
| 4G 8 Mbps | 8 | 15,6 · 50 ms → 15,5 · 50 ms | 5,2 · 316 ms → 5,0 · 321 ms |
| 4G 3 Mbps | 2 | 15,7 · 81 ms → 15,4 · 81 ms | 8,2 · 267 ms → 8,2 · 419 ms |
| 4G 3 Mbps | 4 | 15,9 · 82 ms → 15,6 · 83 ms | 3,6 · 254 ms → 3,6 · 316 ms |
| 4G 3 Mbps | 8 | 14,8 · 384 ms → 15,7 · 367 ms | 1,9 · 318 ms → 1,9 · 332 ms |
| 4G 1 Mbps | 2 | 10,6 · 304 ms → 12,3 · 134 ms | 2,2 · 439 ms → 2,3 · 547 ms |
| 4G 1 Mbps | 4 | 6,3 · 1,2 s → 6,4 · 0,84 s | 1,0 · 384 ms → 1,0 · 425 ms |
| 4G 1 Mbps | 8 | 2,9 · 1,6 s → 3,4 · 1,2 s | 0,6 · 409 ms → 0,6 · 445 ms |

- Igual à rodada 2. Os quadros por segundo desta manhã saíram ~2% abaixo dos da madrugada
  (12,4 × 12,6; 15,5 × 15,7) **também com as regras novas desligadas** (A/B da seção 3.2): é a
  medição de hoje, não a mudança — o caminho do vídeo não foi tocado nesta rodada. O atraso do
  JPEG em rede limitada oscila entre 250 e 550 ms de uma medida para outra (é a faixa em que o
  controle de atraso o segura).
- **Sirene/campainha no painel aberto**, do evento à chegada, com o vídeo correndo: sem limite
  18–35 ms; 4G 8 Mbps 72–88 ms (H.264) e 83–395 ms (JPEG); 3 Mbps 0,10–0,69 s; 1 Mbps
  0,14–1,5 s. Igual à rodada 2. O push sai do gateway direto para a Apple/Google e não depende
  da rede do painel (26 ms do evento ao serviço de push, medido na rodada 2; `push.ts` não foi
  tocado).
- Conferido no navegador (tamanho de celular): 8 câmeras ao vivo em econômico, ~15 fps em cada
  uma, indicador "Econômico"; em normal, "Normal".

### 3.4 Produção depois de reiniciar com a versão nova (11h40, dia, Auto → 26s)
Detector 2,7% de CPU parado e 3,8% com 4 ao vivo; 279–289 MB; gateway 0,0–0,2%, 55–57 MB; GPU 0
→ 10%. Ao vivo: 11,8 q/s nas câmeras 1 a 3 e 10,8 na 4 (43 s, nenhum intervalo acima de 0,4 s);
stream abre em 0,8 s, 1ª imagem em 2,3 s. O Auto subiu do 26n para o 26s com as 4 câmeras
rodando — a troca que travava — sem parar. Madrugada (00h30): 3,2% e 3,3%, 333 MB. Horários
diferentes: é a faixa do dia, não comparação.

### 3.5 Onde está a CPU do detector (por câmera, % de um núcleo)
Decodificar o stream principal (H.265, 30 quadros/s): **5,7–6,2%** — é o grosso. Converter para
BGR os 5 quadros/s da detecção: 0,9%. Ao vivo em JPEG: 1,3%. Ao vivo em H.264: 0,65% (é só a
decodificação que serve à foto de fechar). Inferência: na GPU. O que reduziria a decodificação
já foi medido e rejeitado (decode na GPU, pular filtro, DVR a 15 quadros/s).

## 4. O detector que parava na partida

- **Sintoma:** em 11/10 a produção ficou 16 min sem detectar depois de um reinício; desde então
  havia dois cães de guarda, mas a causa não tinha sido achada (2 vezes em ~35 partidas).
- **Como apareceu:** na bateria desta manhã a pilha de teste subiu 3 vezes seguidas com o
  detector parado. O cão de guarda despejou as pilhas das threads: uma em
  `create_infer_request()`, as outras copiando o quadro para o tensor de entrada, a principal
  congelada.
- **Causa:** `create_infer_request()` do OpenVINO (2026.4.1, GPU) não solta a trava do
  interpretador Python e, lá dentro, espera a memória da GPU; outra thread, com a memória da
  GPU mapeada no meio de `tensor.data[:] = quadro`, espera a trava do interpretador. Um espera o
  outro para sempre. Acontece quando várias câmeras fazem a 1ª inferência num modelo
  recém-carregado: partida no modo 26s, subida do Auto para o 26s, 1ª câmera em infravermelho.
- **Reproduzido** fora do Zelo em ~4 s por tentativa: **4 travadas em 25 partidas** com o código
  anterior.
- **Correção:** criar ou soltar um InferRequest/modelo só acontece sem ninguém inferindo
  (`model._Passagem`; as inferências continuam simultâneas entre si). **0 travadas em 60
  partidas com 4 threads, 20 com 8 threads e 120 trocas de modelo**; nas 7 partidas seguintes da
  pilha de teste, nenhuma. Os dois cães de guarda continuam.

## 5. Testado e não ficou (medido)

- **Contar as inferências adiantadas no aviso comum:** duas vistas a 66 ms confirmam o que
  pisca — +2 avisos de "pessoa" em 8 min no canal 1, os dois de motorista dentro de carro.
- **Deixá-las mexer na memória da histerese:** objeto fraco só fica na tela se aparecer em toda
  inferência seguida; cada inferência a mais era uma chance de falhar — −3 avisos de veículo
  em 78.
- **Um orçamento só para borda e confirmação:** quem esperava junto da linha gastava as 8
  inferências e, ao entrar, ficava sem a de confirmação — um alerta perdido e dois 133 ms mais
  tarde.
- **Acelerar também com a zona descansando:** +6,5% de inferências em vez de +2,7%, sem alerta
  nenhum a ganhar.
- **Confirmar em 66 ms a pessoa nova de confiança alta** (aviso comum mais cedo): é o primeiro
  item desta lista com outro nome; saiu.
- **Carregar só o 26s quando o modo já começa nele:** carregar os dois e liberar o 26n deixa
  229–230 MB; só o 26s, 223–225 MB. 5–6 MB não pagam o risco de a 1ª inferência esperar a carga.
- **Não decodificar o substream de quem só assiste em H.264:** 0,65% de um núcleo por câmera
  (~5% com 8 no celular). Mexe na foto de fechar o ao vivo e na entrada de um painel em JPEG no
  meio do grupo de quadros; fica para quando houver mais de 8 câmeras.
- **Portão pelo tamanho do pacote** (pular a decodificação quando o pacote é pequeno): perde
  movimento de verdade.
- **26s em FP32** no lugar do INT8: no formato quadrado ele viu +2 a +4 pessoas pequenas e
  distantes por gravação (duas à noite, uma de dia no canal 4), com o dobro do tempo de
  inferência (32–61 ms contra 16–29). Em 640×384 pode valer, mas o modelo não se remodela (as
  âncoras são fixas no export) e exportar precisa do PyTorch, que o Smart App Control bloqueia
  nesta máquina (`torch_python.dll`). Fica para exportar em outra máquina e medir.

Um engano meu no caminho: a primeira comparação mostrava os avisos de veículo 170 ms mais tarde
no canal 2. Era erro do simulador (o canal da 2ª rodada nascia com o relógio da 1ª e tratava
todo veículo como "aquecendo"), não do código; duas correções feitas por causa dele foram
desfeitas depois. A comparação que vale é a da seção 3.1 (commit anterior × código novo).

## 6. Quedas de rede

- Nada mudou no código de reconexão nesta rodada (cada troca de caminho do Tailscale custa ~9 s
  de vídeo, medido na rodada 2). Esta manhã o site está chegando por **relay** ("sao", 21–31 ms):
  `tailscale ping` não fecha conexão direta. Este PC está bem (UDP ok, IPv4 e IPv6, NAT que não
  varia por destino); o que impede o caminho direto é a rede do site.
- A produção passou a madrugada inteira sem queda do detector nem ação dos cães de guarda.
- **O que resolve é configuração de rede (fica com você, é a última pendência):** em ordem de
  simplicidade — (1) abrir a UDP 41641 no roteador do site ou deste PC; (2) ligar UPnP/NAT-PMP
  no roteador do site (o Tailscale usa sozinho quando existe); (3) **Tailscale Peer Relay**
  (recurso novo: uma máquina da tailnet com uma porta UDP aberta vira o relay no lugar do
  DERP, com desempenho melhor; precisa de administrador da tailnet e da versão 1.86 ou mais
  nova). `randomizeClientPort` sozinho não resolve NAT difícil dos dois lados.
- Fontes: [Tailscale: conectividade entre aparelhos](https://tailscale.com/kb/1411/device-connectivity),
  [Tailscale Peer Relays](https://tailscale.com/kb/1591/peer-relays),
  [anúncio do Peer Relay](https://tailscale.com/blog/peer-relays-beta),
  [Tailscale com firewall](https://tailscale.com/kb/1181/firewalls),
  [melhorias de travessia de NAT](https://tailscale.com/blog/nat-traversal-improvements-pt-1).

## 7. O que não foi testado e depende de você

- **Alerta de zona de verdade no local.** As suas zonas (câmera 3: invasão e campainha; câmera
  4: invasão) estão **desligadas**; tudo acima foi medido com zonas de teste sobre gravações.
  Vale ligar uma e passar por ela.
- **Foto de perto no iPhone**: tocar num aviso de pessoa alguns segundos depois de recebê-lo e
  ver se abre a foto mais próxima. No Android a imagem que aparece na própria notificação
  continua sendo a primeira (trocar a notificação em silêncio custaria até 3 pushes a mais por
  visita; não fiz).
- **Indicador Econômico/Normal** e 8 câmeras no celular de verdade: conferido só no navegador
  em tamanho de celular.
- O `ruff` (lint do Python) não rodou: não está instalado na `.venv` do detector.

## 8. Como desfazer

- Só as regras novas, sem mexer em código: `ZELO_ZONA_CEDO=0` e/ou `ZELO_FOTO_PERTO=0` no `.env`
  e reiniciar.
- Voltar à versão aprovada no celular: `git checkout aprovado/2026-10-12-4g-no-celular` (ou
  `backup/2026-10-12-antes-ultra`), `node scripts/build-se-mudou.mjs`, reiniciar pelo atalho.
- Esta rodada: tag `backup/2026-10-12-ultra`.
