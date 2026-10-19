# Relatório — 14/10/2026 (noite): as 8 câmeras do cliente

Branch `feat/oito-cameras` (a partir de `feat/rodada-14`). Rollback: `backup/2026-10-14-antes-oito-cameras`.

Com a câmera 8 ("Casa da Roça", Xiongmai, chácara) no ar, o cliente fecha em **8 câmeras**: 1–4 do
DVR Intelbras, 5 Chácara Rodrigues (CareCam), 6 Garagem, 7 Recanto das Flores e 8 Casa da Roça
(Xiongmai). Esta rodada mede tudo com as 8 e corrige o que apareceu.

## 1. O que mudou

### 1.1 Econômico das câmeras recodificadas: quadro-chave a cada 6 s + pedido na perda

As três Xiongmai mandam HEVC, que o navegador não decodifica; no econômico (celular) o Zelo as
recodifica em H.264. Medido com as 8: **o quadro-chave era 47–85% dos bytes de cada câmera**; nas
recodificadas, um de ~60 KB a cada 2 s = 74% do peso.

- `ZELO_ECON_CHAVE_S=6` (padrão; era 2): quadro-chave a cada 6 s nas recodificadas.
- `ZELO_CHAVE_NA_PERDA=1` (padrão): quando o gateway precisa descartar um pacote H.264 (rede
  apertada), pede um quadro-chave na hora (no máximo 1 por câmera por segundo). Já existia para quem
  entra no ao vivo. As câmeras do DVR e a Chácara ignoram o pedido (o quadro-chave é o da câmera).

Bytes (econômico, 8 câmeras, sem limite): recodificadas 790 → 466 kbps (2 → 6 s; 4 s: 581); total
2,02 → 1,69 Mbps.

**A/B intercalado** (2 rodadas de cada lado, `scripts/bateria/ab-chave.sh`):

| Econômico com as 8 câmeras | Como estava (2 s) | Como ficou (6 s + na perda) |
|---|---|---|
| **4G médio 3 Mbps**: quadros/s por câmera | 11,4 | **13,2** |
| 4G médio: segundos abaixo de 11 quadros | 82 | **33,5** |
| 4G médio: atraso mediana / p95 | 371 / 1.002 ms | **175 / 606 ms** |
| 4G médio: buracos de mais de 1 s | 9,5 | **4** |
| 4G médio: pior câmera | 9,0 q/s | 10,9 q/s |
| 4G bom 8 Mbps: quadros/s, atraso p95 | 13,9, 58,5 ms | 13,9, 59 ms |
| Sem limite: quadros/s, Mbps | 14,0, 2,1 | 14,0, **1,8** |
| "Normal" à mão no 4G estreito: atraso p95 | 72,5 ms | 30,5 ms |
| Abrir câmera no 4G (uma / todas) | igual | igual |
| Avisos (n; mediana / p95) | 440; 41 / 92 ms | 447; 43 / 94 ms |
| Detector: RAM / GPU | 146–220 MB / 8–12% | 146–195 MB / 9–12% |

CPU do detector: 90–114% × 89–113% de um núcleo — dentro do ruído entre rodadas iguais.

### 1.2 Medidor corrigido (`scripts/medir4g.mjs`)

Ele começava a contar quadros antes de medir a CPU e só contava o tempo depois: os quadros/s saíam
**inflados** (22,6 "por câmera" com teto de 15, pior com mais câmeras). Corrigido; o relatório
`docs/relatorio-2026-10-14-rodada.md` tem os quadros/s absolutos do regime inflados nas linhas de PC
e 5G (os A/B continuam válidos: o erro era o mesmo dos dois lados). Agora também mostra o pior
segundo **de cada câmera**.

### 1.3 Bateria com as 8 câmeras

`CENARIO=real8` na `pilha9.mjs` (padrão da `rodada14.sh`). A gravação da própria câmera 8 sai com
27% dos quadros indecodificáveis (o gravador do projeto perde os quadros-chave da Xiongmai, que
chegam pelo RTSP **sem dts** — a produção não tem esse problema: 399 de 399 quadros ao vivo); na
pilha a câmera 8 usa a gravação da Garagem (mesmo tipo, HEVC 640×720).

