#!/bin/bash
# A/B intercalado de CPU do detector por fase (14/10), com o medidor de etapas (ZELO_PERFIL=20):
# 8 câmeras (real8), 6 detectando como na produção; fases de 60 s: ninguém assistindo, 8 ao vivo
# no PC (JPEG) e 8 no econômico (H.264). Resultado: scripts/bateria/cpu_fases.py <rótulo>.
# Uso (Git Bash, na raiz): scripts/bateria/ab-cpu.sh <rótulo> <VAR> "<valor A> <valor B>" [rodadas=2]
cd "$(dirname "$0")/../.."
ROT=$1; VAR=$2; VALS=$3; N=${4:-2}
B=scripts/bateria; O=$B/saida; mkdir -p $O
rm -f $O/$ROT.fases.txt
(echo > /dev/tcp/127.0.0.1/4900) 2>/dev/null || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for r in $(seq 1 $N); do
  for v in $VALS; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 2
    L=$O/$ROT-$v-$r.log
    env $VAR=$v ZELO_PERFIL=20 DVR_RTSP=1 RTSP_ATRASO_MS=60 ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=6 DET="1,2,3,4,5,6" \
      node $B/pilha9.mjs > $L 2>&1 &
    i=0; until grep -q "PILHA9 NO AR" $L 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 40
    echo "$v $r fechado $(date +%T)" >> $O/$ROT.fases.txt; sleep 62
    echo "$v $r jpeg $(date +%T)" >> $O/$ROT.fases.txt
    node scripts/medir4g.mjs x --ack --cams=8 --portas=4900 --seg=62 --aquece=3 > /dev/null 2>&1
    echo "$v $r h264 $(date +%T)" >> $O/$ROT.fases.txt
    node scripts/medir4g.mjs x --ack --h264 --cams=8 --portas=4900 --seg=62 --aquece=3 > /dev/null 2>&1
    echo "$v $r fim $(date +%T)" >> $O/$ROT.fases.txt
  done
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-CPU $ROT
