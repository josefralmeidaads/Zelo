#!/usr/bin/env bash
# Bateria pesada da rodada de 16/10 (docs/prompt-otimizacao.md), feita para rodar À NOITE: cada etapa
# disputa CPU, GPU e o limite de energia do notebook com a produção (às 12:35 de 16/10 a recodificação
# levou a inferência da produção de 24–77 para 104–423 ms). Espera a hora (HORA_INICIO, padrão 19) e
# roda em sequência; cada etapa grava em scripts/bateria/saida/noite/<etapa>.log. Nunca toca a produção
# (pilha 4801; recusa sozinha com pouca RAM).
#   1 som      A/B do teste de zonas e som: painel antigo (PAINEL_A) × atual
#   2 dvr15    A/B do DVR a 30 × 15 q/s (gravações recodificadas em gravacoes/dvr30 e dvr15), parado e ao vivo
#   3 lote     Garagem: 2 inferências de lote 1 × 1 de lote 2 (CPU, relógio, RAM)
#   4 caixa    caixa atrasada nas gravações dos canais 1 e 2 de 16/10 (hoje × deslocada)
#   5 celular  ao vivo pela rede móvel de mentira (perfis 4907,4905,4901,4906,4902), 8 câmeras
#   6 e2e      zonas-todas, licença (ponta a ponta e painel), abertura no PC
#   7 longa    2 h de carga com 8 câmeras e 6 detectando; quedas de câmera no meio; RAM a cada 5 min
#   8 fumaca   fumaça completa no fim
# Uso: bash scripts/bateria/noite.sh [etapas=som,dvr15,lote,caixa,celular,e2e,longa,fumaca]
#      HORA_INICIO=0 roda já. PAINEL_A=<pasta do painel antigo> para a etapa som.
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/noite
mkdir -p "$O"
ETAPAS=",${1:-som,dvr15,lote,caixa,celular,e2e,longa,fumaca},"
HORA_INICIO=${HORA_INICIO:-19}
G=apps/detector/gravacoes
PY=apps/detector/.venv/Scripts/python.exe
quer() { [[ "$ETAPAS" == *",$1,"* ]]; }
hora() { date +%T; }
mata() { powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1; sleep 3; }
# sobe_pilha <log> [VAR=valor ...]: sobe a pilha 4801 e espera "no ar" (+ 20 s de aquecimento)
sobe_pilha() {
  local log=$1; shift
  mata
  env "$@" node $B/pilha9.mjs > "$log" 2>&1 &
  for _ in $(seq 1 90); do
    grep -q "PILHA9 NO AR\|PILHA9 RECUSADA" "$log" 2> /dev/null && break
    sleep 2
  done
  if grep -q "PILHA9 RECUSADA" "$log"; then echo "PILHA RECUSADA: $(grep RECUSADA "$log")"; return 1; fi
  sleep 20
}

while [ "$(date +%H)" -lt "$HORA_INICIO" ]; do sleep 60; done
echo "== início $(hora)"

if quer som; then
  echo "== som $(hora)"
  for l in A B B A; do
    if [ "$l" = A ]; then P=${PAINEL_A:?PAINEL_A}; else P=$PWD/apps/panel/dist; fi
    sobe_pilha "$O/som-pilha-$l.log" HORA=dia ZELO_PAINEL_DIR="$P" || continue
    echo "-- $l $(hora)"
    node scripts/e2e/zonas-som.mjs --log="$O/som-pilha-$l.log" 2>&1 | grep -E "o som sai no toque|FALHOU|passaram"
  done > "$O/som.log" 2>&1
  mata
fi

if quer dvr15; then
  echo "== dvr15 $(hora)"
  rm -f $B/saida/ab-dvr15.jsonl $B/saida/ab-dvr15-vivo.jsonl
  node $B/ab-dvr15.mjs --a30 "$PWD/$G/dvr30" --a15 "$PWD/$G/dvr15" --rodadas 4 > "$O/dvr15.log" 2>&1
  node $B/ab-dvr15.mjs --a30 "$PWD/$G/dvr30" --a15 "$PWD/$G/dvr15" --rodadas 2 --vivo > "$O/dvr15-vivo.log" 2>&1
  mata
