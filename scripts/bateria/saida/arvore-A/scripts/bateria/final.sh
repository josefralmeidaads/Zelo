#!/bin/bash
# Bateria completa do código atual: 9 câmeras de dia e de noite (bateria9) e as 7 câmeras reais
# com 6 detectando (ab-tetos, só o 6, 1 rodada). Resultados em saida/final.* e saida/t6.*
cd "$(dirname "$0")/../.."
scripts/bateria/bateria9.sh final 30 "dia noite" > scripts/bateria/saida/final.txt 2>&1
sed -i 's/for v in 4 5 6; do$/for v in 6; do/' /dev/null
scripts/bateria/ab-tetos.sh 1 25 > scripts/bateria/saida/final-t.txt 2>&1
echo FIM-FINAL >> scripts/bateria/saida/final.txt
