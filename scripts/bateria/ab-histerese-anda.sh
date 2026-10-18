#!/usr/bin/env bash
# A/B INTERCALADO (A·B·B·A) da previsão da caixa na histerese, nas gravações dos canais 1 e 2.
#   A = ZELO_HISTERESE_ANDA=0 (como é hoje: a detecção fraca casa com o lugar ANTIGO da caixa)
#   B = ZELO_HISTERESE_ANDA=1 (a caixa lembrada anda pela velocidade dela antes de comparar)
#
# Relato do dono (18/10, prints dos canais 1 e 2 à noite): "as caixas ficam pulando ou se
# perdendo". O que decide:
#   piscadas / piscadas_por_objeto  -> a caixa SOME de um quadro exibido para o outro (menos é melhor)
#   sem_caixa_pct                   -> fração dos quadros em que o objeto que anda fica sem caixa
#   perdeu_pct, perdeu_rapido       -> a caixa mostrada perdeu o enquadramento (IoU < 0,5)
#   fantasmas                       -> caixa sem objeto por perto: se SUBIR, a previsão está inventando
#   iou_med                         -> não pode cair
# B só entra por padrão se as piscadas e o "sem caixa" caírem SEM os fantasmas subirem.
#
# Uso: bash scripts/bateria/ab-histerese-anda.sh [gravação ...]
#      Sem argumento, pega as gravações dos canais 1 e 2 de hoje.
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/histerese
mkdir -p "$O"
G=apps/detector/gravacoes
HOJE=$(date +%Y%m%d)
MIN=${MIN:-10}
LAT=${LAT:-120}

if [ "$#" -gt 0 ]; then
  VIDEOS="$*"
else
  VIDEOS=""
  for c in 1 2; do
    f=$(ls -t $G/canal$c-$HOJE-*.mkv 2> /dev/null | head -1)
    [ -n "$f" ] && VIDEOS="$VIDEOS $f"
  done
fi
[ -z "${VIDEOS// /}" ] && { echo "sem gravação dos canais 1 e 2 de hoje em $G"; exit 1; }

: > "$O/ab.jsonl"
for v in $VIDEOS; do
  nome=$(basename "$v" .mkv)
  cache="$PWD/$O/verdade-$nome.pkl" # a verdade não depende do código: vale para A e para B
  echo "== $nome  $(date +%T)"
  for l in A B B A; do
    [ "$l" = A ] && anda=0 || anda=1
    echo "-- $l (ZELO_HISTERESE_ANDA=$anda) $(date +%T)"
    (cd apps/detector && ZELO_HISTERESE_ANDA=$anda VARIANTE="$l" .venv/Scripts/python.exe -I \
      ../../$B/avalia_caixa_canal.py "../../$v" --min "$MIN" --lat "$LAT" \
      --verdade "$cache" --saida "../../$O/ab.jsonl")
  done
done
echo "== fim $(date +%T)  -> $O/ab.jsonl"
