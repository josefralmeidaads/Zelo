#!/bin/bash
# A/B intercalado da rodada de 15/10 com a bateria completa (rodada14.sh, 8 câmeras): conexão do
# push sempre quente desligada (como era) × ligada, com o push falso imitando a Apple (ATRASO_MS=400
# para abrir conexão, FECHA_OCIOSA_MS=20000 para fechar a parada). Mede tudo: abrir câmera, quadros/s,
# atraso, CPU/GPU/RAM e o atraso dos avisos até o serviço de push.
# Uso (Git Bash, na raiz): scripts/bateria/ab-push.sh [rodadas=2] [segundos=25]
cd "$(dirname "$0")/../.."
N=${1:-2}; SEG=${2:-25}
for r in $(seq 1 $N); do
  ATRASO_MS=400 FECHA_OCIOSA_MS=20000 ZELO_PUSH_QUENTE=0 scripts/bateria/rodada14.sh pushfrio-$r $SEG
  ATRASO_MS=400 FECHA_OCIOSA_MS=20000 ZELO_PUSH_QUENTE=1 scripts/bateria/rodada14.sh pushquente-$r $SEG
done
powershell -NoProfile -File scripts/bateria/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-PUSH
