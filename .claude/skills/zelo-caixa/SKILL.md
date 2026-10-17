---
name: zelo-caixa
description: Overlay das caixas no ao vivo (PESSOA/CARRO/MOTO) — atraso da caixa em objeto rápido, caixa que anda pela velocidade, 10 det/s com veículo andando, caixas fantasmas e como medir nas gravações. Use quando o relato for "a caixa fica para trás", "caixa onde o carro estava", "caixa sobrando", ou ao mexer em vx/vy/bts, andaCaixas, ZELO_CAIXA_ANDA ou ZELO_DETECT_RAPIDO.
---

# Caixa no ao vivo

A caixa é a da **última inferência** (5/s por câmera) pintada sobre quadros mais novos; a ~30 km/h um carro
anda 20–30% do quadro entre duas inferências. O principal (detecção) e o substream (tela) do DVR chegam com
~60 ms de diferença (medido em 16/10), o que não explica o atraso.

## O que existe
- **Caixa que anda** (`ZELO_CAIXA_ANDA`, padrão 1): `camera._com_velocidade` casa cada caixa com a da
  inferência anterior (mesma classe, centro mais perto, ≤ 0,25 do quadro) e manda `vx`/`vy` (fração do quadro
  por s, entre 0,05 e 2,0) e `bts` (instante do quadro inferido). O painel (`lib/video.ts:andaCaixas`) desloca
  a caixa por v × (ts − bts), até 0,4 s (`ANDA_MAX_MS`). Parado não manda velocidade.
- **Ritmo rápido** (`ZELO_DETECT_RAPIDO=<canais>`, `ZELO_DETECT_RAPIDO_FPS`, padrão 10): com veículo andando
  (> 0,1 quadro/s) a câmera infere a 10/s por 1 s depois do último; trava com inferência média > 60 ms. Em uso
  nos canais 1 e 2. Custo: +50–62% de inferências nessas câmeras.
- Avisos e zonas não usam a velocidade (a caixa anda só no painel).

## Medir
`scripts/bateria/avalia_caixa_canal.py` roda o `Canal` do runtime sobre uma gravação com o relógio do vídeo;
verdade = inferência em cada quadro exibido. Métricas: IoU mediana, "perdeu o enquadramento" (IoU < 0,5 com
veículo andando), erro do centro, fantasmas; com atrasos de 40/120/300 ms. Medido em 16/10 (canais 1/2, 40 ms):
45/35% → 13/15% (caixa que anda) → 7,8/7,1% (+ ritmo rápido). Gravar o canal só com autorização do dono
(nunca a câmera da Chácara com o cliente usando). Principal × substream: `grava_dois_streams.py` +
`avalia_dois_streams.py`.

## Cuidados
- Mudança no ritmo muda quantas inferências as regras de aviso/zona veem: comparar eventos nas gravações
  (ligado × desligado) antes de aceitar.
- Velocidade absurda (casamento com outro objeto) já é descartada acima de 2 quadros/s; não subir o teto de
  0,4 s sem medir objeto que freia ou vira.
- "Fantasma" visto a olho costuma ser gente minúscula ao fundo que pisca na própria inferência, moto
  estacionada na borda ou atraso — não suponha cache do zoom sem medir.
