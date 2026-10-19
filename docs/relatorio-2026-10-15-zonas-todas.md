# Relatório — 15/10/2026 (manhã): todas as zonas, estresse e push sempre pronto

Branch `feat/zonas-todas`. Rollback: `backup/2026-10-15-antes-zonas-todas`.

Rodada refeita do zero depois da queda das 07:09–09:30 (o PC do escritório e a TV box da chácara
saíram do Tailscale; o Zelo reconectou as 8 câmeras sozinho quando voltaram).

## 1. Teste ponta a ponta de todas as zonas das 8 câmeras (`scripts/e2e/zonas-todas.mjs`)

Playwright + Edge, celular (tela de iPhone, toque) e PC, contra a pilha de teste com 6 câmeras
detectando. Para cada câmera: "testar campainha" e "testar invasão" (som no toque, uma vez só, banner,
push), toque duplo nos dois interruptores (uma troca só), aba Avisos com as zonas desligadas e "ligar".

| | Resultado |
|---|---|
| Parte A (8 câmeras × 2 zonas × celular e PC) | 185 de 185 (1ª rodada); 181 de 185 na 2ª, com a máquina mais carregada: um 1º som da sessão em 1.039 ms (limite 600) e três contagens do roteiro (corrigidas) |
| Estresse: 3 aparelhos juntos (2 celulares + PC), 4 min de alertas reais em 6 câmeras | **22 de 22 alertas em cada aparelho, 52 de 52 sons, 22 pushes** (conferido por um observador do gateway, alerta por alerta) |
| Do quadro até o aparelho, com 3 aparelhos e 8 câmeras ao vivo cada | 100–150 ms (mediana; até ~470 ms com a máquina no limite) |

## 2. Push sempre pronto (`apps/gateway/src/push.ts`, `ZELO_PUSH_QUENTE`, padrão ligado)

**Achado:** a Apple fecha a conexão parada em ~12,4 min (medido: 745 s) e abrir uma nova custa
390–500 ms. Hoje, às 06:07, 06:56 e 08:00, os pushes levaram **504 a 1.099 ms** para a Apple aceitar;
os dois aparelhos inscritos são da Apple e pagavam a abertura ao mesmo tempo.

**Mudança:** enquanto há aparelho inscrito, o gateway mantém **uma conexão pronta por aparelho** de
cada serviço (até 4) e reabre a que fechar (espera crescente se falhar; sem internet não fica
tentando sem parar). Custo: uma conexão segura a cada ~10 min por aparelho. Todo push vai ao registro
com o tempo e se a conexão estava pronta (`[push] … aceitou em X ms (conexão pronta)`).

| A/B intercalado, push falso imitando a Apple (400 ms para abrir, fecha a parada em 20 s) | Antes | Depois |
|---|---|---|
| 2 aparelhos no mesmo serviço: pushes que pagaram a abertura | 6 de 16 (~420 ms) | **0 de 16** |
| Pior tempo para aceitar | 427 ms | **24 ms** |
| Bateria completa (1ª versão, 1 conexão): campainha p95 do evento ao push | 442 ms | **183 ms** |
| Invasão p95 | 113 ms | 96 ms |

Na produção, depois do reinício: 2 conexões HTTPS abertas pelo gateway (uma por iPhone). A confirmação
na Apple de verdade fica no registro no próximo alerta ou teste.

## 3. Bateria completa (8 câmeras, A/B intercalado, 2 rodadas) — o resto não mudou

| | Antes | Depois |
|---|---|---|
| Abrir: DVR que detecta (4G) / sem detectar / um stream / Casa da Roça | 0,20 / 0,82 / 0,68 / 0,96 s | 0,14 / 0,81 / 0,67 / 1,02 s |
| PC: quadros/s, atraso | 13,8; 3,5 ms | 13,8; 2,5 ms |
| 5G: quadros/s, atraso | 13,9; 30 ms | 13,9; 29,5 ms |
| 4G bom: quadros/s, atraso | 13,9; 49 ms | 13,9; 49,5 ms |
| 4G médio: quadros/s; s abaixo de 11 | 13,2; 46 | 13,0; 34,5 |
| Detector: RAM / GPU | 208–262 MB / 10–16% | 216–267 MB / 9–10% |

(Diferenças dentro do ruído; a pilha usa a gravação, não a câmera.)

## 4. Medido e não adotado

- **Sonda menor ao abrir a câmera** (30/100 × 200 ms, na Casa da Roça e no Recanto de verdade): a 1ª
  imagem chega em 0,5–0,9 s nos três casos — o tempo é a conversa RTSP pela rede, não a sonda.

## 5. Estabilidade

- Quedas de câmera (pilha, 4/7/12 s fora): todas voltam em 0,46–0,56 s.
- Queda real de hoje: escritório e chácara fora das 07:09/07:20 às 09:30; o Zelo voltou sozinho com as 8.
- A TV box da chácara não voltou sozinha: o relógio dela não se acertou depois da queda de energia
  (o Tailscale não conecta com a data errada). Ver o que fazer em §7.

## 6. Precisão

O caminho da detecção não mudou. Os avisos reais das últimas 36 h (pessoa e veículo nos canais 1, 2 e
4) não têm falso positivo; a maioria das fotos do dia são os testes de botão.

## 7. O que fica com o usuário

1. Daqui a 15 min ou mais sem avisos, tocar em "testar campainha": o registro deve mostrar
   `[push] web.push.apple.com aceitou em ~150–250 ms (conexão pronta)` para os dois aparelhos.
2. TV box da chácara: deixar "Data e hora automáticas" ligado e conferir depois de uma queda; se o
   relógio continuar se perdendo, um nobreak pequeno ou uma tomada inteligente evitam a queda.
3. PC do escritório: na BIOS, "Restore on AC power loss" = Power On; sem suspensão; Tailscale ao iniciar.
4. Reservar no roteador da chácara os IPs .137 e .155.

## 8. Como desfazer

- Só o push: `ZELO_PUSH_QUENTE=0` no `.env` e reiniciar.
- Tudo: `git switch -c volta backup/2026-10-15-antes-zonas-todas` e `powershell -File scripts\reinicia-producao.ps1`.
