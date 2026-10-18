# @zelo/detector

RTSP → OpenVINO (YOLO26n) → NDJSON (frame JPEG + caixas) no stdout.

## Preparar

```bash
uv sync --extra export     # deps + ultralytics (só p/ exportar)
uv run zelo-export         # YOLO26n -> models/yolo26n_openvino_model/  (1x)
uv run zelo-bench          # mede CPU x GPU nesta máquina
```

Depois, para o runtime do dia a dia basta `uv sync` (sem `--extra export`).

## Rodar

```bash
uv run zelo-detector --ndjson
```

Lê o `.env` da raiz do monorepo. Um thread por canal, detecção limitada a
`ZELO_DETECT_FPS`, "último frame vence". Comandos de toggle chegam por stdin
(uma linha JSON por comando); o gateway cuida disso.

## Saída (stdout, uma linha JSON por evento)

- `{"type":"phase",...}` — loading por etapa / erro / reconexão
- `{"type":"frame",...}` — JPEG base64 + `boxes` daquele frame + `stats`

Logs vão para stderr e não poluem o NDJSON.
