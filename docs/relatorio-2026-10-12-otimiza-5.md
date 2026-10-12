# Relatório — 5 câmeras: quedas das Intelbras e a câmera da chácara (12/10/2026, fim da tarde)

Branch `feat/otimiza-5-cameras`. Rollback: tag `backup/2026-10-12-antes-otimiza-5`.
Tudo medido na produção, com o notebook fora da chácara (cabo, rede 192.168.2.x), as 4
Intelbras pelo PC do escritório e a câmera da chácara pela TV box.

## Resumo

| O que | Como estava | Como ficou |
|---|---|---|
| Aberturas de stream de vídeo por minuto (com a aba que piscava) | ~145 | 0 no teste que reproduz a piscada |
| Erros "5XX Server Error" do DVR por minuto | ~17 | 0 |
| Quedas da detecção em 12 min (câmeras 1, 2 e 3) | 5, 2 e 5 (11–12 s fora cada) | 1, 1 e 2 (2,4–5 s fora cada) |
| Quedas do ao vivo em 12 min (Intelbras) | 79 a 91 por câmera | 0 a 1 por câmera |
| Câmera da chácara, tempo fora em 12 min | 75 s (5 quedas) | ~2 s (1 queda) |
| Câmera da chácara de fora, nos períodos bons | — | 11,2 quadros/s, abre em 0,9 s |
| Câmera da chácara de fora, nos períodos ruins | 0,2–1,9 quadros/s, abre em 11–12 s | **igual: 0,1–0,3 quadros/s, abre em 15 s (não resolvido, ver item 2)** |
| Conexões com a câmera da chácara | 2 (detecção 2304×1296 + ao vivo 640×360) | 1 (640×360 para os dois) |
| Banda pedida à ponte da chácara | ~1.350 kbps | ~185 kbps |
| Decodificar a câmera da chácara | 5,9% de um núcleo | 0,7% |
| Quadro do ao vivo normal (JPEG) dela | 640×360, 50 KB, 0,90 ms | 352×198, 16 KB, 0,57 ms |
| Abrir o ao vivo dela quando já detecta | abre outra conexão | usa o stream já aberto (não medido a frio) |
| Voltar a uma câmera em até 8 s | reabre a conexão | o stream ainda está aberto (não medido a frio) |

Parte da queda no número de quedas da detecção é sorte da rede: na janela do "depois" o
caminho até o escritório falhou em 1,8% das medidas, contra 5,1% na do "antes". O que é
causa e efeito comprovado é o fim das aberturas em rajada e dos erros 5XX.

## 1. Por que as Intelbras estavam caindo

**Causa principal: um painel do Zelo aberto numa aba oculta piscava "visível".** A aba estava
no navegador embutido do app do Claude neste notebook. Medido dentro dela: `oculta`, e a cada
2,0 s `visível` por 22–40 ms. O painel faz o certo com janela oculta (não pede vídeo), mas a
cada piscada pedia o ao vivo das 5 câmeras e cancelava em seguida. O detector abria e fechava
as conexões de vídeo a cada 2 s — ~145 aberturas por minuto — e o DVR passou a responder
`5XX Server Error` (~17 por minuto). Isso derrubava o ao vivo de qualquer painel, inclusive o
do celular.

Correções:

- **O stream do ao vivo espera 8 s para fechar** depois que o último painel sai
  (`ZELO_VIVO_ESPERA_S`, `camera.Canal.aplicar`). Pedir e cancelar sem parar não abre nem
  fecha nada; voltar à câmera dentro do prazo é instantâneo. Sem painel o stream que espera
  não converte cor nem gera JPEG: só lê pacotes (~0,5 ms por quadro). A foto de quando
  fecham o ao vivo continua saindo na hora. `0` = fecha na hora, como antes.
- **O painel só volta a pedir vídeo depois de 250 ms visível** (`App.tsx`, `VISIVEL_MS`).
  Piscada de 40 ms não pede nada. Abrir o painel não ficou mais lento: a espera só existe
  ao voltar de oculto.
- A aba foi fechada.

Teste que reproduz a piscada (pede e cancela a cada 2 s, 40 s, 19 ciclos) contra a produção
corrigida: 0 aberturas de stream, 0 erros. Havia um painel aberto na hora, então as câmeras
já estavam abertas; o caso "a partir de fechado" está no teste automático
(`tests/test_vivo.py`: 10 pedidos e cancelamentos = 1 abertura, 0 quedas).

