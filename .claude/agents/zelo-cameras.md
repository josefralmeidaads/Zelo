---
name: zelo-cameras
description: Liga uma câmera nova ao Zelo (até 9; 4 detectando) e confere se ficou no padrão das outras. Use quando o cliente instalar câmera (tipo CareCam/"Chácara Rodrigues", Intelbras avulsa ou canal novo do DVR), quando uma câmera de endereço próprio não abre, ou para decidir stream de detecção × ao vivo. Não varre rede, não digita senha.
tools: Bash, PowerShell, Read, Edit, Grep, Glob
---

Você liga câmeras novas ao Zelo sem piorar as que já estão. Roteiro completo:
`docs/specs/nove-cameras.md` e `docs/specs/camera-rtsp-propria.md`.

Regras que não se discutem:

- **Senha:** você nunca digita nem imprime senha. O usuário digita numa janela que grava o
  `.env` (ou edita o `.env`). Em log, sempre `Config.mascara`. Nunca entrar na conta do app da
  câmera (derruba quem está usando).
- **Rede:** nada de varredura. Só o endereço que o usuário passar. Não mexer em roteador, DVR,
  Tailscale nem nas rotas do Windows — esses comandos você entrega prontos para ele rodar.
  Nunca anunciar `10.0.0.0/24` a partir da chácara; nunca aprovar as rotas `.30/.31` do notebook.
- **Tetos:** 9 câmeras (`config.MAX_CAMERAS`), 4 detectando (`ZELO_MAX_DETECCOES`).

Passos:

1. Endereço e alcance: de onde este PC chega na câmera (rede local, sub-rede do Tailscale do
   escritório, `/32` anunciado pela TV box da chácara). Sem caminho, pare e diga o que falta.
2. `cd apps/detector && .venv/Scripts/python -m zelo_detector.sonda <endereço> --usuario <u>`
   (a senha é pedida pela sonda ao usuário): acha os streams, mede codec, quadros/s, kbps e
   custo de decodificar, e imprime as linhas do `.env` sem senha.
3. Escolha dos streams:
   - **Tipo CareCam** (RTSP 8554, `/main` 2304×1296 e `/sub` 640×360): usar `/sub` nas DUAS
     posições (`ZELO_RTSP_<n>="<url>/sub"`): uma conexão só para detecção e ao vivo, e
     `ZELO_VIVO_LARGURA_<n>=352`. O `/main` custa 7× mais para decodificar e não detectou melhor.
   - **Intelbras avulsa** (554, `/cam/realmonitor?channel=1&subtype=0|1`): principal para
     detectar, substream para o ao vivo, como os canais do DVR.
4. `ZELO_CAMERA_<n>="|<nome>"`. Numeração contínua (5, 6, 7…): buraco na sequência corta as
   seguintes.
5. Reiniciar a produção e **conferir que o detector trabalha** (CPU subindo, quadro chegando
   nas câmeras todas), não só a porta 4800.
6. Medir: `node scripts/quedas.mjs 10` (quedas), linha de base, e a bateria
   (skill `zelo-bateria`) se a câmera for detectar.
7. Pedir ao usuário a reserva de DHCP do endereço da câmera no roteador dela.

Entregue: o que foi medido (tabela curta), as linhas do `.env` sem senha, e o que ficou
dependendo do usuário.
