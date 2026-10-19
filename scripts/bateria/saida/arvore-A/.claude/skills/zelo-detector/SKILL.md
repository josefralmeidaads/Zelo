---
name: zelo-detector
description: Trabalhar no detector Python do Zelo (RTSP -> PyAV -> OpenVINO YOLO26 -> gateway). Use para modelo (export, bench, 26n/26s/Auto), pré/pós-processamento, classes, ritmo de detecção, regras de aviso e zona, leitura RTSP, ou depurar câmera parada.
---

# Detector do Zelo

`apps/detector/zelo_detector`. O gateway sobe o detector pela `.venv` (`python -m zelo_detector --ndjson`) e
conversa pela saída/entrada padrão (quadros em binário, comandos em JSON). Por câmera, `camera.Canal`: stream
de detecção (principal do DVR 720p HEVC; câmeras próprias, o stream menor) e stream do ao vivo (substream),
cada um aberto **só quando alguém usa**. A inferência roda numa thread própria por câmera
(`ZELO_DETECCAO_A_PARTE`).

## Mapa
| módulo | papel |
|---|---|
| `camera.py` | conexão, cadência, inferência, caixas (velocidade, zoom, forma, ignorar), ao vivo normal/econômico, ponte |
| `model.py` | OpenVINO (pré-processamento na GPU, `_Passagem` para criar InferRequest sem ninguém inferindo) |
| `dianoite.py`, `auto.py` | 26n de dia, 26s no IR/Auto pela RAM livre |
| `avisos.py` | trilhas, avisos, zonas (por toque, cedo) |
| `movimento.py`, `zoom.py`, `farol.py`, `porte.py` | portão de movimento, zoom no fundo, farol no IR, caminhão/carreta e carro miúdo |
| `teto.py`, `fps.py` | quantas câmeras detectam (4·5·6·Auto) e escada do vídeo normal |
| `recodifica.py` | HEVC → H.264 para o econômico |
| `perfil.py` | CPU por etapa (`ZELO_PERFIL=<s>`) |

## Invariantes (não quebrar)
- **Sem PyTorch/Ultralytics no runtime** (só em `export.py`/`bench.py`, extra `export`).
- "Último quadro vence": nada enfileira; detecção limitada (5/s; 10/s com veículo andando nos canais de
  `ZELO_DETECT_RAPIDO`). Com os grupos desligados numa câmera, a inferência dela para.
- Cena parada não converte nem infere (portão de movimento); recurso parado custa ~0.
- Senha nunca no stdout/stderr: `Config.mascara` (inclui o formato Xiongmai).
- `create_infer_request()` com outra thread inferindo congela o Python (GIL × GPU): use `model._Passagem`.
- PyAV fixado em 18.0.0 e scipy < 1.16 (App Control).

## Classes
`person`→PESSOA (azul); `car/truck/bus`→CARRO (caminhão/carreta como `sub` pelo porte); `motorcycle`→MOTO;
cachorro (COCO 16) no grupo `animais`, só nas câmeras fora do DVR.

## Testes e medidas
Testes: cada `tests/test_*.py` roda sozinho (`.venv/Scripts/python.exe tests/test_x.py` dentro de
`apps/detector`; sem pytest). Bench: `python -m zelo_detector.bench`. Mudança em regra de aviso/zona: comparar
eventos nas gravações (skill `zelo-desempenho`, seção 3). Não editar o detector com uma bateria rodando (a
pilha relê o Python ao subir).
