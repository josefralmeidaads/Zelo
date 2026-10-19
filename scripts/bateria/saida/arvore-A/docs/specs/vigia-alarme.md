# Spec: estado do alarme sozinho (vigia)

Branch `feat/painel-celular`. Código: `apps/gateway/src/vigia.ts`, `Alarme.espiar()` em
`apps/gateway/src/alarme.ts`. Testes: `apps/gateway/test/vigia.test.ts`.

## Pedido (usuário, 11/10)
Ver ARMADO/DESARMADO de verdade sem clicar em "atualizar" e receber o aviso de armado/desarmado
na hora, por WebSocket ou o que custar menos, sem derrubar a rede nem perder desempenho.

## Por que é leitura periódica
Pelo Cloud da Intelbras (ISECNet v1) a central só responde quando perguntada. Ela só avisa
sozinha um "receptor IP" programado nela (Contact ID, para empresa de monitoramento): pediria
mexer na programação da central no local e uma porta desta máquina alcançável de lá. Fica
como alternativa se um dia a leitura periódica for limitada.
Fontes: manual técnico AMT 2018 E Smart (Intelbras), driver ISECNet da Elipse.

O estado lido vai aos painéis pelo WebSocket que já existe (mensagem `alarme`) e, quando muda,
ao celular por push (`Avisos.alarmeLido`).

## Quando lê
| situação | intervalo | variável |
|---|---|---|
| algum painel visível (mandou `alarme: ver`) | 10 s | `ZELO_ALARME_VIGIA_S` |
| nenhum painel visível, mas há aparelho inscrito e "avisar quando o alarme arma/desarma" ligado | 30 s | `ZELO_ALARME_VIGIA_FUNDO_S` |
| ninguém interessado | **não lê (sem timer)** | — |

`0` numa variável desliga aquela leitura. O painel manda `ver` ao ficar visível e `sai` ao
ficar oculto; conexão fechada ou sem resposta ao pulso (30 s, sai em ~90 s) deixa de contar.

## Regras
- Um `setTimeout` por vez; a volta seguinte só é marcada quando a anterior termina.
- Conta a partir da última leitura boa de qualquer origem (painel que acabou de ler não lê
  de novo; quem volta depois de um tempo lê já).
- Leitura calada: sem "lendo…" na tela. Os painéis só recebem recado quando o estado, os
  setores anulados ou a falha mudam, ou uma vez por minuto (hora da leitura).
- Central ocupada com outro aparelho (0xE8): não é falha; lê na volta seguinte.
- Sem resposta: aviso na tela só na 3ª falha seguida; espera dobrando até 5 min.
- Comando em curso (armar/desarmar): a vigia pula a volta.
- Só lê (comando 0x5A). Nunca arma nem desarma.
- Resumo no log uma vez por hora (leituras, tempo médio, falhas, ocupadas, mudanças).

## Custo medido (11/10)
Central de verdade, 12 leituras: 244 ms cada (237–395), ≤ 10 ms de CPU → 0,1% de um núcleo a
10 s e 0,03% a 30 s. ~200 bytes por leitura, direto ao Cloud (não passa pelo site nem pelo
Tailscale). Produção com a vigia: gateway 0,0–0,2% de CPU, 52–56 MB.

## Como testar sem tocar na central de verdade
```
cd apps/gateway
node --experimental-transform-types test/central-falsa.ts 9915 9916
# outra janela: gateway de teste em outra porta e pasta de dados
ZELO_PORT=4801 ZELO_DADOS=<pasta> ZELO_ALARME_NUVEM=127.0.0.1:9915 ALARME_MAC=001122334455 ALARME_SENHA=1234 node dist/index.js
curl http://127.0.0.1:9916/armar      # faz as vezes do teclado do local
```
Rotas da central de mentira: `/armar`, `/desarmar`, `/ocupada`, `/livre`, `/muda`, `/volta`,
`/estado`. `test/leitura-real.ts` mede o tempo de leitura na central de verdade (só lê).
