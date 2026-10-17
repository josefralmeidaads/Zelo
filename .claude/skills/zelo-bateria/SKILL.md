---
name: zelo-bateria
description: Bateria de testes do Zelo com as 9 câmeras do teto (4 detectando, avisos, zonas) numa pilha isolada, sem tocar a produção. Use para medir antes × depois de qualquer mudança que mexa em vídeo, rede, detecção ou avisos; para estressar 9 câmeras ao vivo em PC/5G/4G; e para testar quedas de câmera. Complementa a skill zelo-desempenho (o método); esta é a ferramenta.
---

# Bateria das 9 câmeras

**Índice completo ("para medir X use Y"): `scripts/bateria/README.md`.** Bateria pesada da noite:
`scripts/bateria/noite.sh` (só depois das 19h: de dia derruba a produção). Antes de rodar, confira que nenhuma
outra bateria está viva (parar a tarefa em 2º plano não mata o `bash` filho no Windows: matar pelo PID).

Tudo em `scripts/bateria/`. A pilha sobe na **porta 4801**, com pasta de dados temporária; a
produção (4800) fica no ar. Nada aqui mata processo por porta.

| Arquivo | O que faz |
|---|---|
| `pilha9.mjs` | 9 câmeras: 1–4 = gravações do DVR; 5–7 = tipo CareCam (um stream 640×360 por RTSP de mentira); 8–9 = tipo Intelbras avulsa (dois streams). Detectam 1, 2, 3 e 5 (a 5 com cachorro). Avisos e zonas ligados, push falso, central de alarme de mentira. |
| `push-falso.mjs` | Serviço de push local (porta 8443): decifra o aviso e escreve `LAT <ms>` = atraso do aviso dentro do Zelo. |
| `bateria9.sh` | Dia e noite × 5 redes (sem limite, 5G, 4G bom/médio/ruim) × JPEG e H.264. Anota quadros/s, pior segundo, atraso, Mbps, CPU, GPU, RAM e atraso dos avisos. |
| `quedas9.mjs` | Derruba e religa as câmeras RTSP de mentira e mede em quanto tempo cada uma volta. |
| `recursos.ps1` | CPU/GPU/RAM da pilha (classes CIM: funciona em Windows em português). |
| `tabela9.py` | Põe dois rótulos lado a lado. |
| `mata9.ps1` | Derruba só a pilha de teste (`-Rede` derruba também a rede lenta de mentira). |
| `rodada14.sh` | 7 câmeras reais com o DVR por RTSP a 60 ms (`DVR_RTSP=1`, `RTSP_ATRASO_MS`): **tempo de abrir câmera** (PC e 4G), ao vivo PC/5G/4G, "Normal" que cede, CPU/GPU/RAM, avisos. Leve: detectam 1–3 (`DET`, `TETO` mudam). ~12 min. |
| `abrir.mjs` | Do "assistir" ao 1º quadro mostrável, por câmera fria e em "Todas ao vivo". |
| `tabela14.py` / `lat.py` | Lado a lado de rodadas (`sem-ponte` × `com-ponte`) / atraso dos avisos por tipo. |

## Como comparar uma mudança

1. **Antes de mexer no código:** `node scripts/build-se-mudou.mjs` e
   `scripts/bateria/bateria9.sh antes 30` (≈ 17 min; Git Bash, na raiz).
2. Fazer a mudança, **buildar** (`node scripts/build-se-mudou.mjs`) — a pilha roda o `dist`
   do gateway e o painel buildado; o detector relê o Python a cada subida.
3. `scripts/bateria/bateria9.sh depois 30`.
4. `python scripts/bateria/tabela9.py antes depois`.
5. Diferença pequena (< 5%) pede repetição **intercalada** (antes, depois, antes, depois):
   uma rodada só não separa mudança de ruído, e a produção está rodando na mesma máquina.

Atenção:

- **Não buildar nem editar o detector com a bateria rodando**: a parte da noite sobe depois e
  pegaria o código novo. Guardar com `git stash` se precisar.
- A/B só de `.env`: `ZELO_X=1 scripts/bateria/bateria9.sh rotulo` (a pilha herda o ambiente).
- `FPS_MODO`, `RES_MODO`, `MODO`, `CAMS` (5 a 9) mudam a pilha sem editar nada.
- Gravações em `apps/detector/gravacoes/` (fora do git: são imagens do cliente). Faltou um
  `sub2-*.mkv`? `scripts/faz-substream-teste.py`.
- Certificado do push falso (`cert.pem`/`chave.pem`) fica fora do git; para refazer:
  `openssl req -x509 -newkey rsa:2048 -nodes -keyout chave.pem -out cert.pem -days 3650 -subj "/CN=127.0.0.1"`.

## O que nunca fazer

- `ZELO_AVISOS_SEMPRE` na produção (o celular do usuário está inscrito lá).
- Armar a central de verdade: a pilha usa `apps/gateway/test/central-falsa.ts`.
- Medir rede lenta (`scripts/rede4g.mjs`) contra a porta 4800.
- Depois de reiniciar a **produção**: conferir CPU do detector subindo e quadro chegando,
  não só a porta aberta.
