#!/usr/bin/env bash
# Zoom do canal 1 no ritmo normal com o ritmo rápido dos veículos (17/10; ZELO_ZOOM_HZ). Usa o cache da
# verdade do caixa-variantes.sh. As duas primeiras rodadas provam que nada muda sem querer.
set -u
cd "$(dirname "$0")/../../apps/detector"
O=../../scripts/bateria/saida/caixa-variantes.jsonl
export ZELO_RAPIDO_INF_MAX_MS=100000 PYTHONIOENCODING=utf-8
roda() {
  local v=$1; shift
  echo "-- $v $(date +%T)"
  env VARIANTE="$v" "$@" .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_caixa_canal.py \
    gravacoes/canal1-20261016-1227.mkv --min 20 --lat 40,120 --saida $O \
    --verdade ../../scripts/bateria/saida/verdade-canal1-20.pkl 2>&1 | grep -E "campo|Error|Traceback"
}
roda zoomlivre-atual ZELO_DETECT_RAPIDO=1,2 ZELO_ZOOM_HZ=0
roda zoom5-sem ZELO_DETECT_RAPIDO=
roda zoom5-atual ZELO_DETECT_RAPIDO=1,2
roda zoom5-segura05 ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_SEGURA_S=0.5
echo "fim $(date +%T)"
