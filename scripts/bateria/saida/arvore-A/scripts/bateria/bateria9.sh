#!/bin/bash
# Bateria das 9 câmeras ao vivo (4 detectando, com avisos e zonas): de dia e de noite, 5 redes
# (sem limite, 5G, 4G bom, médio e ruim), ao vivo normal (JPEG) e econômico (H.264).
# Para cada hora: sobe a pilha9, mede, anota recursos (CPU, GPU, RAM) e o atraso dos avisos
# (linhas LAT do push falso), derruba. Resultados em scripts/bateria/saida/<rótulo>.*
# Uso (Git Bash, na raiz): scripts/bateria/bateria9.sh <rótulo> [segundos por medida=30] [horas="dia noite"]
# Variáveis repassadas à pilha: FPS_MODO, RES_MODO, MODO, CAMS e qualquer ZELO_* (A/B por .env).
cd "$(dirname "$0")/../.."
ROT=${1:-medida}; SEG=${2:-30}; HORAS=${3:-"dia noite"}
B=scripts/bateria; O=$B/saida; mkdir -p $O
CAMS=${CAMS:-9}
pgrep -f rede4g.mjs > /dev/null 2>&1 || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for hora in $HORAS; do
  powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
  sleep 2
  HORA=$hora node $B/pilha9.mjs > $O/$ROT-$hora.log 2>&1 &
  i=0; until grep -q "PILHA9 NO AR" $O/$ROT-$hora.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
  sleep 25
  PID=$(cat $B/pilha9.pid)
  (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-$hora-jpeg\",/" >> $O/$ROT.recursos.jsonl) &
  node scripts/medir4g.mjs "$ROT-$hora-jpeg" --ack --cams=$CAMS --portas=4900,4904,4901,4902,4903 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
  (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-$hora-h264\",/" >> $O/$ROT.recursos.jsonl) &
  node scripts/medir4g.mjs "$ROT-$hora-h264" --ack --h264 --cams=$CAMS --portas=4900,4904,4901,4902,4903 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
  # painel em "Automático" no PC ligado por rede lenta: começa em JPEG e passa ao econômico
  # quando o gateway avisa (mede depois de 25 s, já adaptado)
  node scripts/medir4g.mjs "$ROT-$hora-auto" --ack --auto --aquece=25 --cams=$CAMS --portas=4901,4902 --seg=$SEG --pid=$PID --saida=$O/$ROT.jsonl > /dev/null 2>&1
  # só as câmeras fechadas (ninguém assiste): o custo de fundo das 4 detecções
  sleep 12
  powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$ROT-$hora-fechado\",/" >> $O/$ROT.recursos.jsonl
  grep "^LAT" $O/$ROT-$hora.log | sed "s/^/$hora /" >> $O/$ROT.lat.txt
  echo "feito $ROT $hora $(date +%H:%M:%S)"
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-BATERIA9 $ROT
