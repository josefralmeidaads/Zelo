# Zelo × app Intelbras (iSIC) — o que cada um faz

Comparação para o cliente (14/10/2026), com as 8 câmeras de hoje: 4 do DVR Intelbras MHDX 1004-C,
a Chácara Rodrigues (CareCam), a Garagem, o Recanto das Flores e a Casa da Roça (Xiongmai).
Sobre a Intelbras, só o que está no datasheet, no manual e na página oficial do app (fontes no fim);
onde a fonte não diz, está escrito "não confirmado".

## O que o DVR + app Intelbras fazem (e fazem bem)

- **Gravam tudo, 24 h**, no HD do DVR, e mostram as gravações numa linha do tempo no app.
- **Detecção inteligente de pessoas e veículos no próprio DVR**, nos 4 canais analógicos (HDCVI, AHD,
  HDTVI); busca nas gravações por "humano" ou "veículo". Câmera IP ligada ao DVR não tem essa
  detecção, e ligar canais IP a mais desliga a detecção inteligente.
- Ao vivo e acesso de fora pela **nuvem Intelbras (P2P)**, sem montar rede privada.
- Notificação no celular conforme o equipamento (a loja do app manda conferir no manual de cada um).
- Suporte oficial do fabricante.

## O que o Zelo faz além disso

| | App Intelbras + DVR | Zelo |
|---|---|---|
| Câmeras no mesmo painel | Só Intelbras | **As 8**, de 3 marcas (Intelbras, CareCam, Xiongmai) |
| Detecção de pessoa/veículo | 4 canais do DVR | **Qualquer câmera** (até 6 ao mesmo tempo, escolhidas no painel), incluindo Chácara, Garagem, Recanto e Casa da Roça |
| O que reconhece | Humano, veículo | Pessoa, carro, moto, caminhão/carreta, cachorro; modelo maior à noite em câmera em infravermelho |
| Falso positivo que se repete | Ajustar sensibilidade/área no DVR | **"Não é pessoa / veículo / cachorro"** no próprio aviso: aquele ponto deixa de avisar |
| Zonas | Áreas de movimento do DVR | **Zonas de invasão e de campainha** desenhadas no painel, por câmera, ligam e desligam sem apagar |
| Alerta de zona | — (não confirmado) | Sirene ou campainha no painel e push **35–60 ms** depois do quadro (mediana medida), com **foto de perto** da pessoa |
| Push com regra | Conforme o equipamento | Só com o alarme **armado**, por câmera e por tipo (pessoa/veículo/zonas), intervalo escolhido; saída troca a mesma notificação em silêncio ("ficou 3 min") |
| Central de alarme | App separado | **Armar/desarmar a central ANM 24 Net no mesmo painel**, agenda (fuso de Brasília), estado sozinho na tela, push quando arma/desarma |
| Abrir uma câmera ao vivo | — (não medido) | **0,01–0,04 s** nos canais do DVR que detectam (ponte do stream de detecção); ~0,8 s nas outras |
| Ao vivo no 4G | Qualidade da nuvem | **Modo econômico automático**: o caminho do celular é medido; 8 câmeras em ~2 Mbps a 15 quadros/s (DVR) |
| Onde roda | Nuvem Intelbras | **Neste notebook, sem nuvem de terceiros**: rede privada (Tailscale), painel só local, senhas só no `.env` |
| Se algo trava | — | Cão de guarda (detector religado sozinho), serviço do Windows que volta em 10 s, página `/saude` |

## O que o Zelo **não** faz (e o app Intelbras faz)

- **Não grava.** O DVR continua gravando os canais 1–4; as câmeras CareCam e Xiongmai gravam no
  cartão/nuvem delas (se configurado no app delas). Para rever o passado: app de cada câmera.
- **Depende deste notebook ligado** e do Tailscale (no escritório e a TV box na chácara). Sem eles,
  o app Intelbras continua vendo as câmeras do DVR.
- Sem suporte de fabricante: o suporte é este projeto.

### Comparativo do que só o app Intelbras faz

| | App Intelbras + DVR | Zelo | Na prática |
|---|---|---|---|
| Gravação | 24 h no HD do DVR (canais 1–4) | Não grava vídeo; guarda a foto de cada aviso (até 200) e o último quadro de cada câmera | Para rever o que aconteceu nos canais 1–4: app Intelbras |
| Rever o passado | Linha do tempo das gravações | Só a foto do aviso, aberta pela notificação | O Zelo mostra *que* algo aconteceu; o DVR mostra *o vídeo* |
| Busca por pessoa/veículo | Nas gravações dos 4 canais | Não (não há gravação) | Busca no passado: app Intelbras |
| Câmeras 5–8 (Chácara, Garagem, Recanto, Casa da Roça) | Não aparecem | Ao vivo, detecção, zonas, avisos | Gravação delas: só no cartão/nuvem do app de cada uma, se estiver ligada lá |
| Funciona sem este notebook | Sim (o DVR fala direto com a nuvem Intelbras) | Não: notebook ligado, Tailscale no escritório e TV box na chácara | Notebook desligado = sem Zelo; o app Intelbras continua |
| Acesso de fora | Nuvem Intelbras (P2P), sem configurar nada | Rede privada (Tailscale) no celular | Mais privado no Zelo; mais simples no Intelbras |
| Suporte | Fabricante | Este projeto | — |

## Os dois juntos

| Tarefa | Quem faz |
|---|---|
| Gravar 24 h os canais 1–4 | DVR |
| Rever um vídeo do passado | App Intelbras (canais 1–4) / app de cada câmera (5–8) |
| Ver as 8 câmeras ao vivo, no PC ou no 4G | Zelo |
| Detectar pessoa/veículo/cachorro nas 8 | Zelo (até 6 ao mesmo tempo) |
| Zonas de invasão e campainha, com sirene | Zelo |
| Push com foto só quando o alarme está armado | Zelo |
| Armar/desarmar a central e agendar | Zelo |

O DVR grava e o app Intelbras revê; o Zelo vigia ao vivo as 8 câmeras com detecção, zonas, avisos
inteligentes e a central de alarme num lugar só. Nenhum dos dois substitui o outro hoje.

Fontes: [datasheet MHDX 1004-C (Intelbras)](https://backend.intelbras.com/sites/default/files/2024-05/Datasheet%20MHDX%201004-C.pdf),
[manual MHDX 1004/1008/1016-C](https://backend.intelbras.com/sites/default/files/2022-08/Manual_MHDX_1004_1008_1016C_01-22_site.pdf),
[Intelbras ISIC Lite na App Store](https://apps.apple.com/app/intelbras-isic-lite/id1323192678),
[página do ISIC Lite (Intelbras)](https://www.intelbras.com/en/monitoring-application-intelbras-isic-lite).
Números do Zelo: `docs/relatorio-2026-10-14-rodada.md` e `docs/relatorio-2026-10-14-oito-cameras.md`.