**Causa que continua: o caminho do Tailscale até o escritório cai por 5–8 s de vez em
quando.** Ele alterna entre direto e relay; quando o direto morre, fica mudo até o relay
assumir. Em 12 min: 17h31m24s (os dois lados ao mesmo tempo, 8 s) e 17h32m00s (6 s). Os
streams estouram o prazo de leitura (3–4 s) e religam sozinhos; fora do ar 2,4–2,5 s por
queda. A rede deste local é boa (NAT simples, IPv4 e IPv6, 0 perda em 220 pings); a do
escritório é a que não sustenta o caminho direto. Não há o que o Zelo faça além de religar
rápido, que já faz. Saída de rede, decisão do usuário: manter o Tailscale deste notebook só
pelo relay (36 ms contra 20 ms, mas estável) — não testado.

Também medido: sem perda de pacotes até a TV box nem até o PC do escritório em nenhum
tamanho (200 a 1.252 bytes, 30 pings cada), 23–31 ms.

## 2. Câmera da chácara: lenta de fora, e o que mudou

**Não resolvido: de fora da chácara ela alterna minutos bons e minutos muito ruins.**
Bons (17h31–17h39): 15 pacotes por segundo sem buraco, abre em 0,9 s, 11,2 quadros/s no
Zelo. Ruins (antes das 17h30 e de 17h40 em diante): 0,1–1,9 quadros/s, cerca de 1 pacote por
segundo, 15 s para abrir. Acontece com o stream grande e também só com o pequeno, então a
troca para 640×360 não é a cura (alivia a ponte, mas o problema volta).

O que foi descartado com medida, durante um período ruim:

- **o túnel até a TV box:** 0 perda em pings de 200 a 1.252 bytes, 23–46 ms, pelo caminho
  IPv4 e pelo IPv6; rajadas de 40 pacotes grandes de uma vez voltam inteiras (40 de 40);
- **a ligação TV box → câmera para pacotes pequenos:** abrir conexão com a câmera pela ponte
  leva 48–74 ms, 25 de 25 vezes.

O que sobra: no período ruim a própria câmera demora para responder (a pergunta `DESCRIBE`
do RTSP leva 1,9 s; no período bom, 0,19 s) e o vídeo chega com intervalos de 1,0–1,5 s
entre pacotes. Ou a câmera fica ocupada (por exemplo, com alguém assistindo pelo app CareCam
Pro, ou enviando para a nuvem dela), ou o Wi-Fi dela perde os pacotes grandes. Não deu para
separar daqui. Ficou um vigia medindo o tempo de resposta dela a cada 15 s.

- **Detecção e ao vivo no mesmo stream de 640×360** (pedido do usuário). No `.env`, as duas
  URLs da câmera são iguais; `Config.subs` reconhece isso e usa **uma** conexão para os dois
  papéis (antes seriam duas leituras do mesmo vídeo). 640×360 é quase a entrada do modelo
  (640×384): a detecção recebe a imagem praticamente sem redimensionar.
- **Ao vivo normal em 352 px de largura** (`ZELO_VIVO_LARGURA_5=352`): o quadro JPEG sai em
  352×198 (a altura acompanha a proporção; 352×240 achataria a imagem). 16 KB contra 50 KB,
  e mais barato de gerar (0,57 ms contra 0,90 ms). A foto de quando fecham o ao vivo e a
  detecção continuam em 640×360.
- **Ao vivo econômico (celular):** o H.264 de 640×360 é repassado como vem, ~185 kbps — o
  mesmo que o das Intelbras (194 kbps). Reduzir para 352×240 exigiria recodificar o vídeo
  no notebook (mais CPU e mais atraso) sem ganhar banda, então não foi feito.

O que se perde, para ficar claro: as fotos dos avisos dessa câmera passam a sair de um
quadro de 640×360, menos nítidas que as de 2304×1296. Enquanto os períodos ruins não forem
resolvidos, o stream grande não chega de fora de jeito nenhum.

Tempo até o primeiro quadro ao abrir e ao voltar a uma câmera: tentei medir, mas havia um
painel aberto vendo todas as câmeras, então os streams já estavam abertos (3–170 ms) e a
medida não vale como "abertura a frio". Fica para a bateria com a pilha de teste.

## 3. Custo no notebook

