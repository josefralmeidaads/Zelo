# Modos de vídeo do Zelo

O Zelo pode usar três fontes de vídeo, escolhidas por **uma variável no `.env`**:

```
ZELO_VIDEO_FONTE=principal   # principal | substream | hibrido
```

Para trocar: mude a linha e reinicie (`pnpm dev` ou o atalho do terminal). Nada mais muda.

## Streams medidos neste DVR (MR Despachante, 10.0.0.30)

| Canal | Substream (subtype=1) | Principal (subtype=0) |
|---|---|---|
| 1 a 4 | H264 · 352×240 · 15 fps | H265 · 1280×720 · 30 fps |

## As três opções

### `principal` — padrão, melhor qualidade
- Exibe **e** detecta no principal (720p H265).
- **Prós:** imagem boa; detecção confiável de pessoa/carro/moto, inclusive mais longe.
- **Contras:** mais pesado — decode H265 de 4×720p. Mitigações já no código:
  - **Teto de exibição** `ZELO_DISPLAY_FPS` (padrão 12): decodifica tudo, mas só
    envia ao painel até esse FPS, aliviando encode JPEG e rede.
  - Detecção limitada a `ZELO_DETECT_FPS` (padrão 5), "último frame vence".
- É por onde começamos o teste.

### `substream` — mais leve
- Exibe e detecta no substream (352×240 H264).
- **Prós:** custo mínimo de CPU/rede.
- **Contras:** 352×240 é baixo; o YOLO reescala para 640 e objetos pequenos/distantes
  (pessoa no fundo, moto passando) tendem a escapar. Bom para câmera "de perto".

### `hibrido` — equilíbrio
- **Exibe** o substream (leve) e **detecta** no principal (boa qualidade).
- As caixas são normalizadas [0..1], então aparecem certas sobre a imagem de 352×240.
- **Prós:** painel leve + detecção boa.
- **Contras:** abre **2 conexões RTSP por canal** (8 no total). O DVR pode limitar
  conexões simultâneas — se aparecer canal caindo, é o primeiro suspeito.
  A thread de detecção decodifica o principal só no ritmo de `ZELO_DETECT_FPS`.

## Como decidir
1. Comece em `principal`. Rode `uv run zelo-bench` e observe no painel: FPS exibido,
   `inf` (ms), `dec` (ms) e a carga de CPU.
2. Se a CPU ficar saturada, tente nesta ordem:
   - baixar `ZELO_DISPLAY_FPS` (ex.: 8),
   - `ZELO_VIDEO_FONTE=hibrido` (exibição leve, detecção no 720p),
   - por último `ZELO_VIDEO_FONTE=substream` (aceita detecção mais fraca).
3. `ZELO_DEVICE` (AUTO/CPU/GPU) e `ZELO_MODEL` (yolo26n/26s) ajustam o custo da
   inferência — ver `apps/detector/README.md`.

## Ajustes relacionados (`.env`)
- `ZELO_DISPLAY_FPS` — teto de frames exibidos (0 = sem teto).
- `ZELO_JPEG_QUALITY` — qualidade do JPEG enviado ao painel (1–100).
- `ZELO_DETECT_FPS` — detecções por segundo por canal.
- `ZELO_DEVICE` — AUTO | CPU | GPU (OpenVINO).
