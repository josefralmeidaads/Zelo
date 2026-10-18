#!/usr/bin/env bash
# Bateria longa do ao vivo em rede móvel (13/10, noite): "como era" × "novo", com as 7 câmeras
# reais e a rede 4G de mentira (scripts/rede4g.mjs). Cada medida dura SEG segundos e começa 1 s
# depois de pedir o vídeo, para pegar também a abertura.
#   como era: câmeras HEVC em JPEG no econômico e o gateway sem olhar a distância
#             (ZELO_ECON_RECODIFICA=0 ZELO_LONGE_MS=0). A perda já é medida a cada 2,5 s: o "como
#             era" de verdade demorava mais para sugerir o econômico (duas medidas de 5 s).
#   novo:     o padrão de hoje.
# Mede, em cada rede: o painel em "Automático" e o painel com "Normal" escolhido à mão.
# Uso: bash scripts/bateria/ab-movel.sh [segundos=120] [portas=4907,4905,4901,4906,4902]
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/movel
SEG=${1:-120}
PORTAS=${2:-4907,4905,4901,4906,4902}
mkdir -p "$O"
rm -f "$O/longa.jsonl"
for v in era novo; do
  powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
  sleep 3
  if [ "$v" = era ]; then
    ZELO_ECON_RECODIFICA=0 ZELO_LONGE_MS=0 CENARIO=real7 DET=1,2,3,5,6 TETO=auto ZELO_DUAS_LENTES=6 node $B/pilha9.mjs > "$O/longa-$v.log" 2>&1 &
  else
    CENARIO=real7 DET=1,2,3,5,6 TETO=auto ZELO_DUAS_LENTES=6 node $B/pilha9.mjs > "$O/longa-$v.log" 2>&1 &
  fi
  for i in $(seq 1 90); do
    grep -q "PILHA9 NO AR\|PILHA9 RECUSADA" "$O/longa-$v.log" 2> /dev/null && break
    sleep 2
  done
  if ! grep -q "PILHA9 NO AR" "$O/longa-$v.log"; then
    echo "a pilha não subiu ($v)"
    continue
  fi
  node scripts/rede4g.mjs 4801 > "$O/rede.log" 2>&1 &
  sleep 15
  PID=$(cat $B/pilha9.pid)
  node scripts/medir4g.mjs "$v-automatico" --ack --auto --aquece=1 --cams=7 --portas="$PORTAS" --seg="$SEG" --pid="$PID" --saida="$O/longa.jsonl" > /dev/null 2>&1
  node scripts/medir4g.mjs "$v-normal-a-mao" --ack --cede --aquece=1 --cams=7 --portas=4907,4901 --seg="$SEG" --pid="$PID" --saida="$O/longa.jsonl" > /dev/null 2>&1
done
powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
echo FIM-AB-MOVEL