| Medida (90 s, produção) | Antes | Depois |
|---|---|---|
| Detector, sem painel | 32,2% de um núcleo | 34,0% |
| Máquina, sem painel | 9,6% | 17,2% |
| 5 câmeras ao vivo (JPEG), Intelbras | 10,4–11,4 quadros/s | 11,2–11,8 |
| 5 câmeras ao vivo (JPEG), chácara | 0,2 quadros/s | 11,2 |
| Banda do ao vivo normal, 5 câmeras | 7,35 Mbps (com a da chácara parada) | 8,3–8,6 Mbps (com ela a 11 quadros/s) |

As duas medidas de CPU não são comparáveis entre si: no "antes" a câmera da chácara quase
não entregava quadro (não havia o que processar) e no "depois" entrega tudo. A máquina
também variou por causa de outros programas. O que dá para afirmar com medida direta é o
custo por quadro (tabela do resumo). **Falta** a bateria controlada com gravações (mesmo
vídeo nos dois lados), inclusive em 4G/5G.

Painel: JavaScript inicial 91 KB (brotli), dentro do teto de 100 KB.

## 4. O que não foi feito nesta rodada

- **Precisão:** nada mudou nas regras de detecção. Não há gravação da câmera da chácara com
  gente ou carro para medir (as tentativas saíram sem ninguém na imagem).
- **Bateria de 5/8 câmeras e rede 4G/5G** com o método de sempre (gravações, A/B
  intercalado): não rodada.
- **Avisos e zonas na câmera da chácara:** valem as mesmas regras das outras (alerta no
  toque, foto de perto); não foram testados com gente de verdade lá.
- **Busca de endereço** (`ZELO_BUSCA_5`): código pronto e testado com câmera de mentira;
  falta a TV box anunciar a rede da chácara por 4via6.
- **TV box:** depois de reiniciada demorou ~6 min para voltar ao Tailscale; não sei se voltou
  sozinha. Falta ligar a "VPN sempre ativa" no Android dela.

## 5. Testes

Detector: 83 testes (4 novos em `test_vivo.py`, 6 em `test_busca.py`). Gateway 33, painel 10.
Tipos do protocolo, gateway e painel conferidos. Vigia de quedas novo: `scripts/quedas.mjs`
(liga-se ao gateway sem pedir vídeo e conta quedas por câmera).

## 6. Segunda parte (12/10, noite): quadros por segundo, bateria completa e o que a rede faz

### 6.1 Mínimo de 11 quadros/s no ao vivo

Pedido do usuário: mínimo 11, máximo 15. A câmera da chácara caía para 9 mesmo com 15,5
quadros chegando por segundo. Causa (medida gravando o instante de chegada de cada quadro,
31 s, e simulando a regra): a cadência do ao vivo descartava o quadro seguinte toda vez que um
chegava um pouco atrasado, e o quadro-chave dela (grande, pelo Wi-Fi e pelo túnel) atrasa até
385 ms a cada 2 s.

| Regra (simulada sobre a chegada real) | Câmera da chácara: média / pior segundo | Intelbras: média / pior segundo |
|---|---|---|
| Como era: teto 12, sem folga | 11,5 / 9 (8 de 31 segundos abaixo de 11) | 12,2 / 11 |
| Teto 12, folga de 2 quadros | 12,0 / 10 | 12,4 / 12 |
| **Teto 15, folga de 2 quadros (em uso)** | **14,7 / 12** | **15,4 / 14** |

Mudança: `camera._Cadencia` ganhou folga (conta do "balde furado": na média nunca passa do
teto; depois de um atraso saem no máximo 2 quadros juntos) e o teto subiu para 15
(`ZELO_DISPLAY_FPS=15`, `ZELO_VIVO_FOLGA=2`; `0` = regra antiga). A detecção não usa folga e
continua exatamente como era (teto de 5 por segundo).

Na produção, 5 câmeras ao vivo, 60 s:

| | Antes (teto 12, sem folga) | Depois (teto 15, folga 2) |
|---|---|---|
| Normal (JPEG), quadros/s por câmera | 11,3 a 11,8 | 14,7 a 15,0 |
| Normal, pior segundo / segundos abaixo de 11 | 8 / 14 de 295 | 10 / 3 de 295 |
| Normal, banda das 5 câmeras | 6,93 Mbps | 9,01 Mbps |
| Econômico (H.264), quadros/s por câmera | 15,0 | 14,9 a 15,0 |
| Econômico, pior segundo | 14 | 12 |

Duas das cinco medidas do "depois" pegaram um apagão do caminho do Tailscale (todas as
câmeras a zero por alguns segundos) e ficaram com 43–45 de 220 segundos abaixo de 11. Não
entram na tabela, mas são o que ainda impede o "mínimo de 11 sempre": ver 6.4.

