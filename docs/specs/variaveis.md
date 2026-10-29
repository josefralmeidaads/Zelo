# Variáveis ZELO_* (gerado)

Gerado por `node scripts/variaveis.mjs` a partir do código (nunca do `.env`). "Padrão" é o que o código usa
quando a variável não existe, quando dá para ler de uma linha só (— = ver o arquivo). 101 variáveis;
43 não estão no `.env.example`. O porquê de cada uma está no comentário de onde ela é lida e no
`.env.example`; o que foi medido, em `docs/specs/orcamento-desempenho.md`.

| variável | padrão | no .env.example | onde é lida |
|---|---|---|---|
| `ZELO_ALARME_NUVEM` | — | **não** | `apps/gateway/src/config.ts` |
| `ZELO_ALARME_SIMULAR` | `0 (liga/desliga)` | **não** | `apps/gateway/src/index.ts` |
| `ZELO_ALARME_VIGIA_FUNDO_S` | `30` | sim | `apps/gateway/src/config.ts` |
| `ZELO_ALARME_VIGIA_S` | `10` | sim | `apps/gateway/src/config.ts` |
| `ZELO_ALVO_H264_MS` | — | sim | `apps/gateway/src/fluxo.ts`, `apps/gateway/src/index.ts` |
| `ZELO_ANDANDO` | `vazio (lista de canais)` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_ARQUIVO` | — | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_AVISOS_SEMPRE` | `0 (liga/desliga)` | sim | `apps/gateway/src/index.ts` |
| `ZELO_BUSCA` | — | **não** | `apps/detector/zelo_detector/busca.py`, `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py`, `apps/gateway/src/config.ts`, `apps/panel/src/components/Ajustes.tsx`, `apps/panel/src/components/CameraTile.tsx` |
| `ZELO_CACHORRO` | — | sim | `apps/gateway/src/config.ts` |
| `ZELO_CAIXA_ANDA` | `1` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_CAMERA` | — | **não** | `apps/detector/zelo_detector/config.py`, `apps/gateway/src/config.ts` |
| `ZELO_CAMERA_N` | — | **não** | `apps/detector/zelo_detector/sonda.py` |
| `ZELO_CAMINHO_SONDA` | `1` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_CHAVE_GUARDADA` | `1 (liga/desliga)` | sim | `apps/gateway/src/index.ts` |
| `ZELO_CHAVE_NA_PERDA` | `1 (liga/desliga)` | **não** | `apps/gateway/src/index.ts` |
| `ZELO_CV_THREADS` | `1` | **não** | `apps/detector/zelo_detector/__main__.py` |
| `ZELO_DADOS` | `` | sim | `apps/detector/zelo_detector/config.py`, `apps/gateway/src/index.ts` |
| `ZELO_DECODE_THREADS` | `1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_DETECCAO_A_PARTE` | `1` | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_DETECT_FPS` | `5` | sim | `apps/detector/zelo_detector/config.py`, `apps/gateway/src/config.ts` |
| `ZELO_DETECT_RAPIDO` | `vazio (lista de canais)` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_DETECT_RAPIDO_FPS` | `10` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_DETECTOR_CMD` | `null` | **não** | `apps/gateway/src/detector.ts` |
| `ZELO_DEVICE` | `AUTO` | sim | `apps/detector/zelo_detector/bench.py`, `apps/detector/zelo_detector/config.py`, `apps/gateway/src/config.ts` |
| `ZELO_DISPLAY_FPS` | `12` | sim | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/fps.py` |
| `ZELO_DUAS_LENTES` | `vazio (lista de canais)` | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_ECON_CHAVE_S` | `6.0` | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/recodifica.py` |
| `ZELO_ECON_CRF` | `27` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_ECON_HEVC_HZ` | `10` | **não** | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_ECON_PRESET` | `` | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_ECON_RECODIFICA` | `1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_FAROL` | `0` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_FLUXO_DEBUG` | — | **não** | `apps/gateway/src/espia.ts`, `apps/gateway/src/index.ts` |
| `ZELO_FLUXO_DEBUG_SAIDA` | `fluxo-espia.jsonl` | **não** | `apps/gateway/src/espia.ts` |
| `ZELO_FLUXO_LOG` | `0 (liga/desliga)` | sim | `apps/gateway/src/fluxo.ts`, `apps/gateway/src/index.ts` |
| `ZELO_FORMA_PX` | `24` | **não** | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_FOTO_PERTO` | `3` | sim | `apps/detector/zelo_detector/avisos.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_HISTERESE` | `1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_HISTERESE_ANDA` | `0` | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/estabiliza.py` |
| `ZELO_HISTERESE_FALHAS` | `0` | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/estabiliza.py` |
| `ZELO_HISTERESE_FICA` | `0.20` | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/estabiliza.py` |
| `ZELO_HOST` | — | sim | `apps/gateway/src/config.ts` |
| `ZELO_HOSTS` | — | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/rede.py` |
| `ZELO_HWACCEL` | `software` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_IGNORAR` | — | **não** | `apps/detector/zelo_detector/avaliar.py`, `apps/detector/zelo_detector/avisos.py`, `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/estabiliza.py`, `apps/gateway/src/avisos.ts` |
| `ZELO_JPEG_QUALITY` | `70` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_LABELS` | — | **não** | `apps/detector/zelo_detector/model.py` |
| `ZELO_LICENCA` | `1 (liga/desliga)` | sim | `apps/gateway/src/config.ts` |
| `ZELO_LICENCA_CHAVE` | — | **não** | `apps/gateway/src/config.ts`, `apps/gateway/src/licenca-chave.ts` |
| `ZELO_LICENCA_CONSULTA_S` | `86_400` | **não** | `apps/gateway/src/config.ts` |
| `ZELO_LICENCA_INICIO_S` | `30` | **não** | `apps/gateway/src/config.ts` |
| `ZELO_LICENCA_INSTALACAO` | — | sim | `apps/gateway/src/config.ts` |
| `ZELO_LICENCA_PENDENTE_S` | `60` | **não** | `apps/gateway/src/config.ts` |
| `ZELO_LICENCA_URL` | — | sim | `apps/gateway/src/config.ts` |
| `ZELO_LOCAIS` | `Object.keys` | sim | `apps/gateway/src/config.ts` |
| `ZELO_LOCAL_FORA_S` | `300` | sim | `apps/gateway/src/config.ts` |
| `ZELO_LOCAL_VOLTA_S` | `60` | sim | `apps/gateway/src/config.ts` |
| `ZELO_LONGE_MS` | `LONGE_MS` | sim | `apps/gateway/src/index.ts` |
| `ZELO_MAC` | — | **não** | `apps/detector/zelo_detector/busca.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_MAX_DETECCOES` | `` | sim | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/__main__.py`, `apps/gateway/src/config.ts` |
| `ZELO_MIUDO` | `1` | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/porte.py` |
| `ZELO_MODEL` | `yolo26n` | sim | `apps/detector/zelo_detector/bench.py`, `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/export.py`, `apps/gateway/src/config.ts` |
| `ZELO_MODEL_NOITE` | `` | sim | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/dianoite.py`, `apps/gateway/src/config.ts`, `apps/panel/src/components/Ajustes.tsx` |
| `ZELO_MOVIMENTO` | `1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_OV_CONFIG` | `` | sim | `apps/detector/zelo_detector/model.py` |
| `ZELO_PAINEL_DIR` | — | **não** | `apps/gateway/src/index.ts` |
| `ZELO_PERFIL` | `0` | **não** | `apps/detector/zelo_detector/perfil.py`, `apps/detector/zelo_detector/__main__.py` |
| `ZELO_PONTE_S` | `5.0` | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_PORT` | `4800` | sim | `apps/gateway/src/config.ts` |
| `ZELO_PORTE` | `1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_PUSH_CONTATO` | — | sim | `apps/gateway/src/index.ts` |
| `ZELO_PUSH_QUENTE` | `1 (liga/desliga)` | **não** | `apps/gateway/src/push.ts` |
| `ZELO_RAPIDO` | `1` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_RAPIDO_INF_MAX_MS` | `60.0` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_RAPIDO_SEGURA_S` | `1.0` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_RAPIDO_V` | `0.1` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_RAPIDO_V_CHEIO` | `0.0` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_RECURSOS` | — | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_REDE` | `automatico` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_REDE_LENTA` | `0.3` | sim | `apps/gateway/src/index.ts` |
| `ZELO_ROTA_TAREFA` | — | **não** | `apps/gateway/src/rota.ts` |
| `ZELO_RTSP` | — | **não** | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/sonda.py`, `apps/gateway/src/config.ts` |
| `ZELO_RTSP_5` | — | sim | `apps/detector/zelo_detector/sonda.py` |
| `ZELO_RTSP_N` | — | **não** | `apps/detector/zelo_detector/sonda.py` |
| `ZELO_RTSP_SONDA_MS` | `200` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_SECURITY_IA` | — | **não** | `apps/gateway/src/alarme.ts` |
| `ZELO_SECURY_LEVE` | — | **não** | `scripts/start.cmd` |
| `ZELO_SONDA_SENHA` | — | **não** | `apps/detector/zelo_detector/sonda.py` |
| `ZELO_VEL_SUAVE` | `0.0` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_VIDEO_FONTE` | `principal` | sim | `apps/detector/zelo_detector/config.py`, `apps/gateway/src/config.ts` |
| `ZELO_VIGIA_DETECTOR` | `1` | sim | `apps/detector/zelo_detector/__main__.py` |
| `ZELO_VIVO_ESPERA_S` | `8.0` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_VIVO_FOLGA` | `2.0` | sim | `apps/detector/zelo_detector/config.py` |
| `ZELO_VIVO_LARGURA` | — | **não** | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_VIVO_MUITAS` | `6` | sim | `apps/detector/zelo_detector/config.py`, `apps/detector/zelo_detector/fps.py` |
| `ZELO_ZONA_CEDO` | `1` | sim | `apps/detector/zelo_detector/avisos.py`, `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_ZONA_TOQUE` | `1` | **não** | `apps/detector/zelo_detector/avisos.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_ZOOM` | — | **não** | `apps/detector/zelo_detector/config.py` |
| `ZELO_ZOOM_HZ` | `0.0` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
| `ZELO_ZOOM_IR` | `vazio (lista de canais)` | sim | `apps/detector/zelo_detector/camera.py`, `apps/detector/zelo_detector/config.py` |
