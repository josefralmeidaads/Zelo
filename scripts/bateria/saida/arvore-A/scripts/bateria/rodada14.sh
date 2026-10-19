#!/bin/bash
# Bateria da rodada de 14/10 com as 8 câmeras do cliente (CENARIO=real8; real7 = sem a 8), 1–3 detectando, Garagem por
# lente, zonas e avisos com push falso) e os canais do DVR por RTSP com a ida e volta do Tailscale
# (60 ms): tempo para abrir o ao vivo (uma câmera fria e "Todas ao vivo", normal no PC e econômico
# no 4G), quadros/s, pior segundo e atraso em PC/5G/4G (normal e econômico), CPU/GPU/RAM e atraso
# dos avisos. Resultados em scripts/bateria/saida/<rótulo>.*
# Uso (Git Bash, na raiz): scripts/bateria/rodada14.sh <rótulo> [segundos por medida=25]
# A/B só de .env: ZELO_X=1 scripts/bateria/rodada14.sh rotulo (a pilha herda o ambiente).
cd "$(dirname "$0")/../.."
ROT=${1:-r14}; SEG=${2:-25}
CEN=${CENARIO:-real8}; NC=$([ "$CEN" = real8 ] && echo 8 || echo 7)  # real8 = as 8 câmeras do cliente (14/10)
B=scripts/bateria; O=$B/saida; mkdir -p $O
(echo > /dev/tcp/127.0.0.1/4900) 2>/dev/null || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)  # a rede lenta de mentira já no ar?
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 2
# Detectando: os canais 1–3 (padrão; são os que a ponte do ao vivo usa). DET="1,2,3,5,6,7" TETO=6
# mede o cenário cheio, mas disputa mais a GPU com a produção (em 13/10, medições pesadas ao lado
# fizeram o teto automático da produção pausar câmeras do usuário).
DVR_RTSP=1 RTSP_ATRASO_MS=${RTSP_ATRASO_MS:-60} ZELO_DUAS_LENTES=6 CENARIO=$CEN TETO=${TETO:-4} DET="${DET:-1,2,3}" \
  node $B/pilha9.mjs > $O/$ROT.log 2>&1 &
i=0; until grep -q "PILHA9 NO AR" $O/$ROT.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
grep -q "PILHA9 NO AR" $O/$ROT.log || { echo "PILHA NAO SUBIU $ROT"; exit 1; }
sleep 30
PID=$(cat $B/pilha9.pid)
node $B/abrir.mjs "$ROT-abrir-pc" --porta=4801 --cams=$NC --rodadas=2 --espera=10 --saida=$O/$ROT.abrir.jsonl > /dev/null 2>&1
node $B/abrir.mjs "$ROT-abrir-4g" --porta=4901 --cams=$NC --rodadas=2 --espera=10 --h264 --saida=$O/$ROT.abrir.jsonl > /dev/null 2>&1
(sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-jpeg\",/" >> $O/$ROT.recursos.jsonl) &
node scripts/medir4g.mjs "$ROT-jpeg" --ack --cams=$NC --portas=4900,4904,4901 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
(sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-h264\",/" >> $O/$ROT.recursos.jsonl) &
node scripts/medir4g.mjs "$ROT-h264" --ack --h264 --cams=$NC --portas=4900,4901,4902 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
# o celular com "Normal" escolhido à mão na rede estreita: cede ao econômico pela perda
node scripts/medir4g.mjs "$ROT-cede" --ack --cede --aquece=10 --cams=$NC --portas=4907 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
sleep 12
powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-fechado\",/" >> $O/$ROT.recursos.jsonl
grep "^LAT" $O/$ROT.log >> $O/$ROT.lat.txt
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo "FIM-RODADA14 $ROT $(date +%H:%M:%S)"
