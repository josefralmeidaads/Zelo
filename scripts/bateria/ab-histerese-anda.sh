#!/usr/bin/env bash
# A/B INTERCALADO das três chaves da histerese, nas gravações dos canais 1 e 2 (18/10).
#
# Relato do dono, à noite: as caixas "ficam pulando ou se perdendo" nos canais 1 e 2, e o
# caminhão encostado na câmera do canal 2 não é reconhecido. Medido com avalia_perdidos.py no
# trecho exato do print (448 quadros): o modelo VÊ o caminhão (CARRO, confiança mediana 0,495),
# mas ela cai a 0,08–0,12 em 170 quadros e some de todo em 71 — 41% dos quadros sem caixa nova.
#
# Variantes (A é sempre o código de hoje; a ordem é A·X·X·A para cada uma):
#   A  hoje                                        fica 0,20, sem previsão, sem tolerância
#   V  ZELO_HISTERESE_ANDA=1                       a caixa lembrada anda antes de comparar
#   F  ZELO_HISTERESE_FICA=0.10                    piso menor para o JÁ confirmado continuar
#   T  ZELO_HISTERESE_FALHAS=2                     veículo confirmado sobrevive 2 inferências
#   C  as três juntas
#
# O que decide (saída de avalia_caixa_canal.py):
#   piscadas / piscadas_por_objeto  a caixa SOME de um quadro exibido para o outro (menos é melhor)
#   sem_caixa_pct                   fração dos quadros em que o objeto que anda fica sem caixa
#   perdeu_pct, perdeu_rapido       a caixa mostrada perdeu o enquadramento (IoU < 0,5)
#   fantasmas                       caixa sem objeto por perto: se SUBIR, a variante está inventando
#   iou_med                         não pode cair
# Uma variante só entra por padrão se piscadas e sem_caixa caírem SEM os fantasmas subirem.
#
# Uso: bash scripts/bateria/ab-histerese-anda.sh [variantes=V,F,T,C] [gravação ...]
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/histerese
mkdir -p "$O"
G=apps/detector/gravacoes
HOJE=$(date +%Y%m%d)
MIN=${MIN:-10}
LAT=${LAT:-120}
VARIANTES=${1:-V,F,T,C}
shift || true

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

env_de() {
  case "$1" in
    A) echo "ZELO_HISTERESE_ANDA=0 ZELO_HISTERESE_FICA=0.20 ZELO_HISTERESE_FALHAS=0" ;;
    V) echo "ZELO_HISTERESE_ANDA=1 ZELO_HISTERESE_FICA=0.20 ZELO_HISTERESE_FALHAS=0" ;;
    F) echo "ZELO_HISTERESE_ANDA=0 ZELO_HISTERESE_FICA=0.10 ZELO_HISTERESE_FALHAS=0" ;;
    T) echo "ZELO_HISTERESE_ANDA=0 ZELO_HISTERESE_FICA=0.20 ZELO_HISTERESE_FALHAS=2" ;;
    U) echo "ZELO_HISTERESE_ANDA=0 ZELO_HISTERESE_FICA=0.20 ZELO_HISTERESE_FALHAS=1" ;;
    C) echo "ZELO_HISTERESE_ANDA=1 ZELO_HISTERESE_FICA=0.10 ZELO_HISTERESE_FALHAS=2" ;;
    *) echo "" ;;
  esac
}

: > "$O/ab.jsonl"
for v in $VIDEOS; do
  nome=$(basename "$v" .mkv)
  cache="$PWD/$O/verdade-$nome-${VCONF:-0.35}.pkl" # a verdade não depende do código: vale para todas as variantes
  for x in ${VARIANTES//,/ }; do
    vars=$(env_de "$x")
    [ -z "$vars" ] && { echo "variante desconhecida: $x"; continue; }
    echo "== $nome  variante $x  $(date +%T)"
    for l in A "$x" "$x" A; do
      echo "-- $l $(date +%T)"
      (cd apps/detector && env $(env_de "$l") VARIANTE="$l" .venv/Scripts/python.exe -I \
        ../../$B/avalia_caixa_canal.py "../../$v" --min "$MIN" --lat "$LAT" \
        --verdade-conf "${VCONF:-0.35}" --verdade "$cache" --saida "../../$O/ab.jsonl")
    done
  done
done
echo "== fim $(date +%T)  -> $O/ab.jsonl"
