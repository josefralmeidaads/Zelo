# Orçamento de desempenho do Zelo

Premissa: **ultra leve, ultra performático, ultra preciso.** Toda mudança mantém ou
melhora estes números, ou entra com um limite explícito e desligável. Método: skill
`zelo-desempenho` (linha de base → A/B intercalado → eventos em gravações → decidir).

Máquina: i5-1235U, Iris Xe, 8 GB, Windows 11. 4 câmeras do DVR (+1 clone de teste),
detecção em até 4 câmeras a 5 det/s, ao vivo ~12 fps do substream.

## Linha de base (10/10/2026, 14h, dia, modo 26s, `medicoes/2026-10-10_1400_antes`)

| métrica | parado (painéis fechados) | 4 ao vivo |
|---|---|---|
| CPU do detector | 6,3% | 6,9% |
| RAM do detector | 298 MB | 300 MB |
| CPU / RAM do gateway | 0,1% / 57 MB | 0,1% / 56 MB |
| GPU do detector | 3% | 3% |
| rede do Tailscale (vídeo do site) | 3,45 Mbps | 3,39 Mbps |
| entregue ao painel | — | 6,96 Mbps; 7–12 quadros/s por câmera |
| inferência por câmera | — | 14,6–26,9 ms (canal 1 com zoom) |

A CPU da máquina inteira (20–31%) inclui a sessão do Claude e não serve de critério.

## Limites (não ultrapassar sem decisão explícita do usuário)

| recurso | limite |
|---|---|
| detecção | **4 câmeras × 5 det/s** (teto; 5ª câmera entra em rodízio) |
| detector parado | CPU ≤ 8%, RAM ≤ 320 MB (modo 26s, de dia) |
| detector, cada câmera ao vivo a mais | ≤ +0,3 pt de CPU, ≤ +15 MB |
| gateway | CPU ≤ 0,5%, RAM ≤ 70 MB; **nenhum timer de varredura** (só eventos/timers até o próximo compromisso) |
| painel (Edge enxuto) | sem animação contínua, sem blur; JS inicial ≤ 100 KB (brotli) |
| rede do site (relay) | só o que alguém usa: 1 stream por câmera detectando + substream de quem está ao vivo |
| recurso novo parado | custo ~0 (sem polling, sem conexão aberta, sem thread acordando) |

## Rejeitados (medido; não tentar de novo sem fato novo)

Decode na GPU (d3d12va, d3d11va, dxva2; qsv não abre), swscale numa passada,
`skip_frame` NONREF (DVR só manda quadros-referência), DVR a 15 fps (−0,6 pt só),
26n INT8 640×384 (perde veículos), limiar 0,25 e CLAHE à noite, 10 det/s,
zoom em câmera em IR (falsos positivos), tolerar uma inferência perdida na pessoa fraca
que anda (`estabiliza.FALHAS=1`: sem ganho no canal 4, um episódio a mais no canal 1),
pular o filtro de laço do H.265 (`skip_loop_filter=all`: decode −15%, mas 4–6% das caixas
mudam), mediana da confiança da trilha como limiar de aviso (perde gente andando), calar no
reinício quem já está parado na cena (cala pessoa de verdade), push por HTTP/2 (a Apple
responde 403 BadJwtToken ao mesmo token que aceita por HTTP/1.1).

## Adotado em 11/10 (medido; detalhes em `docs/relatorio-2026-10-11.md`)

| mudança | antes | depois |
|---|---|---|
| YUV → BGR com 1 thread (`camera._bgr`) | 4,2 ms de CPU | 0,8 ms, mesmos pixels |
| `GPU_QUEUE_THROTTLE=LOW` (`model._ov_config`) | 26s: 15,6 ms de CPU por inferência | 6,2 ms, +0,9 ms de latência, mesmas caixas |
| Auto sobe para o 26s com 850 MB livres (era 1200) | de dia ficava no 26n | 26s; CPU igual, GPU parada 0 → 6% |

| painel: canvas em software | Edge, 4 ao vivo: 620–790 MB | 255–261 MB, CPU igual ou menor |
| push por HTTP/1.1 com conexão mantida e aquecida | Apple: 589 ms por aviso espaçado | 195 ms (213 ms no primeiro, com a dica) |

Ao vivo, com a cena parada, os dois primeiros não aparecem (o portão de movimento quase não
infere); valem quando há movimento. Teste de carga com vídeo de verdade:
`ZELO_ARQUIVO_<n>` + `ZELO_DADOS` sobem uma segunda pilha sem tocar na de produção.

## Avisos e zonas no teto (10/10, noite)

104 avisos por minuto é o máximo que as regras deixam passar com 4 câmeras e 8 zonas. Nesse
ritmo: detector +1,5% de um núcleo, gateway 2,2% de um núcleo. Num dia normal: 0,02–0,11 ms
por inferência. Detalhes: `docs/specs/zonas.md`.
