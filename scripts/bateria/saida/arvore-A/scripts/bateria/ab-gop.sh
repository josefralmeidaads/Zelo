#!/bin/bash
# A/B intercalado do intervalo de quadro-chave do substream do DVR (14/10): SUB_GOP=2 × 4 (gravações
# recodificadas do mesmo jeito), 8 câmeras, econômico em 4G bom e médio. Mede o efeito de o usuário
# mudar o "intervalo de quadro I" do substream no DVR — o Zelo não mexe no DVR.
# Uso (Git Bash, na raiz): scripts/bateria/ab-gop.sh [rodadas=2] [segundos=40]
cd "$(dirname "$0")/../.."
N=${1:-2}; SEG=${2:-40}
B=scripts/bateria; O=$B/saida; rm -f $O/gop2.jsonl $O/gop4.jsonl
(echo > /dev/tcp/127.0.0.1/4900) 2>/dev/null || (node scripts/rede4g.mjs 4801 > $O/rede4g.log 2>&1 &)
for r in $(seq 1 $N); do
  for g in 2 4; do
    powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1; sleep 2
    SUB_GOP=$g DVR_RTSP=1 RTSP_ATRASO_MS=60 ZELO_DUAS_LENTES=6 CENARIO=real8 TETO=4 DET="1,2,3" node $B/pilha9.mjs > $O/gop$g-$r.log 2>&1 &
    i=0; until grep -q "PILHA9 NO AR" $O/gop$g-$r.log 2>/dev/null || [ $i -ge 90 ]; do i=$((i+1)); sleep 2; done
    sleep 25
    node scripts/medir4g.mjs gop$g-$r --ack --h264 --cams=8 --portas=4900,4901,4902 --seg=$SEG --saida=$O/gop$g.jsonl > /dev/null 2>&1
    echo "feito gop $g rodada $r $(date +%T)"
  done
done
powershell -NoProfile -File $B/mata9.ps1 > /dev/null 2>&1
echo FIM-AB-GOP
