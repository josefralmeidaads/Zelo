# TODO

## Falsos positivos de veículo (resolvido em 08/10/2026)

Placa "MATERIAIS ELÉTRICOS" = CARRO (canal 2), luminoso = CARRO (canal 1, às
vezes), bicicleta parada = MOTO (canal 3). O modelo erra **com convicção** (nota
até 0,86) e a classe vencedora não muda olhando as 80 classes do COCO, então nem
limiar nem decodificação resolvem.

Solução: `ZELO_IGNORAR_<canal>=x,y,w,h;...` no `.env` descarta a detecção que
sobrepõe ≥50% uma caixa de falso positivo conhecida (`camera._filtra`). Veículos
reais passando na frente da placa continuam detectados (conferido com carro e
moto nos frames gravados). Caixas medidas pela mediana nos frames de calibração.

Melhoria possível: marcar/desmarcar a caixa a ignorar clicando nela no painel, em
vez de editar o `.env`.

## Caminhonete não detectada à noite (aberto)

Canal 3, imagem IR: a caminhonete branca parada de frente vira **"oven" (0,81)**,
e a nota de veículo fica em 0,00 em FP32 e INT8. Não é a calibração INT8 nem a
decodificação; CLAHE também não ajuda. De dia é "truck" (0,80). É limite do
YOLO26n com IR de perto.

Opções:
- testar o **YOLO26s** nos frames noturnos (`calib/noite`) — ~3× o custo; com INT8
  talvez caiba a 5 det/s, ou reduzir a detecção para 3/s;
- fine-tune com frames das próprias câmeras (dia + noite) — mais trabalho, maior ganho.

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
