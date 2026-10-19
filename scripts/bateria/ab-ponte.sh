#!/bin/bash
# A/B intercalado da ponte do ao vivo (14/10): ZELO_PONTE_S=0 (sem ponte) × 5 (padrão), N rodadas,
# com a bateria rodada14 (7 câmeras reais, DVR por RTSP com 60 ms de ida e volta).
# Uso (Git Bash, na raiz): scripts/bateria/ab-ponte.sh [rodadas=2] [segundos=25]
cd "$(dirname "$0")/../.."
N=${1:-2}; SEG=${2:-25}
for r in $(seq 1 $N); do
  ZELO_PONTE_S=0 scripts/bateria/rodada14.sh sem-ponte-$r $SEG
  ZELO_PONTE_S=5 scripts/bateria/rodada14.sh com-ponte-$r $SEG
done
powershell -NoProfile -File scripts/bateria/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-PONTE
