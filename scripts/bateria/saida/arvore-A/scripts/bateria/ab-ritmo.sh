#!/usr/bin/env bash
# A/B INTERCALADO do custo do ritmo rápido (17/10) na pilha 4801: canais 1 e 2 detectando as gravações de
# 16/10 (trânsito de verdade, a mesma cena nos dois lados: cada rodada começa no início do arquivo), nada
# ao vivo. Mede a CPU e a RAM do detector e do gateway (cpu-proc.ps1) e, ao mesmo tempo, a GPU do detector, a CPU
# da máquina e a RAM livre (recursos.ps1). DET=1,2,3,5,6,8 põe as outras câmeras detectando (gravações da pilha),
# para ver se um ritmo maior nos canais 1 e 2 pesa nas outras.
# Uso (raiz): A="ZELO_DETECT_RAPIDO=1,2" B="ZELO_DETECT_RAPIDO=1,2 ZELO_RAPIDO_V_CHEIO=0.5" \
#             [DET=1,2] bash scripts/bateria/ab-ritmo.sh [segundos=300] [ordem=ABBA]
set -u
cd "$(dirname "$0")/../.."
B_=scripts/bateria
SEG=${1:-300}
ORDEM=${2:-ABBA}
G=$PWD/apps/detector/gravacoes
O=$B_/saida/ab-ritmo.jsonl
for ((k = 0; k < ${#ORDEM}; k++)); do
  lado=${ORDEM:k:1}
  if [ "$lado" = A ]; then VARS=$A; else VARS=$B; fi
  powershell -NoProfile -File $B_/mata9.ps1 > /dev/null 2>&1; sleep 3
  log=$B_/saida/ab-ritmo-pilha.log
  # shellcheck disable=SC2086
  env CENARIO=real8 DET="${DET:-1,2}" TETO=6 ZELO_MOVIMENTO=1 PILHA_ARQUIVO_1="$G/canal1-20261016-1227.mkv" \
    PILHA_ARQUIVO_2="$G/canal2-20261016-1227.mkv" $VARS node $B_/pilha9.mjs > $log 2>&1 &
  for _ in $(seq 1 90); do grep -q "PILHA9 NO AR\|PILHA9 RECUSADA" $log 2> /dev/null && break; sleep 2; done
  if grep -q RECUSADA $log; then echo "RECUSADA: $(grep RECUSADA $log)"; continue; fi
  GW=$(cat $B_/pilha9.pid)
  rec=$B_/saida/ab-ritmo-rec.tmp
  powershell -NoProfile -File $B_/recursos.ps1 $GW $((SEG / 6)) 5 > $rec 2>&1 &
  rp=$!
  r=$(powershell -NoProfile -File $B_/cpu-proc.ps1 $GW $SEG)
  wait $rp  # só o medidor: a pilha também roda em segundo plano
  echo "{\"lado\":\"$lado\",\"vars\":\"$VARS\",\"det\":\"${DET:-1,2}\",\"rodada\":$k,\"hora\":\"$(date +%T)\",\"r\":$r,\"rec\":$(tail -1 $rec)}" | tee -a $O
done
powershell -NoProfile -File $B_/mata9.ps1 > /dev/null 2>&1
