# Pesquisa — infraestrutura, código e escala do Zelo (13/10/2026)

Objetivo: o que melhorar para ficar mais rápido, mais estável, mais fácil de manter e capaz de
rodar em outras máquinas (e com mais câmeras). Base: as medições de 08–13/10 (relatórios em
`docs/`), uma leitura do código e uma busca na web (fontes no fim de cada item).

## 1. Onde o Zelo está hoje

| Peça | Hoje | Limite medido / visto |
|---|---|---|
| Detector (Python, 1 processo) | 1 thread por stream; decodifica (PyAV, CPU), infere (OpenVINO, GPU Intel), comprime JPEG (OpenCV) | 7 câmeras, 6 detectando a 5/s: inferência 18–40 ms, CPU do detector ~1 núcleo |
| Gateway (Node) | WebSocket, push, alarme, supervisiona o detector, serve o painel | ~5–10% de um núcleo |
| Painel (React) | 1 arquivo de 305 KB (83 KB comprimido) + abas sob demanda | react-dom é 66% |
| Rede | Tailscale até o escritório e a chácara | apagões de 5–8 s várias vezes por hora (relógio do Tailscale) |
| Máquina | notebook i5-1235U, Iris Xe, 8 GB | RAM é o recurso mais apertado (≈450–750 MB livres) |

## 2. O que prende o Zelo a esta máquina (achado no código)

1. **Medição de CPU e RAM só existe no Windows** (`auto.py`: `GetSystemTimes`/`GlobalMemoryStatusEx`).
   Fora do Windows ela devolve "folga infinita" — em Linux o Auto do modelo, a escada do vídeo e o
   teto automático **nunca reduziriam nada**. Correção pequena: `psutil` (multiplataforma) ou
   `/proc` no Linux.
2. **Inferência amarrada ao OpenVINO** (`model.py`). Bom em Intel; em NVIDIA/AMD/ARM roda só na CPU.
   Ver seção 4.
3. **Partida pela área de trabalho** (`scripts/start.cmd`): o Zelo não sobe sozinho no boot nem se
   religa se o gateway cair. Ver seção 5.
4. **Ferramentas de teste e operação em PowerShell + Git Bash** (`scripts/*.ps1`, `scripts/bateria/*.sh`):
   funcionam aqui, não num Linux.
5. **Modelos fora do git e exportados nesta máquina** (241 MB em `apps/detector/models`): outra máquina
   precisa exportar de novo (e o export depende de pacotes que o App Control já bloqueou).
6. **~60 variáveis de ambiente** espalhadas entre detector e gateway, sem validação central: fácil
   esquecer uma ao instalar em outro lugar.

Não há caminho fixo desta máquina no código de produção (conferido).

## 3. Código: o que ganha em manutenção e desempenho

- **`camera.py` (1.134 linhas) e `gateway/index.ts` (1.077)** concentram muita coisa. Separar em
  módulos (stream/reconexão, detecção, emissão do ao vivo; no gateway: estado, comandos do painel,
  eventos do detector) reduz o risco de cada mudança — o `NameError` de hoje nasceu de estado
  compartilhado entre funções.
- **Teste de ponta a ponta automático antes de reiniciar a produção**: a pilha de teste já existe;
  falta um comando único "sobe, confere 7 câmeras + teto + avisos, derruba" que o reinício chame antes.
- **Configuração num lugar só** (um arquivo com esquema, validado na partida, gerando o `.env`):
  ajuda a instalar em outra máquina e a mostrar no painel o que está em uso.
- **Painel**: o próximo corte grande é o react-dom (66% do JS). Preact tiraria ~40 KB comprimidos,
  mas pede teste completo do painel.

## 4. Rodar em outras máquinas (pesquisa na web, 13/10)

**Um código de inferência, vários motores.** O ONNX Runtime troca de "motor" por configuração
(CUDA, TensorRT, OpenVINO, DirectML, Rockchip NPU) — https://onnxruntime.ai/docs/execution-providers/ .
O Ultralytics exporta o mesmo YOLO para `openvino`, `onnx`, `engine` (TensorRT), `rknn` e `ncnn` —
https://docs.ultralytics.com/modes/export/ . Proposta: uma camada `Backend.infer()` com o pré e
pós-processamento de hoje; OpenVINO continua em máquina Intel (já medido) e ONNX Runtime nas
outras; teste de "caixas iguais" entre motores, como fizemos no INT8.

