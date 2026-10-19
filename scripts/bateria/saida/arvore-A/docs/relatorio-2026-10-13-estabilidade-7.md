# Relatório — 13/10/2026 (tarde): estabilidade, teto 4·5·6 e painel mais leve

Branch `feat/estabilidade-7`. Rollback: `backup/2026-10-13-antes-estabilidade-7`.

## 1. O que as telas do usuário mostravam

- **Pessoas sem caixa no canal 4:** o canal 4 não detectava ("0 det/s") — ficou fora da lista
  de câmeras com detecção. Não é falha do modelo; ligar a detecção nele em Ajustes.
- **Canal 3:** nas gravações de hoje (12 min, 26s) a pessoa é detectada em 278 quadros; os casos
  "quase" (confiança 0,15–0,35) são quase todos mercadoria e objetos parados, e o caso real é a
  pessoa contra a porta estourada de luz (silhueta, 0,27). A regra da "pessoa fraca que anda"
  (`ZELO_ANDANDO`) não acrescentou nada (0 quadros) e não foi ligada. Quem resolve é a
  **compensação de contraluz (WDR/BLC) do canal 3 no DVR** — pendência do usuário.
- **Recanto a 2 quadros/s:** momentâneo (agora 10–14). Às 12h01 ela caiu inteira por **um pacote
  corrompido**; isso também derrubava canais do DVR. Agora o pacote ruim é pulado (`_RUINS_MAX`).
- **Garagem e Recanto menos fluidas:** a própria câmera manda ~12 quadros/s (gravações: 12,5 e
  11,7). Subir para 15 é configuração da câmera — pendência do usuário.

## 2. Bateria 4 × 5 × 6 detectando (intercalada, 2 rodadas, 7 câmeras reais, zonas e avisos)

| | 4 | 5 | 6 |
|---|---|---|---|
| Normal sem limite: quadros/s (pior segundo) | 15,7 (11,5) | 15,5 (11,5) | 15,3 (12,0) |
| Econômico sem limite | 15,9 (10,5) | 15,0 (9,5) | 15,2 (10,0) |
| Econômico 5G | 14,8 (10,0) | 14,8 (10,5) | 14,8 (11,0) |
| Econômico 4G bom | 13,2 | 13,3 | 13,6 |
| Inferência mediana (normal / econômico) | 24 / 32 ms | 23 / 40 ms | 18 / 32 ms |
| CPU do detector (normal) | 99% | 88% | 80% |
| Aviso: evento → push (mediana / 95%) | 39 / 106 ms | 36 / 88 ms | 35 / 84 ms |
| Campainha / invasão (mediana) | 47 / 36 ms | 40 / 35 ms | 41 / 36 ms |

As três ficam dentro do ruído: com o portão de movimento o custo acompanha o que se mexe, não o
número de câmeras. O seletor ficou **4 · 5 · 6 · Auto**. No 4G médio (3 Mbps) 7 câmeras não cabem
em nenhum teto (2,5–2,9 quadros/s).

## 3. Painel mais leve

| | Antes | Depois |
|---|---|---|
| JavaScript inicial | 343 KB (92,8 KB comprimido) | **305 KB (83,2 KB, −10%)** |

Ajustes (2,3 KB) e Avisos (3,7 KB) carregam só quando a aba abre; o tailwind-merge saiu (o único
uso não tinha classes em conflito). O que sobra é sobretudo o react-dom (66%); trocar por Preact
tiraria mais ~40 KB comprimidos, mas mexe no painel inteiro — próximo passo, com teste completo.

## 4. Conexão

- Pacote corrompido não derruba mais a câmera.
- 17 quedas em 1h30 (10h40–12h07), quase todas do caminho do Tailscale (todas as câmeras
  juntas), voltando 0,6–2,4 s depois do prazo.
- 13h05: a **TV box da chácara saiu do ar** (Tailscale offline desde ~12h32): a câmera da Chácara
  some até ela voltar.

## 5. Depende do usuário

1. TV box da chácara: religar / conferir Wi-Fi e "VPN sempre ativa" no Tailscale.
2. Canal 3: ligar WDR/compensação de contraluz no DVR.
3. Garagem e Recanto: subir o "fluxo extra" para 15 quadros/s no app/página da câmera.
4. Canal 4: ligar a detecção em Ajustes se quiser caixas nele.
5. Reservar no roteador os endereços da Garagem (`.104`) e da Recanto (`.103`).
