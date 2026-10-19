#!/usr/bin/env bash
# Bateria da rodada build_final (18/10). Feita para rodar À NOITE: cada etapa disputa CPU, GPU e o
# limite de energia do notebook com a produção. Espera a hora (HORA_INICIO, padrão 19) e roda em
# sequência; cada etapa grava em scripts/bateria/saida/build-final/<etapa>.log.
# Nunca toca a produção (pilha 4801), salvo as etapas marcadas "só lê".
#
#   1 quadro    A/B INTERCALADO (A·B·B·A) do "último quadro" no ECONÔMICO, num navegador de
#               verdade (Edge, WebCodecs) contra a pilha: painel A = antes, B = agora.
#   2 escolher  ganho real da vista "Escolher": 8 câmeras ao vivo × 3 (CPU, GPU, RAM, rede)
#   3 grava10   10 minutos de gravação de cada câmera (produção, só lê). A Chácara (5) é a última
#               da fila (ver GRAVA_CAMS abaixo).
#   4 deteccao  falsos positivos e 26s × 26n nas gravações da etapa 3 (recortes para olhar)
#   5 celular   rede móvel de mentira (4G/5G), 8 câmeras, normal × econômico, painel A × B
#   5b preset   A/B do preset do x264 do econômico (CPU do detector × bytes): veryfast × ultrafast
#   5c lote     Garagem: 2 inferências de lote 1 × 1 de lote 2 (CPU, relógio, RAM) — decisão do dono
#   6 quedas    queda e volta de câmera (4, 7 e 12 s)
#   7 push      atraso do push com a conexão quente (push falso, nunca o celular do usuário)
#   8 e2e       zonas-todas, licença (ponta a ponta e painel), abertura no PC
#   9 longa     2 h de carga com 8 câmeras e 6 detectando; RAM a cada 5 min (vazamento)
#  10 fumaca    fumaça completa no fim
#
# Uso: bash scripts/bateria/build-final.sh [etapas=quadro,escolher,grava10,deteccao,celular,quedas,push,e2e,longa,fumaca]
#      HORA_INICIO=0 roda já.
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/build-final
mkdir -p "$O"
ETAPAS=",${1:-quadro,escolher,celular,preset,lote,quedas,push,grava10,deteccao,e2e,longa,fumaca},"
HORA_INICIO=${HORA_INICIO:-19}
G=apps/detector/gravacoes
PY=apps/detector/.venv/Scripts/python.exe
PAINEL_A=$PWD/$B/saida/painel-A
PAINEL_B=$PWD/$B/saida/painel-B
# A Chácara (5) vai por ÚLTIMO: o CLAUDE.md pede não gravá-la com o cliente usando, e a gravação
# cai perto da meia-noite. O dono liberou em 18/10; GRAVA_CAMS tira, se precisar.
GRAVA_CAMS=${GRAVA_CAMS:-1 2 3 4 6 7 8 5}
EDGE=${EDGE:-C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}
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

# ── 1. último quadro no econômico (A/B intercalado, navegador de verdade) ──────────────────
# O medidor comum (fluidez.mjs) SIMULA a pintura pelo compasso: não decodifica H.264 e não
# segura VideoFrame nenhum, então não enxergaria esta mudança. Aqui é o Edge de verdade, no
# modo econômico, contra a pilha — que serve H.264 real (DVR repassado + HEVC recodificado).
if quer quadro; then
  echo "== quadro $(hora)"
  : > "$O/quadro.jsonl"
  for l in A B B A; do
    [ "$l" = A ] && P=$PAINEL_A || P=$PAINEL_B
    if sobe_pilha "$O/quadro-pilha-$l.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6 ZELO_PAINEL_DIR="$P"; then
      # a saída é "PAINEL {json}": o prefixo sai aqui, senão o arquivo .jsonl fica vazio
      CHROMIUM="$EDGE" node scripts/e2e/painel-cpu.mjs --externo http://127.0.0.1:4801 --econ \
        --rodadas 2 --s 45 --aquece 10 --rotulo "quadro-$l" 2>&1 | tee -a "$O/quadro.log" \
        | sed -n 's/^PAINEL //p' >> "$O/quadro.jsonl"
    fi
  done
  mata
fi

