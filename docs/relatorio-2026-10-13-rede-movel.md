# Relatório — 13/10/2026 (noite): ao vivo em rede móvel (4G/5G)

Branch `feat/rede-movel-3`. Rollback: `backup/2026-10-13-antes-rede-movel-3`.

## O problema (prints do usuário, 19:21, iPhone 11 no 4G da Vivo)

Teste de velocidade bom (70 Mbps de descida, 11 de subida, 60 ms de ping) e o painel em "Normal"
com 2,1 a 9,7 quadros/s por câmera. O registro do gateway às 19:16 e 19:18: "painel perdendo
69–75% do vídeo normal: sugerido o econômico" — e o celular continuou no normal.

## O que foi achado (medido)

1. **O gargalo não era a velocidade do celular nem a internet daqui** (subida medida: 39–72 Mbps;
   caminho direto do Tailscale até o iPhone, 22–123 ms). As 7 câmeras em vídeo normal (JPEG) pedem
   **~17 Mbps** e o caminho até o celular levava ~5: o que não cabe é descartado.
2. **O controle de atraso não era o culpado**: simulado com 4G "nervoso" (banda variando, paradas
   da rádio, confirmações atrasadas), entrega 100% num caminho de 20–70 Mbps
   (`apps/gateway/test/fluxo-lte.ts`).
3. **O celular não passava ao econômico**: o iPhone não informa o tipo de rede ao navegador, a
   sugestão do gateway demorava 10 s e só valia para "Automático" (o aparelho estava com "Normal"
   escolhido à mão desde o defeito da manhã), e era esquecida a cada reabertura do app.
4. **O econômico pesava 5,2 Mbps, não ~1,5**: Garagem e Recanto (HEVC) iam em JPEG a 10 quadros/s
   e somavam 3,9 Mbps — 74% do total. Num 4G de 3–5 Mbps o próprio econômico não cabia.

## O que mudou

- **Câmeras HEVC recodificadas em H.264 no detector** (`zelo_detector/recodifica.py`, libx264 do
  PyAV, `veryfast`, CRF 27), só com painel econômico assistindo aquela câmera. Sai pelo mesmo
  caminho do H.264 do DVR: o painel não muda. Quadro-chave a cada 2 s e na hora em que um painel
  entra (`chave`). Três falhas seguidas e a câmera volta ao JPEG de antes.
  `ZELO_ECON_RECODIFICA=0` desliga.
- **O gateway decide pelo caminho medido** (`apps/gateway/src/caminho.ts`):
  - perda do vídeo normal: metade numa medida de 2,5 s, ou 30% em duas (eram duas de 5 s);
  - ida e volta de rede de fora (≥ 45 ms, três pings ao conectar, antes de qualquer vídeo): o
    celular já abre no econômico;
  - ida e volta de rede local (< 12 ms): volta ao normal (o celular chegou em casa);
  - para dizer "longe" só valem medidas sem vídeo no caminho (a fila do próprio vídeo engana).
- **Painel**: "Automático" obedece nos dois sentidos; lembra da rede lenta por 10 min (reabrir o
  app não recomeça no normal); **"Normal" escolhido à mão cede** quando a rede está perdendo o
  vídeo (escolher "Normal" de novo insiste); decodificador H.264 que falha numa câmera leva **só
  aquela câmera** ao JPEG (antes, o painel inteiro por 5 min).
- **Registro**: o gateway anota em que modo cada aparelho assiste, o ajuste dele e o motivo
  (`[painel] iPhone assiste em …`, `[rede] iPhone: perdendo 83% …`).
- **Bateria**: perfis de 4G "nervoso" e o do caso real em `scripts/rede4g.mjs` (4905–4907);
  `scripts/bateria/ab-movel.sh` (longa) e `ab-recodifica.sh` (custo); `mata9.ps1 -Rede` não
  derrubava a rede de mentira (corrigido).

## Como estava × como ficou

### Peso do ao vivo econômico (7 câmeras)

