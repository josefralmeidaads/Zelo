#!/usr/bin/env bash
# Varredura do resgate do quadro-chave, na rede de mentira de verdade (19/10).
#
# Provado em 19/10 com o espião do gateway: 100% do tempo de buraco é tempo de câmera no escuro
# esperando quadro-chave, e 80% dos buracos têm pelo menos UM quadro-chave recusado dentro deles —
# é a chave que tiraria a câmera do escuro sendo descartada por ser o maior quadro. O simulador
# (`test/buracos-lte.ts`) não reproduzia isso: ele é otimista demais.
#
# Aqui se procura o ajuste do resgate (quantas chaves recusadas antes de resgatar, e quanto tempo
# entre dois resgates) medindo de verdade. Cada variante troca duas constantes do `fluxo.ts`,
# reconstrói e mede. A escolha final volta para o código e entra com A·B·B·A.
#
# Uso: bash scripts/bateria/varre-resgate.sh "A 0 0 800" "B1 1 250 800" "C 0 0 1500" ...
#      (nome; chaves recusadas antes de resgatar, 0 = sem resgate; ms entre resgates;
#       ALVO_H264_MS, o atraso de fila que faz a janela encolher; PARADA_MS, o silêncio de
#       confirmação que denuncia parada da rádio — um valor enorme desliga essa distinção)
set -u
cd "$(dirname "$0")/../.."
B=scripts/bateria
O=$B/saida/buraco-4g
mkdir -p "$O"
F=apps/gateway/src/fluxo.ts
SEG=${SEG:-60}
PORTAS=${PORTAS:-4902}
cp "$F" "$O/fluxo.orig.ts"
restaura() { cp "$O/fluxo.orig.ts" "$F"; }
trap restaura EXIT

for cfg in "$@"; do
  set -- $cfg
  nome=$1; neg=$2; entre=$3; alvo=${4:-800}; parada=${5:-250}
  restaura
  if [ "$neg" = 0 ]; then
    # sem resgate: a condição nunca passa
    sed -i 's/if ((this.#chavesNegadas.get(canal) ?? 0) < [0-9]*) return false;/if (true) return false;/' "$F"
  else
    sed -i "s/if ((this.#chavesNegadas.get(canal) ?? 0) < [0-9]*) return false;/if ((this.#chavesNegadas.get(canal) ?? 0) < $neg) return false;/" "$F"
    sed -i "s/const RESGATE_ENTRE_MS = [0-9_]*;/const RESGATE_ENTRE_MS = $entre;/" "$F"
  fi
  sed -i "s/^export const ALVO_H264_MS = [0-9_]*;/export const ALVO_H264_MS = $alvo;/" "$F"
  # PARADA_MS enorme = como era antes de 19/10 (nenhuma confirmação conta como parada da rádio)
  sed -i "s/^const PARADA_MS = [0-9_]*;/const PARADA_MS = $parada;/" "$F"
  echo "== $nome (negadas>=$neg, entre=${entre}ms, alvo=${alvo}ms, parada=${parada}ms) $(date +%T)"
  node scripts/build-se-mudou.mjs > /dev/null 2>&1
  SEG="$SEG" SEMENTE="${SEMENTE:-7}" bash $B/buraco-4g.sh "$nome" "$PORTAS" > "$O/corrida-$nome.log" 2>&1
  grep -o '"buracos_1s":[0-9]*,"pior_buraco_ms":[0-9]*' "$O/medida-$nome.jsonl" | tail -1
  grep -o '"quadros_s_por_camera":[0-9.]*' "$O/medida-$nome.jsonl" | tail -1
done
restaura
node scripts/build-se-mudou.mjs > /dev/null 2>&1
echo "== fim $(date +%T)"
