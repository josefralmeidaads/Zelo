# Relatório — 14–15/10/2026 (madrugada): onde vai a CPU e o que dá para tirar

Branch `feat/rodada-noite` (a partir de `feat/oito-cameras`). Rollback: `backup/2026-10-14-antes-rodada-noite`.

## 1. Medidor de CPU por etapa (`zelo_detector/perfil.py`, `ZELO_PERFIL=<segundos>`)

Novo, desligado por padrão (custo zero). Ligado, mede a CPU de cada thread em cada etapa e escreve
no registro a cada <segundos>. Com as 8 câmeras e 6 detectando (como a produção), % de um núcleo:

| Etapa | Ninguém assistindo | 8 ao vivo no PC | 8 no econômico |
|---|---|---|---|
| Decodificar o stream de detecção do DVR (720p, 30 q/s) | 28–52% | 54–67% | 43–59% |
| Inferir (pré + modelo + pós) | 13–38% | 40–53% | 21–35% |
| Decodificar câmeras de um stream (Chácara, Xiongmai) | 3–6% | 11–23% | 14–20% |
| JPEG do ao vivo | — | 12–30% | 4% |
| Converter para BGR | 2–4% | 7–17% | 3–5% |
| Recodificar H.264 (Xiongmai no econômico) | — | — | 7–12% |
| Movimento, avisos, repassar H.264 | ~2% | ~3% | ~3% |

Achados:
- **Decodificar o 720p do DVR a 30 quadros/s é o maior custo** (para inferir 5 vezes por segundo).
  Os quadros do meio são referência dos seguintes: não dá para pular sem perder imagem.
- **A inferência gasta ~15 ms de CPU por chamada nos dois modelos**, proporcional ao tempo da GPU:
  é o driver esperando a GPU. Espera assíncrona só muda a CPU de thread (medido: processo 14,4 ×
  15,3 ms); `GPU_HOST_TASK_PRIORITY=LOW` não ajuda. Sem ganho seguro daqui.

## 2. O que mudou: OpenCV com 1 thread (`ZELO_CV_THREADS`, padrão 1; 0 = o padrão do OpenCV)

O OpenCV espalhava cada redução de tamanho por 12 threads (o mesmo que a conversão de cor fazia até
11/10). Microbenchmark intercalado (6 alternâncias, mesmas imagens):

| Operação | CPU antes | CPU depois | Relógio |
|---|---|---|---|
| Pré-processamento da inferência (720p → 640×360) | 1,82 ms | **0,65 ms (−64%)** | 0,26 → 0,63 ms |
| Ao vivo das Xiongmai (reduzir + JPEG) | 2,34 ms | **1,69 ms (−28%)** | igual |
| JPEG do DVR, movimento | iguais | iguais | iguais |

A/B intercalado do processo inteiro (2 rodadas, % de um núcleo): ninguém assistindo 121,5 → 98,7;
8 ao vivo no PC 210,7 → 195,2; econômico 130,2 → 122,9 (ruidoso: a rodada 1 no PC deu +4%).

## 3. Medido e não recomendado: quadro-chave do substream do DVR a cada 4 s

Simulado na pilha (`SUB_GOP=2|4`, gravações dos 4 canais recodificadas do mesmo jeito, quadro-chave
forçado a cada 2 ou 4 s; `scripts/bateria/ab-gop.sh`), 8 câmeras no econômico, 2 rodadas:

| | A cada 2 s | A cada 4 s |
|---|---|---|
| Dados | 1,5 Mbps | 1,3 Mbps (−13%) |
| 4G médio: quadros/s; s abaixo de 11 | 13,7; 44,5 | 13,6; 41,5 |
| 4G médio: atraso mediana/p95; buracos | 101/492 ms; 1,5 | 82/471 ms; 2 |

Só economiza dados; a fluidez não muda. Não vale mexer no DVR (o Zelo não mexe; seria do usuário).

## 4. Bateria completa (8 câmeras) — como estava × como ficou

| | Rodada anterior (`chave6`) | Agora (`noite`) |
|---|---|---|
| Abrir canal do DVR que detecta (PC, "Todas") | 0,12 s | 0,05 s |
| Abrir câmera sem detecção (PC) | 0,55–0,86 s | 0,57–0,87 s |
| PC: quadros/s, atraso | 13,8; 3 ms | 13,8; 3 ms |
| 5G: quadros/s, atraso | 13,9; 31 ms | 13,9; 32 ms |
| 4G bom econômico: quadros/s, atraso | 13,9; 49 ms | 13,9; 47 ms |
| 4G médio econômico: quadros/s; s abaixo de 11 | 13,2; 33,5 | 13,4; 27 |
| Avisos (aviso/campainha/invasão, mediana) | 43 / 52 / 53 ms | 41 / 47 / 52 ms |
| Detector (CPU nas medidas ao vivo) | 88–113% | 76–109% |
| Detector: RAM ao vivo | 180 MB | 167 MB |

## 5. Produção

Reiniciada por `scripts/reinicia-producao.ps1` (~00:15 de 15/10): as 8 câmeras a 12–15 quadros/s,
detector trabalhando (5,6 s de CPU em 8 s, 319 MB), teto 6 ativas, sem senha à mostra no registro.

## 6. Como desfazer

- Só o OpenCV: `ZELO_CV_THREADS=0` no `.env` e reiniciar.
- Tudo desta rodada: `git switch -c volta backup/2026-10-14-antes-rodada-noite` e
  `powershell -File scripts\reinicia-producao.ps1`.

## 7. O que fica com o usuário

- **Opcional, mais leveza:** no DVR, baixar o stream **principal** de 30 para 15 quadros/s. É o maior
  custo do detector (decodificar 30 quadros/s para inferir 5). Atenção: em 09/10 isso foi medido e deu
  só −0,6 ponto da máquina (~6% de um núcleo, com 4 câmeras e um detector bem mais leve); pela conta
  de hoje seriam −15 a −30% de um núcleo, mas só vale depois de medir com a mudança feita. Custo: a
  gravação do DVR fica a 15 quadros/s (comum em CFTV). O substream não muda.
- Xiongmai a 15 quadros/s no app delas; reservar os IPs .137 e .155; iPhone em 4G; som do alerta;
  UDP 41641/IPv6 no escritório (pendências anteriores).