fi

if quer lote; then
  echo "== lote $(hora)"
  (cd apps/detector && .venv/Scripts/python.exe -I ../../$B/bench_lote.py) > "$O/lote.log" 2>&1
fi

if quer caixa; then
  echo "== caixa $(hora)"
  for c in 1 2; do
    f=$(ls $G/canal$c-20261016-*.mkv | head -1)
    (cd apps/detector && .venv/Scripts/python.exe -I ../../$B/avalia_caixa_atrasada.py "../../$f" --min 20 --lat 40,120,300)
  done > "$O/caixa.log" 2>&1
fi

if quer celular; then
  echo "== celular $(hora)"
  if sobe_pilha "$O/celular-pilha.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6; then
    node scripts/rede4g.mjs 4801 > "$O/celular-rede.log" 2>&1 &
    sleep 3
    GW=$(cat $B/pilha9.pid)
    for v in 1 2; do
      node scripts/medir4g.mjs "auto-$v" --ack --auto --cams=8 --portas=4907,4905,4901,4906,4902 --seg=60 --pid="$GW" --saida="$O/celular.jsonl"
      node scripts/medir4g.mjs "econ-$v" --ack --h264 --cams=8 --portas=4907,4905,4901,4906,4902 --seg=60 --pid="$GW" --saida="$O/celular.jsonl"
    done > "$O/celular.log" 2>&1
  fi
  mata
fi

if quer e2e; then
  echo "== e2e $(hora)"
  {
    if sobe_pilha "$O/e2e-pilha.log" DVR_RTSP=1 RTSP_ATRASO_MS=60 ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=6 DET=1,2,3,5,6,7; then
      node scripts/e2e/zonas-todas.mjs --seg=180 --log="$O/e2e-pilha.log" 2>&1 | tail -15
    fi
    mata
    node $B/licenca-ponta.mjs 2>&1 | tail -5
    CHROMIUM="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" node scripts/e2e/licenca-painel.mjs 2>&1 | tail -5
    CHROMIUM="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" node scripts/e2e/abertura-pc.mjs 2>&1 | tail -8
  } > "$O/e2e.log" 2>&1
fi

if quer longa; then
  echo "== longa $(hora)"
  if sobe_pilha "$O/longa-pilha.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6; then
    GW=$(cat $B/pilha9.pid)
    : > "$O/longa.jsonl"
    for i in $(seq 1 24); do # 24 × 5 min = 2 h
      echo "{\"volta\":$i,\"hora\":\"$(hora)\",\"recursos\":$(powershell -NoProfile -File $B/cpu-proc.ps1 "$GW" 30)}" >> "$O/longa.jsonl"
      if [ $((i % 2)) = 1 ]; then # a cada 10 min, 60 s assistindo às 8 como um painel
        node --experimental-transform-types --no-warnings $B/fluidez.mjs "longa-$i" --porta=4801 --seg=60 --saida="$O/longa-fluidez.jsonl" > /dev/null 2>&1
      fi
      if [ "$i" = 12 ]; then # no meio: a câmera RTSP de mentira cai e volta (4, 7 e 12 s)
        node $B/quedas9.mjs 4,7,12 "$O/longa-quedas.jsonl" > "$O/longa-quedas.log" 2>&1
      fi
      # o pid é do Windows: o kill do Git Bash não o enxerga
      powershell -NoProfile -Command "Get-Process -Id $GW" > /dev/null 2>&1 || { echo "gateway da pilha caiu na volta $i"; break; }
      sleep 150
    done
  fi
  mata
fi

if quer fumaca; then
  echo "== fumaca $(hora)"
  node scripts/fumaca.mjs --completa > "$O/fumaca.log" 2>&1
  tail -2 "$O/fumaca.log"
fi
echo "== fim $(hora)"
