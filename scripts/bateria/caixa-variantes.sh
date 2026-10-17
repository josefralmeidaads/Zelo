#!/usr/bin/env bash
# Variantes do ritmo rápido (17/10): quantas inferências cada uma custa e quanto a caixa perde o veículo,
# nas gravações dos canais 1 e 2 de 16/10 (o Canal do runtime, relógio do vídeo; avalia_caixa_canal.py).
# A verdade é calculada uma vez por canal e reaproveitada (--verdade); a 1ª variante roda 2 vezes (sem e com
# o cache) para provar que o cache não muda o resultado. Pesado: só à noite.
# Uso (raiz): bash scripts/bateria/caixa-variantes.sh [minutos=20]
set -u
cd "$(dirname "$0")/../.."
MIN=${1:-20}
O=scripts/bateria/saida/caixa-variantes.jsonl
G=gravacoes
cd apps/detector
# a trava pela inferência média (60 ms na produção) depende da carga da máquina na hora: fora da medida
export ZELO_RAPIDO_INF_MAX_MS=100000 PYTHONIOENCODING=utf-8
roda() { # roda <variante> <canal> [VAR=valor ...]
  local v=$1 ch=$2; shift 2
  echo "-- $v canal $ch $(date +%T)"
  env VARIANTE="$v" "$@" .venv/Scripts/python.exe -I ../../scripts/bateria/avalia_caixa_canal.py \
    $G/canal$ch-20261016-1227.mkv --min "$MIN" --lat 40,120 --saida ../../$O \
    --verdade ../../scripts/bateria/saida/verdade-canal$ch-$MIN.pkl 2>&1 | grep -E "inferências do canal|campo|Error|Traceback"
}
for ch in 1 2; do
  roda atual "$ch" ZELO_DETECT_RAPIDO=1,2                       # cria o cache da verdade
  roda atual-cache "$ch" ZELO_DETECT_RAPIDO=1,2                 # igual, lendo o cache: tem de bater
  roda sem "$ch" ZELO_DETECT_RAPIDO=
  roda segura05 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_SEGURA_S=0.5
  roda fps8 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_DETECT_RAPIDO_FPS=8
  roda fps7 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_DETECT_RAPIDO_FPS=7
  roda v02 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_V=0.2
  roda prop05 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_V_CHEIO=0.5
  roda prop08 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_V_CHEIO=0.8
  roda prop05-seg05 "$ch" ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_V_CHEIO=0.5 ZELO_RAPIDO_SEGURA_S=0.5
done
echo "fim $(date +%T)"
