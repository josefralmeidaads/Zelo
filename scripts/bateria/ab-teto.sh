#!/bin/bash
# A/B INTERCALADO do teto de detecção com as 7 câmeras reais (gravações de 13/10, manhã):
#   A = como estava: teto 4, detectam 1, 2, 3 e 5 (Garagem e Recanto só ao vivo)
#   B = como ficou: teto automático (até 6), detectam 1, 2, 3, 5, 6 e 7
# Mede as 7 ao vivo no normal (sem limite) e no econômico (sem limite, 4G bom, 4G médio):
# quadros/s (o mínimo pedido é 10–11 e o máximo 15), pior segundo, atraso, inferência,
# CPU/GPU/RAM e atraso dos avisos. Uso: scripts/bateria/ab-teto.sh [rodadas=2] [segundos=25]
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=$B/saida; mkdir -p $O
N=${1:-2}; SEG=${2:-25}
for v in A B; do rm -f $O/teto$v.jsonl $O/teto$v.recursos.jsonl $O/teto$v.lat.txt; done
pgrep -f rede4g.mjs > /dev/null 2>&1 || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for r in $(seq 1 $N); do
  for v in A B; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
    sleep 2
    if [ $v = A ]; then
      CENARIO=real7 TETO=4 DET="1,2,3,5" node $B/pilha9.mjs > $O/teto$v-$r.log 2>&1 &
    else
      ZELO_DUAS_LENTES=6 CENARIO=real7 TETO=auto DET="1,2,3,5,6,7" node $B/pilha9.mjs > $O/teto$v-$r.log 2>&1 &
    fi
    i=0; until grep -q "PILHA9 NO AR" $O/teto$v-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 30
    PID=$(cat $B/pilha9.pid)
    (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"teto$v-jpeg\",/" >> $O/teto$v.recursos.jsonl) &
    node scripts/medir4g.mjs "teto$v-jpeg" --ack --cams=7 --portas=4900 --seg=$SEG --pid=$PID --saida=$O/teto$v.jsonl > /dev/null 2>&1
    (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"teto$v-h264\",/" >> $O/teto$v.recursos.jsonl) &
    node scripts/medir4g.mjs "teto$v-h264" --ack --h264 --cams=7 --portas=4900,4901,4902 --seg=$SEG --pid=$PID --saida=$O/teto$v.jsonl > /dev/null 2>&1
    sleep 10
    powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"teto$v-fechado\",/" >> $O/teto$v.recursos.jsonl
    grep "^LAT" $O/teto$v-$r.log | sed "s/^/dia /" >> $O/teto$v.lat.txt
    grep -h "\[teto\]\|\[auto\]\|modelo" $O/teto$v-$r.log | tail -3 >> $O/teto$v.eventos.txt
    echo "feito $v rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
echo FIM-AB-TETO