### 6.2 Bateria controlada: 5 câmeras, dia e noite, 5 redes, dois modos

Pilha de teste isolada (gravações do DVR de dia e de noite em laço; a câmera da chácara servida
por uma câmera RTSP de mentira com a gravação dela; detectam 1, 2, 3 e 5; avisos e zonas
ligados), com a produção rodando ao lado. "Antes" = teto 12 sem folga, fecha o ao vivo na hora,
câmera da chácara em dois streams (2304×1296 + 640×360). "Depois" = teto 15 com folga, espera
8 s, câmera da chácara em um stream de 640×360 e ao vivo normal em 352 px. 30 s por medida,
antes e depois intercalados. Valores: antes → depois.

**Ao vivo normal (JPEG)**

| Rede | Quadros/s (dia) | Pior segundo (dia) | Mbps (dia) | Quadros/s (noite) | Pior segundo (noite) | Mbps (noite) |
|---|---|---|---|---|---|---|
| Cabo/Wi-Fi | 12,5 → 15,6 | 11 → 14 | 13,2 → 11,8 | 12,5 → 15,8 | 11 → 15 | 10,8 → 8,7 |
| 5G (50 Mbps) | 12,4 → 15,5 | 11 → 15 | 13,2 → 11,7 | 12,4 → 15,6 | 12 → 14 | 10,6 → 8,7 |
| 4G bom (8 Mbps) | 5,8 → 7,1 | 2 → 2 | 5,4 → 5,3 | 7,5 → 10,1 | 3 → 7 | 5,4 → 5,6 |
| 4G médio (3 Mbps) | 2,6 → 2,5 | 0 → 0 | 1,9 → 1,9 | 3,6 → 3,7 | 0 → 0 | 1,9 → 1,9 |
| 4G ruim (1 Mbps) | 0,6 → 0,7 | 0 → 0 | 0,5 → 0,5 | 1,1 → 1,2 | 0 → 0 | 0,5 → 0,6 |

O ao vivo normal não cabe em 4G (precisa de 9–12 Mbps): é para cabo, Wi-Fi e 5G. No celular o
padrão é o econômico.

**Ao vivo econômico (H.264)**

| Rede | Quadros/s (dia) | Pior segundo (dia) | Atraso mediano / p95 (dia) | Quadros/s (noite) | Pior segundo (noite) |
|---|---|---|---|---|---|
| Cabo/Wi-Fi | 15,6 → 15,6 | 15 → 15 | 1/2 → 1/2 ms | 15,9 → 15,6 | 15 → 15 |
| 5G (50 Mbps) | 15,5 → 15,6 | 14 → 15 | 27/35 → 27/33 ms | 15,5 → 15,9 | 14 → 14 |
| 4G bom (8 Mbps) | 15,7 → 15,5 | 15 → 14 | 49/57 → 47/56 ms | 15,6 → 15,6 | 14 → 14 |
| 4G médio (3 Mbps, engasgos) | 15,6 → 15,6 | 12 → 9 | 84/272 → 83/284 ms | 15,7 → 15,7 | 12 → 9 |
| 4G ruim (1 Mbps, engasgos) | 4,5 → 5,3 | 0 → 0 | 1.514/5.122 → 1.067/2.411 ms | 6,3 → 6,6 | 0 → 0 |

O "12 → 9" do 4G médio parecia piora; o tira-teima (2 rodadas de 60 s de cada lado,
intercaladas) mostrou que é o acaso dos engasgos da rede de mentira: segundos abaixo de 11 =
17 e 8 de ~295 antes, 12 e 17 depois; pior segundo 8 e 6 antes, 8 e 5 depois. Igual.

**CPU do detector** (média das 20 medidas de cada lado, produção rodando junto): 50,4% → 44,0%
de um núcleo (normal 53,9 → 48,1; econômico 46,8 → 39,8). Gateway 3,0% → 3,2%. Medida única por
célula, com variação grande entre células; o sentido é consistente, o tamanho não é exato.

**Avisos na bateria** (mesmas gravações): de dia 107 → 110 avisos e 15 → 15 alertas de zona; de
noite 44 → 48 e 5 → 5. Nada nas regras de detecção mudou.

### 6.3 O que piorou, medido: atraso do ao vivo NORMAL em 4G bom

