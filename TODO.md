# TODO

## Falsos positivos de veículo (aberto)

Visto no painel em 08/10/2026 (`hibrido`, YOLO26n):

- **Canal 2:** a placa/outdoor "MATERIAIS ELÉTRICOS" à direita sai como **CARRO**.
- **Canal 3:** a bicicleta estacionada atrás da caminhonete sai como **MOTO**.
- **Canal 1:** às vezes também aparece CARRO falso (intermitente).

Visto à noite (18:52, imagem IR em preto e branco, INT8):

- **Canal 2:** a placa continua CARRO em praticamente todo frame.
- **Canal 3 (falso negativo):** a caminhonete branca parada **não é detectada**
  à noite; de dia era. Suspeita: a calibração INT8 usou só frames de dia (18:05).
  Comparar FP32 × INT8 em frames noturnos; se for o INT8, recalibrar com dia +
  noite (`export --int8 --recapturar` em horários diferentes). Se for o modelo,
  avaliar limiar mais baixo para veículo à noite.

Causa provável: `apps/detector/zelo_detector/model.py` (`_decode_raw_head`) faz o
argmax **só nas 5 classes usadas** (`arr[4 + _COCO_IDS]`). Quando a classe certa é
outra (ex.: `bicycle`), ela sai da disputa e a 2ª colocada (`motorcycle`) vence se
passar de 0,35. Correção: argmax nas 80 classes e só depois descartar o que não
for pessoa/carro/moto.

Se ainda sobrar falso positivo depois disso:
- limiar por classe (veículo mais alto que pessoa);
- zona de exclusão por canal (retângulo/polígono no `.env`) para elementos fixos
  como a placa do canal 2.

Validar com os frames reais em `apps/detector/calib/images` (FP32 e INT8).

## Teste de folga de 30 min (feito em 08/10/2026, 18:51–19:21)

INT8, `hibrido`, 12 fps, 5 det/s, painel no Edge (`scripts/medir.ps1` + cliente WS):

- **CPU:** máquina média 28% (p95 51%, picos de 79%); detector 11%; gateway 0,3%.
- **Sem fila:** atraso detector→painel médio 2–3 ms, máximo 78 ms; ~11,5 fps nos 4 canais.
- **Reinício do detector:** processo morto às 19:05:40, os 4 canais voltaram em 10 s.
- **RAM:** detector ~575 MB, gateway ~49 MB, cadeia turbo/pnpm/uv ~200 MB,
  **Edge do painel ~710 MB**. Máquina com 150–1000 MB livres (de 7,9 GB).
- **Bug achado e corrigido:** com o painel minimizado o Edge congela a página,
  e o gateway acumulava os frames não lidos na memória (29 → 620 MB em 15 min).
  Agora descarta frames de cliente com mais de 1 MB pendente (`apps/gateway/src/index.ts`).

Ainda falta:
- Ver a reconexão RTSP depois de uma queda real de rede (o subnet router do site
  caiu às 18:17, mas o teste foi encerrado antes de ele voltar).
- RAM do painel no Edge (~710 MB, mais que o detector): investigar (decodificação
  dos JPEG base64, canvas, flags do Edge).