| | Como estava | Como ficou |
|---|---|---|
| Total | 5,24 Mbps | **1,76 Mbps (−66%)** |
| Garagem | 2.558 kbps, 10 quadros/s | 315 kbps, 12 quadros/s |
| Recanto das Flores | 1.339 kbps, 10 quadros/s | 183 kbps, 12 quadros/s |
| Dados por minuto | 39 MB (normal: 128 MB) | 13 MB |
| Produção (6 câmeras no ar, noite) | — | 1,08 Mbps |

Custo no detector (A/B intercalado, mesmo trecho das gravações): 117,6% × 116,8% e 88,5% × 88,4%
de um núcleo — **igual**. Imagem conferida a olho; PSNR 40 dB contra 27 dB do JPEG q55.

### Bateria longa (2 min por medida, contando a abertura; 7 câmeras; quadros/s por câmera)

| Rede | Como estava | Como ficou |
|---|---|---|
| **5 Mbps, resposta rápida (o caso dos prints), "Normal" à mão** | 3,5 (2,1–4,3 por câmera); atraso 315/596 ms; 45 buracos | **14,5** (pior câmera 12,3); 19/62 ms; passa ao econômico em 2,7 s |
| 5 Mbps, econômico antigo | 6,2; atraso 2.039/3.474 ms; 77 buracos | 14,4; 19/29 ms; 0 buracos |
| 4G bom 8 Mbps, Automático | 13,9 (pior 10,2); atraso 296/715 ms; 162 s abaixo de 11 | 14,4 (pior 12,1); 49/57 ms; 1 s abaixo de 11 |
| 4G bom e nervoso 20–70 Mbps | 14,1; 73/248 ms; 17 Mbps | 14,5; 68/223 ms; 1,9 Mbps |
| 4G médio e nervoso 2–8 Mbps | 3,7; 1.871/4.574 ms; 85 buracos (pior 16 s) | **13,2**; 132/585 ms; 27 buracos (pior 4,7 s) |
| 4G médio 3 Mbps com engasgos | 2,9; 1.790/4.290 ms; 66 buracos (pior 41 s) | **13,8**; 158/674 ms; 16 buracos (pior 5,1 s) |

(atraso = mediana / 95%; buraco = câmera mais de 1 s sem quadro.) Recado de controle (o caminho
dos alertas) no 4G médio: mediana 1.450–1.518 ms → 217–292 ms. Tempo até o econômico: 6–10 s →
0,1–0,5 s (caminho de fora) ou ~3 s (pela perda).

Wi-Fi/cabo: sem mudança (normal, 15 quadros/s, 17 Mbps, atraso 0–3 ms).

## Limites e o que não foi feito

- **Não testado no iPhone de verdade**: conferido no Chromium (7 câmeras em H.264, Garagem e
  Recanto a 12 quadros/s). São 7 decodificadores em vez de 5; se algum falhar, só aquela câmera
  cai no JPEG. Falta o usuário abrir no 4G e conferir (o registro vai dizer o modo e o motivo).
- A rede de mentira é um modelo (banda, atraso, paradas); não reproduz perda de pacote de verdade.
- A detecção não foi mexida nesta rodada (a recodificação usa o quadro já decodificado).
- HEVC direto ao navegador (sem recodificar) não foi feito: no iPhone o suporte é incerto.
- A câmera da Chácara estava fora do ar durante os testes na produção (TV box sem resposta).

Fontes: [Sprout (NSDI'13)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/winstein),
[GCC do WebRTC (draft-ietf-rmcat-gcc)](https://potaroo.net/ietf/all-ids/draft-ietf-rmcat-gcc-02.html),
[efeitos do buffer da rádio em protocolos sensíveis a atraso](https://arxiv.org/pdf/2507.00337),
[WebCodecs no caniuse](https://caniuse.com/webcodecs), [HEVC no WebCodecs do Safari (WebKit 262950)](https://bugs.webkit.org/show_bug.cgi?id=262950).
