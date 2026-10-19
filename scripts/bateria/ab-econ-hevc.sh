#!/bin/bash
# A/B intercalado do JPEG econômico das câmeras HEVC (ZELO_ECON_HEVC_HZ=0 como era, 10 como ficou),
# 7 câmeras reais, 6 detectando, painel no econômico. Uso: scripts/bateria/ab-econ-hevc.sh [rodadas=2]
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=$B/saida
rm -f $O/hevc0.jsonl $O/hevc10.jsonl
pgrep -f rede4g.mjs > /dev/null 2>&1 || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for r in $(seq 1 ${1:-2}); do
  for hz in 0 10; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 2
    ZELO_ECON_HEVC_HZ=$hz ZELO_DUAS_LENTES=6 CENARIO=real7 TETO=auto DET="1,2,3,5,6,7" node $B/pilha9.mjs > $O/hevc$hz-$r.log 2>&1 &
    i=0; until grep -q "PILHA9 NO AR" $O/hevc$hz-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 25
    node scripts/medir4g.mjs "hevc$hz-h264" --ack --h264 --cams=7 --portas=4900,4901,4902 --seg=25 --pid=$(cat $B/pilha9.pid) --saida=$O/hevc$hz.jsonl > /dev/null 2>&1
    echo "feito hz=$hz rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
echo FIM-AB-HEVC
