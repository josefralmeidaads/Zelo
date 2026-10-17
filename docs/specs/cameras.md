# Spec: câmeras nomeadas, 5ª câmera e capacidade (8 ao vivo?)

> **Vigente em 17/10/2026:** as **8 câmeras do cliente estão no ar** (1–4 DVR Intelbras, 5 Chácara,
> 6 Garagem com duas lentes, 7 Recanto, 8 Casa da Roça) e o teto de detecção é **"Automático"**, hoje
> com **6 câmeras detectando** (1, 2, 3, 5, 6, 8) — não mais o teto fixo de 4 descrito abaixo. O
> detector usa 692–722 MB de RAM privada com esse teto, contra os ≤ 320 MB do orçamento de 10/10.
> O texto a seguir é o histórico de quando a 5ª câmera ainda estava sendo procurada.

## Configuração
`ZELO_CAMERA_<n>="<canal do DVR>|<nome>"` no `.env` cria uma câmera além dos canais do DVR
(ou renomeia um). Sem a variável, cada canal do DVR vira "Canal N". Numeração contínua.
Em teste: `ZELO_CAMERA_5=3|Recanto das Flores` (clone do canal 3) e `ZELO_IGNORAR_5` igual ao 3.
O nome aparece nas fotos, no ao vivo, no seletor de câmera e vai no `hello` (`nomes`).

## Teto de detecção (rodízio)
Máximo 4 câmeras detectando. Ligar a detecção numa 5ª desliga a ligada **há mais tempo**
(o painel avisa qual sai). Testado: [1,2,3,4] + liga 5 → [2,3,4,5]; desliga 5, liga 1 → [2,3,4,1].

## Custo
A câmera extra **não custa nada parada**: só abre conexão com o DVR quando detecta ou está
ao vivo. Detectando, ela substitui outra (teto de 4). A/B intercalado com e sem a câmera 5
configurada: ver relatório.

## "Recanto das Flores" (busca feita, sem arriscar a rede)
- Tailscale: só esta máquina, o celular e o `desktop-mgictv7` (sem câmera com esse nome).
- DVR (3 leituras de configuração): só 4 canais analógicos ("Canal1"–"Canal4") e
  **nenhuma câmera IP** (`MaxRemoteInputChannels=0`).
- Achar uma câmera IP solta exigiria varrer a rede do site (254 endereços pelo relay):
  **não feito**, por risco à rede. Segunda, no local: ver no app Intelbras / no roteador
  o IP dela; se for IP (RTSP), vira `ZELO_CAMERA_5` com URL própria (precisa do suporte a
  URL por câmera, pequeno). Se for de outro DVR/local, avaliar o link de lá.

## 8 câmeras ao vivo nesta máquina? (estimativa a partir do medido)

Medido (linha de base): 4 câmeras ao vivo custam ao detector **+0,6 pt de CPU e +2 MB**
(≈ +0,15 pt por câmera: decode do substream 352×240 + JPEG a ~12 fps), gateway igual,
e entregam ~1,7 Mbps por câmera ao painel. O substream custa ~0,2 Mbps por câmera no link
do site (09/10: 8 → 4 conexões baixou de 3,3 para 2,5 Mbps).

| cenário | detector | painel (local) | link do site |
|---|---|---|---|
| hoje: 4 detectando + 4 ao vivo | 6,9% | 7 Mbps | ~3,4 Mbps |
| 8 câmeras: 4 detectando + 8 ao vivo (est.) | ~7,5% | ~14 Mbps | ~4,2 Mbps |

Conclusão: **a máquina aguenta** 8 ao vivo com folga (detecção continua no teto de 4×5).
O gargalo é a **rede**: o link do site (relay) e o celular (14 Mbps é muito pelo 4G).
Proposta para ficar ultra leve com 8: na grade "Todas ao vivo" com mais de 4 câmeras,
**6 fps por câmera** (metade dos quadros e dos bytes); 12 fps só na câmera aberta sozinha.
**PENDENTE (no local):** teste de 8 câmeras ao vivo com as reais
(`scripts/linha-base.ps1 -Vivo 1,2,3,4,5,6,7,8`), conferindo o link do site e o celular.