# ── 2. vista "Escolher": 8 câmeras ao vivo × 3 ─────────────────────────────────────────────
# O painel que escolhe 3 manda 3 no `assistir`; o gateway só envia essas e o detector só abre o
# ao vivo dessas. Aqui o medidor entra como painel, uma vez com 8 e outra com 3, intercalado.
if quer escolher; then
  echo "== escolher $(hora)"
  : > "$O/escolher.jsonl"; : > "$O/escolher.recursos.jsonl"
  if sobe_pilha "$O/escolher-pilha.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6; then
    GW=$(cat $B/pilha9.pid)
    for r in 1 2; do
      for cfg in "8:1,2,3,4,5,6,7,8" "3:1,2,5" "3:1,2,5" "8:1,2,3,4,5,6,7,8"; do
        n=${cfg%%:*}; cams=${cfg##*:}
        for modo in jpeg h264; do
          rot="$n-$modo-$r"
          (sleep 5; powershell -NoProfile -File $B/recursos.ps1 "$GW" 5 4 | sed "s/^{/{\"rotulo\":\"$rot\",/" >> "$O/escolher.recursos.jsonl") &
          rec=$!
          node --experimental-transform-types --no-warnings $B/fluidez.mjs "$rot" --porta=4801 \
            --cams="$cams" --seg=35 $([ $modo = h264 ] && echo --h264) --saida="$O/escolher.jsonl" > /dev/null 2>&1
          wait "$rec" # só o medidor de recursos: um `wait` pelado esperaria a própria pilha
        done
      done
    done
  fi > "$O/escolher.log" 2>&1
  mata
fi

# ── 3. 10 minutos de gravação de cada câmera (produção, só lê) ─────────────────────────────
if quer grava10; then
  echo "== grava10 $(hora)"
  # A lista do que foi gravado sai daqui, não de `ls *-$(date)-*`: a etapa começa às 23h e
  # atravessa a meia-noite, e em 19/10 isso fez a etapa `deteccao` perder os canais 1, 2 e 3
  # (gravados no dia 18) e analisar só o canal 4 em diante.
  : > "$O/grava10.lista"
  {
    for c in $GRAVA_CAMS; do
      echo "-- canal $c $(hora)"
      (cd apps/detector && .venv/Scripts/python.exe -I -m zelo_detector.gravar "$c" 10)
      f=$(ls -t $G/canal$c-*.mkv 2> /dev/null | head -1)
      [ -n "$f" ] && echo "$c $f" >> "$O/grava10.lista"
    done
  } > "$O/grava10.log" 2>&1
  (cd "$(dirname "$G")" && ls -l "$(basename "$G")"/*.mkv) >> "$O/grava10.log" 2>&1
fi

# ── 4. detecção nas gravações de hoje: falsos positivos, 26s × 26n ─────────────────────────
if quer deteccao; then
  echo "== deteccao $(hora)"
  args=""
  # A Garagem (6) tem duas lentes numa imagem só: o sufixo é `:lentes`, que é o que o
  # avalia_deteccao.py entende (com `:2` ele tentava abrir um arquivo com `:2` no nome).
  if [ -s "$O/grava10.lista" ]; then
    while read -r c f; do
      [ -n "$f" ] && args="$args canal$c=../../$f$([ "$c" = 6 ] && echo ':lentes')"
    done < "$O/grava10.lista"
  else
    for c in $GRAVA_CAMS; do
      f=$(ls -t $G/canal$c-*.mkv 2> /dev/null | head -1)
      [ -n "$f" ] && args="$args canal$c=../../$f$([ "$c" = 6 ] && echo ':lentes')"
    done
  fi
  if [ -n "$args" ]; then
    (cd apps/detector && .venv/Scripts/python.exe -I ../../$B/avalia_deteccao.py "../../$O/deteccao" $args) \
      > "$O/deteccao.log" 2>&1
  else
    echo "sem gravações de hoje: rode a etapa grava10 antes" > "$O/deteccao.log"
  fi
fi

# ── 5. celular em rede móvel de mentira, painel A × B ──────────────────────────────────────
if quer celular; then
  echo "== celular $(hora)"
  : > "$O/celular.jsonl"
  for l in A B B A; do
    [ "$l" = A ] && P=$PAINEL_A || P=$PAINEL_B
    if sobe_pilha "$O/celular-pilha-$l.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6 ZELO_PAINEL_DIR="$P"; then
      # A rede de mentira sobe a cada rodada: o `mata` de `sobe_pilha` chama mata9.ps1 -Rede, que
      # a derruba junto. (Não usar `pgrep` para conferir: não existe neste Git Bash.)
      node scripts/rede4g.mjs 4801 >> "$O/celular-rede.log" 2>&1 &
      sleep 3
      GW=$(cat $B/pilha9.pid)
      node scripts/medir4g.mjs "auto-$l" --ack --auto --cams=8 --portas=4907,4905,4901,4906,4902 --seg=60 --pid="$GW" --saida="$O/celular.jsonl"
      node scripts/medir4g.mjs "econ-$l" --ack --h264 --cams=8 --portas=4907,4905,4901,4906,4902 --seg=60 --pid="$GW" --saida="$O/celular.jsonl"
    fi
  done > "$O/celular.log" 2>&1
  mata
fi

# ── 5b. preset do x264 do econômico: CPU do detector × bytes ───────────────────────────────
# O econômico custa +33,6 pontos de um núcleo no detector (linha de base de hoje) por recodificar
# as três câmeras HEVC. Preset mais rápido = menos CPU e mais bytes; aqui se vê a troca.
# PRESETS="veryfast ultrafast superfast" muda a lista.
if quer preset; then
  echo "== preset $(hora)"
  : > "$O/preset.jsonl"; : > "$O/preset.recursos.jsonl"
  for p in ${PRESETS:-veryfast ultrafast ultrafast veryfast}; do
    if sobe_pilha "$O/preset-pilha-$p.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6 ZELO_ECON_PRESET="$p"; then
      GW=$(cat $B/pilha9.pid)
      (sleep 6; powershell -NoProfile -File $B/recursos.ps1 "$GW" 5 6 | sed "s/^{/{\"rotulo\":\"$p\",/" >> "$O/preset.recursos.jsonl") &
      rec=$!
      node --experimental-transform-types --no-warnings $B/fluidez.mjs "$p" --porta=4801 --seg=45 --h264 --saida="$O/preset.jsonl" > /dev/null 2>&1
      wait "$rec" # só o medidor de recursos: um `wait` pelado esperaria a própria pilha
    fi
  done > "$O/preset.log" 2>&1
  mata
fi

# ── 5c. lote 2 na Garagem (decisão do dono: CPU contra RAM) ────────────────────────────────
if quer lote; then
  echo "== lote $(hora)"
  (cd apps/detector && .venv/Scripts/python.exe -I ../../$B/bench_lote.py) > "$O/lote.log" 2>&1
fi

# ── 6. queda e volta de câmera ─────────────────────────────────────────────────────────────
if quer quedas; then
  echo "== quedas $(hora)"
  if sobe_pilha "$O/quedas-pilha.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto DVR_RTSP=1; then
    node $B/quedas9.mjs 4,7,12 "$O/quedas.jsonl" > "$O/quedas.log" 2>&1
  fi
  mata
fi

# ── 7. push com a conexão quente (push falso: nunca o celular do usuário) ──────────────────
if quer push; then
  echo "== push $(hora)"
  node $B/ab-push-quente.mjs > "$O/push.log" 2>&1
fi

# ── 8. ponta a ponta ───────────────────────────────────────────────────────────────────────
if quer e2e; then
  echo "== e2e $(hora)"
  {
    if sobe_pilha "$O/e2e-pilha.log" DVR_RTSP=1 RTSP_ATRASO_MS=60 ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=6 DET=1,2,3,5,6,7; then
      node scripts/e2e/zonas-todas.mjs --seg=180 --log="$O/e2e-pilha.log" 2>&1 | tail -15
    fi
    mata
    node $B/licenca-ponta.mjs 2>&1 | tail -5
    CHROMIUM="$EDGE" node scripts/e2e/licenca-painel.mjs 2>&1 | tail -5
    CHROMIUM="$EDGE" node scripts/e2e/abertura-pc.mjs 2>&1 | tail -8
  } > "$O/e2e.log" 2>&1
fi

# ── 9. 2 h de carga (vazamento de RAM) ─────────────────────────────────────────────────────
if quer longa; then
  echo "== longa $(hora)"
  if sobe_pilha "$O/longa-pilha.log" CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6; then
    GW=$(cat $B/pilha9.pid)
    : > "$O/longa.jsonl"
    for i in $(seq 1 24); do
      echo "{\"volta\":$i,\"hora\":\"$(hora)\",\"recursos\":$(powershell -NoProfile -File $B/cpu-proc.ps1 "$GW" 30)}" >> "$O/longa.jsonl"
      if [ $((i % 2)) = 1 ]; then
        node --experimental-transform-types --no-warnings $B/fluidez.mjs "longa-$i" --porta=4801 --seg=60 --h264 --saida="$O/longa-fluidez.jsonl" > /dev/null 2>&1
      fi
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