Tempos de referência (projeto Frigate, YOLO pequeno; https://docs.frigate.video/frigate/hardware ):

| Hardware | Tempo por inferência | Observação |
|---|---|---|
| Iris Xe (a desta máquina) | 14–16 ms | bate com o nosso 26s (~18 ms) |
| NPU Intel (Core Ultra) | ~30 ms | mais lenta que a GPU, mas libera a GPU; só formas fixas (https://docs.openvino.ai/2025/openvino-workflow/running-inference/inference-devices-and-modes/npu-device.html ) |
| NVIDIA RTX 3050 | 8–28 ms | via ONNX Runtime/TensorRT |
| AMD 780M (ROCm) | ~14 ms | DirectML entrou em manutenção (https://github.com/microsoft/DirectML ) |
| Jetson / Hailo-8L / RK3588 | 4–40 ms | mini-PCs de baixo consumo |

**Instalar em outro Windows sem o Smart App Control bloquear.** Ele só aceita código assinado
por certificado confiável — https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/code-signing-for-smart-app-control .
O serviço de assinatura da Microsoft (Artifact Signing) **não atende o Brasil**
(https://learn.microsoft.com/azure/artifact-signing/quickstart ): o caminho é comprar um
certificado de uma autoridade reconhecida e assinar **cada** `.exe`, `.dll`, `.pyd` e `.node`.
Mesmo assinado, um programa novo pode ser barrado até ganhar reputação (relatos). Empacotar:
Python "standalone" numa pasta (o mesmo que o uv usa) em vez de um `.exe` único, que gera alarme
falso de antivírus — https://pydevtools.com/handbook/reference/python-build-standalone.md .

**Subir sozinho no boot e religar se cair**: serviço do Windows com WinSW (religamento com espera
crescente) — https://github.com/winsw/winsw .

**Linux / Docker** como alternativa: GPU Intel com `--device /dev/dri`, NVIDIA com `--gpus all`
(https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/ ). WSL2 funciona, mas a máquina
virtual come RAM — não vale em 8 GB.

## 5. Escalar para 16–32 câmeras

- **Decodificar na GPU** (PyAV `HWAccel`: qsv, d3d11va, cuda) — nesta máquina foi rejeitado na
  medição (CPU não caiu, RAM subiu), mas numa máquina com NVDEC deve valer.
- **Inferência em lote entre câmeras** (OpenVINO `THROUGHPUT` + várias requisições) —
  https://docs.openvino.ai/2024/openvino_docs_OV_UG_Automatic_Batching.html . Hoje cada câmera
  infere sozinha; com muitas câmeras, juntar quadros num lote rende mais por segundo de GPU.
- **Modelo do Frigate**: movimento → regiões → detecção (o Zelo já faz movimento e zoom);
  detectores em processos separados puxando de uma fila comum; **uma conexão por câmera**
  repassada para detecção, gravação e ao vivo — https://docs.frigate.video/configuration/object_detectors ,
  https://docs.frigate.video/configuration/restream . O Zelo já usa uma conexão só nas câmeras de
  um stream; o próximo passo é separar o detector em mais de um processo.
- **Broker (NATS/Redis/MQTT)** só compensa com detectores em várias máquinas; numa máquina, o
  WebSocket binário atual basta (opinião do levantamento).

## 6. Vídeo no navegador

- O que o Zelo faz (H.264 repassado + WebCodecs) é o caminho mais leve e serve até dezenas de câmeras.
- **H.265 no navegador** ainda é irregular: WebRTC/MSE no Chrome/Edge 136+ e Safari 18+, só com
  decodificação por hardware; bug aberto no Safari com WebCodecs; Firefox só H.264 —
  https://github.com/AlexxIT/go2rtc , https://bugs.webkit.org/show_bug.cgi?id=262950 . Por isso a
  melhor saída para Garagem e Recanto é **configurar as câmeras em H.264** (se o firmware deixar),
  e não decodificar HEVC no celular.
- go2rtc/MediaMTX (WebRTC) ficam para quando o ao vivo precisar de WebRTC; o MediaMTX não manda
  H.265 por WHEP (https://github.com/bluenviron/mediamtx ).

## 7. Operação e observabilidade

- `/saude` no gateway (detector vivo, quadros por câmera, idade da última inferência) e métricas
  com `prom-client` (Node, mede também o atraso do event loop) — https://github.com/siimon/prom-client ;
  `prometheus_client` no Python — https://prometheus.github.io/client_python/ . Sem coletor rodando,
  custo ~0.
- Logs em JSON por linha (dá para filtrar quedas e avisos sem script).
- Backup diário de `.zelo-estado.json`, `.zelo-eventos/caixas.json` e do `.env` cifrado.
- Atualização: pacote assinado + volta automática à versão anterior se o teste de saúde falhar.

## 8. Plano

**Curto prazo — nesta máquina (baixo risco, ganho direto)**
1. Medição de CPU/RAM multiplataforma (`psutil`) — destrava Linux e outras máquinas.
2. Serviço do Windows (WinSW): sobe no boot, religa sozinho.
3. Teste de ponta a ponta automático antes de cada reinício (a pilha de teste já existe).
4. `/saude` + métricas + backup diário.
5. Remedir o 4G bom com 7 câmeras (atraso 74 ms × 0,5–0,9 s entre as duas últimas baterias).

**Médio prazo — instalar em outra máquina**
1. Camada `Backend` (OpenVINO / ONNX Runtime) com teste de caixas iguais.
2. Configuração num arquivo só, validada na partida.
3. Pacote: Python standalone + Node + painel buildado + modelos com versão, tudo assinado
   (certificado de autoridade reconhecida) e instalador que registra o serviço.
4. Imagem Docker para Linux como alternativa.

**Longo prazo — escalar**
1. Detector em mais de um processo (fila comum de quadros), aproveitando vários núcleos.
2. Inferência em lote entre câmeras; decodificação na GPU onde ajudar (NVIDIA).
3. Painel mais leve (Preact) e, se o ao vivo precisar, WebRTC via go2rtc.
4. Broker só se houver detectores em mais de uma máquina.

**Do lado da rede (depende do usuário)**: IPv6 no roteador do escritório ou um caminho fixo
(servidor com IP público como relay do Tailscale/WireGuard); TV box da chácara estável ("VPN
sempre ativa"); câmeras Garagem/Recanto em H.264 a 15 quadros/s; contraluz (WDR) no canal 3.
