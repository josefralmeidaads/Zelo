#!/usr/bin/env bash
# De onde vem o buraco do ao vivo econômico em 4G de banda média (19/10).
#
# O medidor (`medir4g.mjs`) agora anota a HORA de cada buraco, e o gateway, com
# ZELO_FLUXO_DEBUG=1, anota por segundo e por câmera quanto tempo ela ficou no escuro esperando
# quadro-chave e quantos quadros (comuns e chave) o controle de atraso recusou. Este script roda
# os dois juntos na pilha 4801 e deixa os dois arquivos prontos para casar no tempo.
#
# A pergunta: o buraco coincide com quadro-chave recusado? Se sim, a armadilha do `fluxo.ts` é a
# causa e o resgate guardado em medicoes/2026-10-18_resgate-chave/ é a correção. Se não, o buraco
# nasce em outro lugar e é lá que se mexe.
#
# NUNCA na produção: tudo na pilha 4801.
# Uso: bash scripts/bateria/buraco-4g.sh [rótulo=hoje] [portas=4906,4902]
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/buraco-4g
mkdir -p "$O"
ROTULO=${1:-hoje}
PORTAS=${2:-4906,4902}
SEG=${SEG:-60}
ESPIA="$PWD/$O/espia-$ROTULO.jsonl"

powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
sleep 3
: > "$ESPIA"
: > "$O/medida-$ROTULO.jsonl"

env CENARIO=real8 DET=1,2,3,5,6,7 TETO=auto ZELO_DUAS_LENTES=6 \
  ZELO_FLUXO_DEBUG=1 ZELO_FLUXO_DEBUG_SAIDA="$ESPIA" \
  node $B/pilha9.mjs > "$O/pilha-$ROTULO.log" 2>&1 &
for _ in $(seq 1 90); do
  grep -q "PILHA9 NO AR\|PILHA9 RECUSADA" "$O/pilha-$ROTULO.log" 2> /dev/null && break
  sleep 2
done
if grep -q "PILHA9 RECUSADA" "$O/pilha-$ROTULO.log"; then
  echo "PILHA RECUSADA: $(grep RECUSADA "$O/pilha-$ROTULO.log")"
  exit 1
fi
grep -q "\[espia\] ligado" "$O/pilha-$ROTULO.log" || echo "AVISO: o espião não ligou — confira ZELO_FLUXO_DEBUG"
sleep 20

# A rede de mentira sobe depois da pilha e cai junto com ela no próximo `mata9.ps1 -Rede`.
# ZELO_REDE_SEMENTE: a MESMA rede nos dois lados do A/B (ver rede4g.mjs).
env ZELO_REDE_SEMENTE="${SEMENTE:-0}" node scripts/rede4g.mjs 4801 > "$O/rede-$ROTULO.log" 2>&1 &
sleep 3
GW=$(cat $B/pilha9.pid)

node scripts/medir4g.mjs "econ-$ROTULO" --ack --h264 --cams=8 --portas="$PORTAS" \
  --seg="$SEG" --pid="$GW" --saida="$O/medida-$ROTULO.jsonl"

powershell -NoProfile -File $B/mata9.ps1 -Rede > /dev/null 2>&1
echo "== fim $(date +%T)"
echo "   medida: $O/medida-$ROTULO.jsonl"
echo "   espião: $ESPIA"
