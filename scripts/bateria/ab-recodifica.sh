#!/usr/bin/env bash
# A/B intercalado da recodificação H.264 das câmeras HEVC no ao vivo econômico (13/10, noite):
# ZELO_ECON_RECODIFICA=0 (JPEG a 10 quadros/s, como era) × 1 (H.264, recodifica.py).
# Cada rodada sobe a pilha de teste do zero com as 7 câmeras reais e mede o MESMO trecho das
# gravações (elas recomeçam a cada subida): CPU do detector e do gateway, quadros/s, Mbps.
# Uso: bash scripts/bateria/ab-recodifica.sh [rodadas=2] [segundos=60]
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/movel
N=${1:-2}
SEG=${2:-60}
mkdir -p "$O"
rm -f "$O/ab-recod.jsonl"
for r in $(seq 1 "$N"); do
  for v in 0 1; do
    powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
    sleep 3
    ZELO_ECON_RECODIFICA=$v CENARIO=real7 DET=1,2,3,5,6 TETO=auto ZELO_DUAS_LENTES=6 node $B/pilha9.mjs > "$O/ab-recod-$v-$r.log" 2>&1 &
    for i in $(seq 1 90); do
      grep -q "PILHA9 NO AR\|PILHA9 RECUSADA" "$O/ab-recod-$v-$r.log" 2> /dev/null && break
      sleep 2
    done
    if ! grep -q "PILHA9 NO AR" "$O/ab-recod-$v-$r.log"; then
      echo "a pilha não subiu (recodifica=$v, rodada $r)"
      continue
    fi
    sleep 15 # câmeras abertas e modelo no lugar: daqui em diante o trecho medido é sempre o mesmo
    node scripts/medir4g.mjs "recodifica=$v" --ack --h264 --cams=7 --portas=4801 --seg="$SEG" --pid="$(cat $B/pilha9.pid)" --saida="$O/ab-recod.jsonl" > /dev/null 2>&1
  done
done
powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
node -e "
const fs=require('fs');
const rs=fs.readFileSync('$O/ab-recod.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l));
const med=v=>[...v].sort((a,b)=>a-b)[v.length>>1];
for(const r of rs) console.log(r.rotulo.padEnd(14),'detector',String(r.detector_cpu).padStart(6),'% gateway',String(r.gateway_cpu).padStart(5),'%  q/s',r.quadros_s_por_camera,'pior câmera',r.pior_camera_q_s,' Mbps',r.mbps,' inferência',r.inferencia_ms_mediana,'ms');
for(const v of ['recodifica=0','recodifica=1']){const g=rs.filter(r=>r.rotulo===v);if(g.length)console.log('MEDIANA',v.padEnd(13),'detector',med(g.map(r=>r.detector_cpu)),'% gateway',med(g.map(r=>r.gateway_cpu)),'%  Mbps',med(g.map(r=>r.mbps)),' q/s',med(g.map(r=>r.quadros_s_por_camera)));}
"
echo FIM-AB-RECOD
