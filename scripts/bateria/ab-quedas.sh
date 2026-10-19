#!/bin/bash
# A/B intercalado da sonda de caminho: sobe a pilha9 com ZELO_CAMINHO_SONDA=0 (reabre às
# cegas, como era) e =1 (como ficou) e derruba as câmeras de mentira por 4, 7 e 12 s.
# Uso: scripts/bateria/ab-quedas.sh [rodadas=2]   -> saida/quedas-sonda0.jsonl e quedas-sonda1.jsonl
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=$B/saida; mkdir -p $O
for r in $(seq 1 ${1:-2}); do
  for s in 0 1; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
    sleep 2
    ZELO_CAMINHO_SONDA=$s HORA=dia node $B/pilha9.mjs > $O/quedas-sonda$s-$r.log 2>&1 &
    i=0; until grep -q "PILHA9 NO AR" $O/quedas-sonda$s-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 15
    node $B/quedas9.mjs 4,7,12 $O/quedas-sonda$s.jsonl > /dev/null 2>&1
    echo "feito sonda=$s rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-QUEDAS