## 2. Como estão as 8 câmeras (linha de base corrigida, `base8-2`)

| | DVR 1–4 | Chácara 5 | Garagem 6 | Recanto 7 | Casa da Roça 8 |
|---|---|---|---|---|---|
| Quadros/s no ao vivo (PC) | 15 | 15 | 12 | 12 | 12 |
| Abrir, PC (detectando / não) | 0,01–0,04 s / 0,72 s | 0,74 s | 0,46 s (*) | 0,47 s | 0,87 s |
| Abrir, 4G econômico | 0,13 s / 0,81 s | 0,80 s | 0,54 s | 0,56 s | 0,93 s |

(*) Na pilha a Garagem não detecta; na produção ela detecta e abre na hora (stream já aberto).
As Xiongmai mandam 12 quadros/s: é o limite da câmera, só o app delas muda. Câmera 8 real: abre em
0,75–0,83 s e o 1º pacote já é quadro-chave.

| Rede (8 câmeras) | Quadros/s por câmera | Atraso mediana / p95 | Dados |
|---|---|---|---|
| PC / cabo, normal | 13,8 (DVR 15, Xiongmai 12) | 3 / 6 ms | 20 Mbps |
| 5G 50 Mbps, normal | 13,9 | 30 / 39 ms | 21 Mbps |
| 4G bom 8 Mbps, econômico | 13,9 | 49 / 59 ms | 1,8 Mbps |
| 4G médio 3 Mbps, econômico | 13,2 | 175 / 606 ms | 1,7 Mbps |
| 4G bom em "Normal" forçado | 4,0 | 281 / 475 ms | 5,2 Mbps (não cabe: o automático passa ao econômico) |

Avisos do evento ao push: 41–53 ms (mediana), p95 92–122 ms. Detector: 146–220 MB, GPU 8–12%.

## 3. Precisão

- **Casa da Roça à noite** (2 min, 761 inferências com 26s e 26n): **0 detecções** — nenhum falso
  positivo nas plantas iluminadas, postes e telhado. Ninguém passou: acerto ainda não medido.
- Detecção não mudou nesta rodada (os A/B contam os mesmos avisos: 440 × 447, 39 × 39, 43 × 43).

## 4. Produção

Reiniciada por `scripts/reinicia-producao.ps1` (~20:30): as 8 câmeras a 12–15 quadros/s no normal e no
econômico, detector trabalhando (5,6 s de CPU em 8 s, 318 MB), teto 6 ativas, sem erro, nenhuma senha
à mostra no registro.

## 5. Como desfazer

- Só o econômico novo: `ZELO_ECON_CHAVE_S=2` e `ZELO_CHAVE_NA_PERDA=0` no `.env` e reiniciar.
- Tudo desta rodada (PowerShell, na raiz):

```
git switch -c volta-antes-oito backup/2026-10-14-antes-oito-cameras
powershell -File scripts\reinicia-producao.ps1
```

## 6. O que fica com o usuário

- **Fluidez das Xiongmai (Garagem, Recanto, Casa da Roça):** estão em 12 quadros/s, o limite que a
  câmera manda. No app iCSee/XMEye de cada uma, subir para **15 quadros/s** no stream menor (o Zelo
  já aguenta). Se o app deixar escolher, **H.264** no lugar de H.265 tira a recodificação.
- **Câmera 8 detectando:** o teto é 6 (hoje 1–6). Escolher no painel qual sai, se quiser.
- **DHCP:** reservar no roteador da chácara os IPs .137 (Chácara) e .155 (Casa da Roça).
- **iPhone em 4G:** abrir um canal do DVR e "Todas ao vivo"; deve abrir quase na hora e no econômico.
- Pendências antigas: som do alerta no iPhone, UDP 41641/IPv6 no roteador do escritório, TV box.

Comparação com o app da Intelbras: `docs/zelo-x-intelbras.md`.