| JPEG no 4G bom (8 Mbps) | Atraso mediano / p95 | Quadros/s |
|---|---|---|
| Antes (2 rodadas) | 256/435 e 292/531 ms | 5,9 |
| Depois, teto 12 | 311/584 e 361/596 ms | 7,3 |
| Depois, teto 13 | 346/749 e 404/695 ms | 7,1 |
| Depois, teto 15 (em uso) | 409/725 e 352/746 ms | 7,2 |

Com o link menor que o vídeo (8 Mbps para 9–12), a configuração nova entrega mais quadros
(5,9 → 7,2) mas com ~100 ms a mais de atraso mediano e ~250 ms a mais no p95. Parte vem do
teto (12 → 15), parte de a câmera da chácara ter passado a caber (quadros menores). Só afeta
quem escolhe "Normal" num celular em 4G; no econômico (o padrão do celular) o atraso é 47/56 ms
e não mudou. Fica desligável (`ZELO_DISPLAY_FPS=12`) e anotado no TODO: o controle de atraso do
gateway deveria segurar o atraso também com mais quadros oferecidos.

### 6.4 Apagões do caminho do Tailscale: já existiam

Um monitor de rede que roda neste notebook desde 11/10 (`monitor-rede.ps1`, na Área de
Trabalho) anota quando o DVR para de responder: 68 vezes em ~30 horas, de dia e de noite,
antes da câmera nova. Meu vigia, mais fino, viu 3 apagões em 20 min (18h00, 18h02, 18h04), de
5 a 10 s cada; em alguns somem os dois lados ao mesmo tempo (escritório e chácara), em outros
só o escritório. A internet deste notebook não cai junto (220 pings de 220). O monitor não é
a causa: o registro dele não mostra nenhum reparo de rede hoje.

O mesmo monitor explica por que este notebook anuncia `10.0.0.30/32` e `10.0.0.31/32` no
Tailscale (`AnunciarCamerasTailscale=1`): foi feito para o PC que fica ao lado do DVR. Neste
notebook essas rotas não podem ser aprovadas (derrubam as Intelbras).

### 6.5 Câmera da chácara lenta por minutos: o que foi testado

O período ruim acabou sozinho às 17h54m25s (a resposta dela caiu de ~950 ms para ~160 ms) e
não voltou até as 19h15. Testado com ela boa:

- conexão de vídeo que fecha direito: nada muda (11,8 quadros/s, resposta em ~130 ms);
- conexão de vídeo morta de repente (processo encerrado à força): nada muda (11,9 quadros/s).

Então não é "resto" de conexão nossa. Continua em aberto; a suspeita que sobra é o uso pelo
app CareCam Pro ou a própria câmera. À noite ela fica em cores (luz branca) e o vídeo é bom.

Falsos positivos nela: 0 eventos nos dois modelos, com a cena vazia, de dia (13 s) e de noite
(70 s). Não há gravação com gente ou carro, então acerto de detecção nela não foi medido.

### 6.6 Pesquisa

- Tailscale tenta direto, depois "peer relay" (se houver), depois o relay DERP; com NAT que
  muda de porta por destino o caminho direto abre e cai. Peer relay precisa de um nó com porta
  UDP alcançável, o que nenhuma das três redes tem ([peer relays](https://tailscale.com/blog/peer-relays-international-networks),
  [firewalls](https://tailscale.com/docs/integrations/firewalls),
  [pedido em aberto sobre CGNAT](https://github.com/tailscale/tailscale/issues/18658)).
- Servidor RTSP com cliente TCP lento pode travar os outros clientes (documentado no
  GStreamer; no LIVE555, que é o da câmera, não achei relato igual)
  ([GStreamer #122](https://gitlab.freedesktop.org/gstreamer/gst-rtsp-server/-/issues/122)).
- No Android, o Tailscale cai por economia de bateria; a saída relatada é a "VPN sempre
  ativa" ([fórum do Tailscale](https://forum.tailscale.com/t/android-constantly-stopping/4689)).
  A versão 1.104 traz ganho de desempenho para roteador de sub-rede
  ([blog](https://tailscale.com/blog/making-tailscale-faster)).

### 6.7 Testes

Detector 84 testes (1 novo da cadência), gateway 33, painel 10. Novos scripts:
`scripts/quedas.mjs` (quedas por câmera sem abrir vídeo); `scripts/medir4g.mjs` agora mostra
o pior segundo, o 5º percentil e os segundos abaixo de 11 por câmera, e parou de inflar os
quadros/s em 3–8%; `scripts/rede4g.mjs` ganhou o perfil 5G (porta 4904).
