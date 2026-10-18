#!/usr/bin/env bash
# Dispara a bateria da rodada build_final em duas fases: primeiro os A/B que decidem o que fica
# (esperam as 19h), depois os longos. Serve para rodar com nohup e acompanhar por um arquivo só.
cd "$(dirname "$0")/../.."
bash scripts/bateria/build-final.sh quadro,escolher,celular,preset,lote,quedas,push
echo "=== FASE 1 FIM $(date +%T) ==="
HORA_INICIO=0 bash scripts/bateria/build-final.sh grava10,deteccao,e2e,longa,fumaca
echo "=== FASE 2 FIM $(date +%T) ==="
