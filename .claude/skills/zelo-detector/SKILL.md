---
name: zelo-detector
description: Trabalhar no detector Python do Zelo (RTSP -> OpenVINO/YOLO26n -> NDJSON). Use para exportar/benchmark do modelo, ajustar pré/pós-processamento, mapeamento de classes, taxa de detecção, ou depurar leitura RTSP e saída de frames.
---

# Detector do Zelo

Pipeline em `apps/detector`: um thread por canal lê RTSP (PyAV, TCP), decodifica,
roda YOLO26n em OpenVINO e emite NDJSON no stdout (frame JPEG base64 + caixas + stats).

## Invariantes (não quebrar)
- **Sem PyTorch/Ultralytics no runtime.** Eles só entram em `export.py`/`bench.py`
  (extra `export`). O runtime usa apenas `openvino`, `opencv`, `av`, `numpy`.
- O modelo precisa estar exportado em `apps/detector/models/<model>_openvino_model/`.
  Rode `uv run --extra export zelo-export` uma vez antes do primeiro start.
- Cada frame sai com as caixas **daquele frame** → vídeo e overlay nunca
  dessincronizam. Não separe caixa de frame.
- **"Último frame vence":** detecção limitada a `ZELO_DETECT_FPS`; nunca enfileire.
- Com os dois grupos (pessoas/veículos) desligados num canal, **não rode inferência**
  naquele canal.
- Senha nunca no stdout (NDJSON) nem no stderr — mascare.

## Classes (COCO -> Zelo)
`person->PESSOA` (azul); `car/truck/bus->CARRO`; `motorcycle->MOTO` (branco).
Mapa em `model.py:COCO_TO_ZELO`. truck/bus contam como CARRO.

## Orçamento de desempenho
4 câmeras x `ZELO_DETECT_FPS` (padrão 5) = alvo ≤ 50 ms/inferência.
Confirme com `uv run zelo-bench` (compara CPU x GPU). Se GPU (Iris Xe) não ajudar,
use `ZELO_DEVICE=CPU`. Se sobrar folga, dá para subir para `yolo26s`.

## Saída NDJSON
- `phase`: conectando | autenticando | streaming | erro | parado
- `frame`: `{channel, seq, ts, jpeg, boxes[], stats}` — tipos em `@zelo/protocol`.

## YOLO26 pós-processamento
YOLO26 é end-to-end (sem NMS). A saída pode vir como `[1,N,6]` (x1,y1,x2,y2,conf,cls).
Ao atualizar o modelo, confira o layout real da saída antes de confiar no parser —
imprima `raw.shape` uma vez e ajuste `model.py:_postprocess` se necessário.
