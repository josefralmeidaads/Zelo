#!/usr/bin/env bash
# Velocidade suavizada da caixa (ZELO_VEL_SUAVE, 17/10) com o ritmo rápido cheio e com ritmos menores:
# se a caixa errar menos entre inferências, um ritmo menor pode perder o veículo igual ao de hoje.
set -u
cd "$(dirname "$0")/../../apps/detector"
O=../../scripts/bateria/saida/caixa-variantes.jsonl
export ZELO_RAPIDO_INF_MAX_MS=100000 PYTHONIOENCODING=utf-8
roda() {
  local v=$1 ch=$2; shift 2
  echo "-- $v canal $ch $(date +%T)"
  env VARIANTE="$v" "$@" .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_caixa_canal.py \
    gravacoes/canal$ch-20261016-1227.mkv --min 20 --lat 40,120 --saida $O \
    --verdade ../../scripts/bateria/saida/verdade-canal$ch-20.pkl 2>&1 | grep -E "campo|Error|Traceback"
}
for ch in 1 2; do
  roda suave05-atual $ch ZELO_DETECT_RAPIDO=1,2 ZELO_VEL_SUAVE=0.5
  roda suave03-atual $ch ZELO_DETECT_RAPIDO=1,2 ZELO_VEL_SUAVE=0.3
  roda suave05-fps8 $ch ZELO_DETECT_RAPIDO=1,2 ZELO_DETECT_RAPIDO_FPS=8 ZELO_VEL_SUAVE=0.5
  roda suave05-sem $ch ZELO_DETECT_RAPIDO= ZELO_VEL_SUAVE=0.5
done
echo "fim $(date +%T)"
