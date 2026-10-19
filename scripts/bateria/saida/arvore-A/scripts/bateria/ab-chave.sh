#!/bin/bash
# A/B intercalado do econômico das câmeras recodificadas (14/10): quadro-chave a cada 2 s sem pedido na
# perda (como era) × a cada 6 s com quadro-chave pedido quando o gateway descarta um pacote.
# 8 câmeras (rodada14.sh). Uso (Git Bash, na raiz): scripts/bateria/ab-chave.sh [rodadas=2] [segundos=25]
cd "$(dirname "$0")/../.."
N=${1:-2}; SEG=${2:-25}
for r in $(seq 1 $N); do
  ZELO_ECON_CHAVE_S=2 ZELO_CHAVE_NA_PERDA=0 scripts/bateria/rodada14.sh chave2-$r $SEG
  ZELO_ECON_CHAVE_S=6 ZELO_CHAVE_NA_PERDA=1 scripts/bateria/rodada14.sh chave6-$r $SEG
done
powershell -NoProfile -File scripts/bateria/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-CHAVE
