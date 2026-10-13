# Nove câmeras: o teto, as que faltam ligar e como testar

Estado em 13/10/2026 (branch `feat/nove-cameras`). Relatório com os números:
`docs/relatorio-2026-10-13-nove-cameras.md`.

## O que o cliente vai ter

| Nº | Câmera | Tipo | Como chega | Situação |
|---|---|---|---|---|
| 1–4 | Canal 1 a 4 | DVR Intelbras MHDX | Tailscale do escritório (`10.0.0.0/24`) | no ar |
| 5 | Chácara Rodrigues | CareCam (`/sub` 640×360) | TV box da chácara (`10.0.0.137/32`) | no ar |
| 6 | Garagem | tipo CareCam | a definir no local | falta instalar |
| 7 | Entrada da Chácara (nome a confirmar) | tipo CareCam | a definir no local | falta instalar |
| 8 | Recanto das Flores | tipo Intelbras avulsa | a definir no local | falta instalar |
| 9 | — | folga | — | — |

São 8 câmeras; o teto do sistema é **9** (`config.MAX_CAMERAS`, espelhado em
`gateway/src/config.ts`) para sobrar uma. Continuam valendo **4 detectando ao mesmo tempo**
(`ZELO_MAX_DETECCOES`): hoje 1, 2, 3 e 5. A 5 detecta também cachorro.

## Ligar uma câmera nova (resumo; agente `zelo-cameras`)

1. O PC do Zelo precisa de caminho até ela:
   - **na rede do DVR** (`10.0.0.x` do escritório): já chega, o PC de lá anuncia a rede toda;
   - **na chácara**: acrescentar o `/32` dela ao que a TV box anuncia (app do Tailscale da TV
     box → Subnet routes) e aprovar no painel do Tailscale do Mateus. Nunca `10.0.0.0/24` a
     partir da chácara; nunca aprovar as rotas `.30/.31` do notebook;
   - **em outra rede**: um aparelho de lá com Tailscale anunciando só o `/32` da câmera.
2. Reservar o endereço dela no roteador (DHCP) — senão muda ao religar.
3. Sonda: `cd apps/detector && .venv/Scripts/python -m zelo_detector.sonda <endereço> --usuario admin`.
   Ela conhece os caminhos da CareCam (8554: `/main`, `/sub`) e da Intelbras avulsa
   (554: `/cam/realmonitor?channel=1&subtype=0|1`), além de ONVIF.
4. `.env` (a senha quem digita é o usuário):

   ```
   # tipo CareCam: um stream só (640×360) para detectar e mostrar
   ZELO_RTSP_6="rtsp://admin:SENHA@<endereço>:8554/sub"
   ZELO_CAMERA_6="|Garagem"
   ZELO_VIVO_LARGURA_6=352
   # tipo Intelbras avulsa: principal detecta, substream mostra
   ZELO_RTSP_8="rtsp://admin:SENHA@<endereço>:554/cam/realmonitor?channel=1&subtype=0|rtsp://admin:SENHA@<endereço>:554/cam/realmonitor?channel=1&subtype=1"
   ZELO_CAMERA_8="|Recanto das Flores"
   ```

   Numeração contínua: sem a 6 e a 7, a 8 não aparece.
5. Reiniciar, **conferir que o detector trabalha** e que todas entregam quadro;
   `node scripts/quedas.mjs 10`.
6. Cachorro em outra câmera: `ZELO_CACHORRO="5,6"` (sem a variável, vale para todas as de
   endereço próprio). Liga em Ajustes (detecção) e em Avisos (chip "Cachorros").

## O que muda com muitas câmeras (decisões medidas em 13/10)

- **Grade 3×3** no PC com 9 câmeras (5–6: três colunas; 7–8: quatro em tela muito larga).
- **Resolução automática**: com 6 ou mais câmeras ao vivo no vídeo normal, já começa na menor
  (352 px); com uma em tela cheia, inteira. Escolha fixa no painel (Ajustes) manda.
- **Rede lenta** (painel perde ≥ 30% dos quadros do vídeo normal por 10 s): o gateway avisa e o
  painel em "Automático" passa ao econômico (H.264). `ZELO_REDE_LENTA=0` desliga.
- **Queda forte** (mais da metade dos quadros perdida): a escada desce um degrau a cada 5 s.
- **Sonda de caminho** (`camera.sonda_caminho`): depois de uma queda, o stream testa a câmera
  com um pedido de conexão a cada 0,3 s e só reabre o RTSP quando ela responde.
  `ZELO_CAMINHO_SONDA=0` volta ao jeito antigo.
- **Caminhão só com porte de caminhão** (`porte.py`): o COCO chama caminhonete e furgão de
  "truck". `ZELO_PORTE=0` volta ao rótulo direto do modelo.
- **Cachorro avisa** (grupo `animais`, letra `a` no identificador do aviso) e o cartão do aviso
  tem "Não é cachorro" (caixa ignorada com 5º número = 3).

## Testar

Skill `zelo-bateria` (`scripts/bateria/`): `bateria9.sh <rótulo>` para desempenho,
`ab-quedas.sh` para a volta depois de queda, `tabela9.py` para comparar. Tudo na porta 4801,
com push falso e central de mentira.

## Limites conhecidos

- 9 câmeras no vídeo **normal** não cabem em 4G (≈ 20–35 Mbps): é o econômico que serve
  (≈ 2 Mbps). No 4G de 1 Mbps nem o econômico leva 9 câmeras; abrir menos câmeras.
- A troca de caminho do Tailscale (direto ↔ relay) tem relógio fixo do lado dele (até ~6,5 s
  só no caminho morto). O que o Zelo controla é a volta depois disso.
- Carreta continua sendo heurística de forma (comprida e larga na imagem), sem gravação para
  validar; cachorro sem gravação com cachorro até 13/10.
