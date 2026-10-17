#!/usr/bin/env bash
# Maior ritmo rápido que os canais 1 e 2 aguentam (17/10): para cada ritmo (5 = sem, 6, 7, 8, 10 = hoje, 12, 15 = o teto
# do código e da tela), a caixa nas gravações por faixa de velocidade (avalia_caixa_canal.py, cache da verdade)
# e o custo real na pilha com as outras câmeras detectando (ab-ritmo.sh: CPU, GPU, RAM livre, CPU da máquina).
# Critério para subir (todos): caixa perdida no "rápido" cai; inferência média < 60 ms (a trava); CPU da máquina
# < 85%; RAM livre > 450 MB; as outras câmeras sem queda de q/s. Pesado: com a produção ao lado, só à noite ou
# com o dono de acordo.
# Uso (raiz): [RITMOS="5 6 7 8 10 12 15"] [CUSTO="8 12 15"] bash scripts/bateria/caixa-teto.sh [minutos=20]
set -u
cd "$(dirname "$0")/../.."
MIN=${1:-20}
O=scripts/bateria/saida/caixa-teto.jsonl
(
  cd apps/detector
  export ZELO_RAPIDO_INF_MAX_MS=100000 PYTHONIOENCODING=utf-8
  for ch in 1 2; do
    for fps in ${RITMOS:-5 6 7 8 10 12 15}; do
      if [ $fps = 5 ]; then R=""; else R="1,2"; fi
      echo "-- caixa fps$fps canal $ch $(date +%T)"
      VARIANTE="fps$fps" ZELO_DETECT_RAPIDO="$R" ZELO_DETECT_RAPIDO_FPS=$fps .venv/Scripts/python.exe -I \
        ../../scripts/bateria/avalia_caixa_canal.py gravacoes/canal$ch-20261016-1227.mkv --min "$MIN" --lat 40,120 \
        --saida ../../$O --verdade ../../scripts/bateria/saida/verdade-canal$ch-$MIN.pkl 2>&1 | grep -E "campo|Error|Traceback"
    done
  done
)
# custo real: 10 × 12 e 10 × 15, com as 6 câmeras da produção detectando
for alto in ${CUSTO:-8 12 15}; do
  echo "-- custo 10 x $alto $(date +%T)"
  DET=1,2,3,5,6,8 A="ZELO_DETECT_RAPIDO=1,2 ZELO_DETECT_RAPIDO_FPS=10" B="ZELO_DETECT_RAPIDO=1,2 ZELO_DETECT_RAPIDO_FPS=$alto" \
    bash scripts/bateria/ab-ritmo.sh 300 ABBA
done
echo "fim $(date +%T)"
