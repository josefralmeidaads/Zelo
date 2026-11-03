# Matheus Lab — 02. `feat/partida-sem-janela` × `computador_jose`

Merge-base: `5573aae` (ponta da referência). A `computador_jose` está 2 commits à frente
(`feb7577`, `b072ffd`). A referência não tem nenhum commit que a outra não tenha.

| arquivo | classe | o quê |
|---|---|---|
| `.env` | SECRET + CONFIG + MACHINE-SPECIFIC | `+ZELO_HOSTS_6`, `+ZELO_HOSTS_7` (caminho das câmeras do escritório a partir do PC do José) |
| `.zelo-fotos/canal-1..8.json` | STATE | metadados da última foto de cada câmera |
| `.zelo-licenca/estado.json` | STATE | estado da licença desta instalação |
| `apps/detector/models/yolo26s_512x320_openvino_model/*` | MODEL | o modelo da noite, que faltava nesta máquina (LFS) |
| `memory.md` | DOC + MACHINE-SPECIFIC | diagnóstico da Garagem de 23/10 (IPs, MACs, tailnet) |

**CODE: nenhuma diferença.** Gateway, detector, painel e protocolo são os da referência.

Fora do git, na pasta da produção do José: `.zelo-fotos/*` e `.zelo-licenca/estado.json`
modificados (STATE, não commitar); `CLAUDE.md` + `docs/agents/` (seção "Agent skills" do setup das
skills, CONFIG genérica do projeto); `apps/panel/PRODUCT.md` (não lido nesta fase).

Consequência: tudo o que o laboratório corrigir em código vale para as duas branches. A correção
nasce na `lab/matheus-vm` e vai para a referência só por decisão do dono (merge ou cherry-pick, nunca
deploy no Matheus pelo laboratório: §38).
