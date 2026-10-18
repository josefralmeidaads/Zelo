# Relatório — 13/10/2026 (fim da manhã): detecção nas 7 câmeras

Branch `feat/deteccao-7-cameras`. Rollback: `backup/2026-10-13-antes-deteccao-7`.

Pedido: Garagem, Recanto das Flores e canal 3 deixavam passar pessoas e veículos; refazer as
baterias; teto de detecção; econômico que não abria; push da campainha atrasado; Automático do
celular em econômico no Wi-Fi bom; caixa da Garagem saindo "carro".

## 1. Por que as pessoas passavam

- **Garagem e Recanto não detectavam**: o teto era 4 câmeras e as vagas estavam ocupadas.
  Agora o teto é 6, com seletor **4 · 6 · Automático** em Ajustes (o automático pausa as
  últimas ligadas quando falta máquina e as devolve depois). Detectam 1, 2, 3, Chácara, Garagem
  e Recanto; o canal 4 fica só ao vivo (escolha do usuário).
- **O modelo estava no 26n**: o Auto só sobe ao 26s com 850 MB livres, e com 7 câmeras a
  máquina vive com ~700–750 MB. Medido nas gravações de hoje (12 min por câmera, 5 inferências/s):

| Câmera | Quadros com pessoa: 26n | 26s | Conferido a olho |
|---|---|---|---|
| Recanto das Flores | 150 | **243 (+62%)** | as do 26s são pessoas de verdade |
| Garagem (imagem inteira) | 271 | **400 (+48%)** | idem |
| Garagem **por lente** | 409 | **465** (+16% sobre a inteira) | idem; vê também as motos paradas |
| Chácara | 1012 | 924 | 26n pega cabeça cortada na borda; 26s pega gente ao longe |

  O Auto agora sobe ao 26s com 700 MB livres e só desce abaixo de 450 (os 59 MB do 26s cabem).
- **Garagem tem duas lentes empilhadas**: inteira, cada lente entrava no modelo espremida.
  Agora cada lente é uma inferência (`ZELO_DUAS_LENTES="6"`).
- **Caixa da Garagem "CARRO 36%"** e **carrinho de mão do canal 2**: marcados como "não é
  veículo" na produção.

## 2. Custo de 6 câmeras detectando (A/B intercalado, 7 câmeras reais ao vivo)

A = como estava (teto 4: canais 1, 2, 3 e Chácara) · B = como ficou (6, Garagem por lente).
Medianas de 2 rodadas; a produção rodava ao lado, também com 6 detectando (números pessimistas).

| | A | B |
|---|---|---|
| Ao vivo normal: quadros/s (pior segundo) | 15,7 (12) | 16,2 (10,5) |
| Econômico, sem limite: quadros/s (pior segundo) | 15,7 (12) | 16,9 (11) |
| Inferência: mediana / 95% | 20–24 / 64–72 ms | 35–47 / 93–112 ms |
| CPU do detector (1 núcleo = 100%) | 92–105% | 137–145% |
| GPU do detector | 4–15% | 8–28% |
| RAM do detector | 245–277 MB | 235–291 MB |
| Aviso: evento → push (mediana / 95%) | 41 / 87 ms | 59 / 127 ms |
| Campainha / invasão (mediana) | 42 / 41 ms | 64 / 52 ms |

Cabe, com custo: a inferência dobra e os avisos ficam ~20 ms mais lentos, ainda bem abaixo de
1 s. O ao vivo fica no piso pedido (10–11 no pior segundo). Se a máquina apertar (inferência
> 120 ms, CPU > 85% ou RAM < 350 MB por 10 s), o teto automático pausa as duas últimas.

## 3. Econômico

- **Garagem e Recanto ficavam em "Abrindo…"** no econômico: mandam HEVC, que o navegador não
  decodifica por esse caminho. Agora o detector avisa (`semH264`) e o painel econômico recebe o
  vídeo normal delas.
- Esse vídeo normal, para quem está no econômico, sai econômico também (352 px, JPEG 55,
  11 quadros/s). A/B intercalado, 7 câmeras, 4G de 8 Mbps:

| | JPEG cheio | JPEG econômico |
|---|---|---|
| Quadros/s (todas) | 5,2 | **15,9** |
| Atraso mediano / 95% | 1.093 / 2.076 ms | **74 / 183 ms** |
| Dados | 5,8 Mbps | 6,1 Mbps |

  No 4G de 3 Mbps, 7 câmeras não cabem em nenhuma das duas (2,6–2,8 quadros/s): abrir menos.
- **Automático do celular**: era econômico em qualquer celular. Agora fica no normal; passa ao
  econômico sozinho quando o gateway vê a rede lenta ou quando o aparelho diz que está em dados
  móveis (Android informa; iPhone não, e aí vale o aviso de rede lenta).

## 4. Push da campainha

O Zelo envia o push 20–60 ms depois do evento (medido). O alerta do painel chega pelo WebSocket
na hora; o push depende da Apple, que costuma levar de 0,5 a alguns segundos. Agora o registro
anota quando a Apple demora mais de 0,5 s para aceitar (`[push] … levou`), para separar o nosso
tempo do dela nas próximas.

## 5. Outras correções

- Câmera lenta para abrir (a Chácara nos minutos ruins dela levou 13,6 s) ficava parada: o prazo
  de abrir agora cresce (8 → 16 → 30 s) e volta a 8 s quando ela transmite.
- Quadros na proporção das Intelbras, Garagem como exceção (duas linhas da grade).
- Senha das Xiongmai no caminho da URL é mascarada no registro.
- Erro meu, corrigido em minutos: a primeira subida do teto derrubou o detector em laço
  (`NameError` no leitor de comandos). Lição registrada: subir a pilha de teste antes da produção.

## 6. Depende do usuário

- Reservar no roteador do escritório a Garagem (`.104`) e a Recanto (`.103`).
- A **Recanto é PTZ** (gira entre o jardim e a rua): zonas desenhadas nela valem para uma posição.
- Conferir as próximas linhas `[push] … levou` se o push voltar a demorar.
