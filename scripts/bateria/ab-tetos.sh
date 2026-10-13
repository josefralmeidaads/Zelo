#!/bin/bash
# Bateria intercalada do teto de detecção com as 7 câmeras reais (gravações de 13/10): 4, 5 e 6
# detectando (1,2,3,5 / +6 / +7), zonas e avisos de pessoa, veículo e cachorro (na 5), Garagem por
# lente. Mede o ao vivo normal sem limite e o econômico sem limite, 5G, 4G bom e 4G médio; CPU,
# GPU, RAM, inferência e atraso dos avisos. Piso pedido: 10–11 quadros/s; teto 15.
# Uso: scripts/bateria/ab-tetos.sh [rodadas=2] [segundos=25]
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=$B/saida; mkdir -p $O
N=${1:-2}; SEG=${2:-25}
for v in 4 5 6; do rm -f $O/t$v.jsonl $O/t$v.recursos.jsonl $O/t$v.lat.txt; done
pgrep -f rede4g.mjs > /dev/null 2>&1 || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
declare -A DETS=([4]="1,2,3,5" [5]="1,2,3,5,6" [6]="1,2,3,5,6,7")
for r in $(seq 1 $N); do
  for v in 4 5 6; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 2
    ZELO_DUAS_LENTES=6 CENARIO=real7 TETO=$v DET="${DETS[$v]}" node $B/pilha9.mjs > $O/t$v-$r.log 2>&1 &
    i=0; until grep -q "PILHA9 NO AR" $O/t$v-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 30
    PID=$(cat $B/pilha9.pid)
    (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"t$v-jpeg\",/" >> $O/t$v.recursos.jsonl) &
    node scripts/medir4g.mjs "t$v-jpeg" --ack --cams=7 --portas=4900 --seg=$SEG --pid=$PID --saida=$O/t$v.jsonl > /dev/null 2>&1
    (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"t$v-h264\",/" >> $O/t$v.recursos.jsonl) &
    node scripts/medir4g.mjs "t$v-h264" --ack --h264 --cams=7 --portas=4900,4904,4901,4902 --seg=$SEG --pid=$PID --saida=$O/t$v.jsonl > /dev/null 2>&1
    sleep 10
    powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"t$v-fechado\",/" >> $O/t$v.recursos.jsonl
    grep "^LAT" $O/t$v-$r.log | sed "s/^/dia /" >> $O/t$v.lat.txt
    echo "feito teto $v rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
echo FIM-AB-TETOS
