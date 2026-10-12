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
