#!/bin/bash
# A/B INTERCALADO do que mudou em 13/10, no mesmo código buildado, só por variável:
#   A = como era (resolução automática sem a regra das muitas câmeras, sem aviso de rede lenta,
#       sem sonda de caminho, rótulo de caminhão direto do modelo)
#   B = como ficou (padrões)
# Cada rodada sobe a pilha9 de dia, mede 9 câmeras no vídeo normal e no econômico sem limite
# de rede, e as câmeras fechadas, com CPU/GPU/RAM. Intercalar tira da conta o estado da
# máquina (a produção e o navegador do usuário estão rodando ao lado).
# Uso: scripts/bateria/ab-novo.sh [rodadas=3] [segundos=25]   -> saida/A.* e saida/B.*
cd "$(dirname "$0")/../.."
B=scripts/bateria; O=$B/saida; mkdir -p $O
N=${1:-3}; SEG=${2:-25}
rm -f $O/A.jsonl $O/B.jsonl $O/A.recursos.jsonl $O/B.recursos.jsonl $O/A.lat.txt $O/B.lat.txt
pgrep -f rede4g.mjs > /dev/null 2>&1 || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for r in $(seq 1 $N); do
  for v in A B; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
    sleep 2
    if [ $v = A ]; then
      ZELO_VIVO_MUITAS=0 ZELO_REDE_LENTA=0 ZELO_CAMINHO_SONDA=0 ZELO_PORTE=0 HORA=dia node $B/pilha9.mjs > $O/$v-$r.log 2>&1 &
    else
      HORA=dia node $B/pilha9.mjs > $O/$v-$r.log 2>&1 &
    fi
    i=0; until grep -q "PILHA9 NO AR" $O/$v-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 25
    PID=$(cat $B/pilha9.pid)
    for modo in jpeg h264; do
      (sleep 8; powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$v-dia-$modo\",/" >> $O/$v.recursos.jsonl) &
      node scripts/medir4g.mjs "$v-dia-$modo" --ack $([ $modo = h264 ] && echo --h264) --cams=9 --portas=4900 --seg=$SEG --pid=$PID --saida=$O/$v.jsonl > /dev/null 2>&1
      sleep 3
    done
    sleep 10
    powershell -NoProfile -File $B/recursos.ps1 $PID 5 3 | sed "s/^{/{\"rotulo\":\"$v-dia-fechado\",/" >> $O/$v.recursos.jsonl
    grep "^LAT" $O/$v-$r.log | sed "s/^/dia /" >> $O/$v.lat.txt
    echo "feito $v rodada $r $(date +%H:%M:%S)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-NOVO
