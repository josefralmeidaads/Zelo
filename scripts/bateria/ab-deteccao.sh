#!/bin/bash
# A/B intercalado da detecção numa thread própria (ZELO_DETECCAO_A_PARTE, 15/10): as 8 câmeras do
# cliente (CENARIO=real8), as mesmas 6 detectando que na produção (1–6, Garagem por lente), ao vivo
# das 8 em JPEG e depois em H.264. Mede fluidez câmera a câmera (fluidez.mjs), CPU/RAM do detector e
# do gateway (cpu-proc.ps1) e GPU/RAM da máquina (recursos.ps1).
# Uso: scripts/bateria/ab-deteccao.sh [rodadas=2] [segundos=30]
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=medicoes/etapa-final; mkdir -p $O
N=${1:-2}; SEG=${2:-30}
for r in $(seq 1 $N); do
  for v in 0 1; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 3
    ZELO_DETECCAO_A_PARTE=$v ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=6 DET="1,2,3,4,5,6" node $B/pilha9.mjs > $O/ab-det-$v-$r.log 2>&1 &
    i=0; until grep -q "PILHA9 NO AR\|RECUSADA" $O/ab-det-$v-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    grep -q RECUSADA $O/ab-det-$v-$r.log && { echo "recusada (RAM)"; exit 1; }
    sleep 25
    PID=$(cat $B/pilha9.pid)
    (sleep 4; powershell -NoProfile -File $B/cpu-proc.ps1 $PID $((SEG-8)) | sed "s/^{/{\"rotulo\":\"det$v-jpeg-r$r\",/" >> $O/ab-det.recursos.jsonl) &
    (sleep 6; powershell -NoProfile -File $B/recursos.ps1 $PID 4 3 | sed "s/^{/{\"rotulo\":\"det$v-jpeg-r$r\",/" >> $O/ab-det.maquina.jsonl) &
    node --experimental-transform-types --no-warnings $B/fluidez.mjs "det$v-jpeg-r$r" --porta=4801 --seg=$SEG --saida=$O/ab-det.jsonl > /dev/null
    sleep 3
    (sleep 4; powershell -NoProfile -File $B/cpu-proc.ps1 $PID $((SEG-8)) | sed "s/^{/{\"rotulo\":\"det$v-h264-r$r\",/" >> $O/ab-det.recursos.jsonl) &
    node --experimental-transform-types --no-warnings $B/fluidez.mjs "det$v-h264-r$r" --porta=4801 --h264 --seg=$SEG --saida=$O/ab-det.jsonl > /dev/null
    sleep 3
    grep "^LAT" $O/ab-det-$v-$r.log | sed "s/^/det$v r$r /" >> $O/ab-det.lat.txt
    echo "feito det=$v rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-DETECCAO
