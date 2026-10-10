# Briefing / spec: notificações push no celular

Estado: **implementado no branch `feat/push`** (rollback: tag `backup/2026-10-10-antes-push`).
Regras do usuário (10/10): **só com o alarme ARMADO** + **painel para escolher as câmeras que
avisam**; uma visita = um aviso, com foto e horário; nada de excesso da mesma pessoa. Requisitos do usuário: simples,
leve, performático, objetivo, legível; **sem afetar a rede das câmeras**; sem perder
desempenho nem precisão; uma notificação quando a pessoa aparece e outra quando sai (com o
tempo que ficou); foto nítida, com a pessoa perto; tocar abre as câmeras ao vivo.
Sem reconhecimento de roupa/rosto nem nada além de "pessoa".

## 1. Caminho escolhido: Web Push do próprio PWA

| opção | prós | contras | veredito |
|---|---|---|---|
| **Web Push (VAPID) do PWA** | já temos PWA + HTTPS (`tailscale serve`); sem conta, sem app extra, sem servidor a mais; tocar abre o painel ao vivo direto; padrão aberto | iPhone **não mostra imagem** em web push (só texto; precisa do PWA na tela inicial, iOS ≥ 16.4); payload ≤ 4 KB (a foto vai por URL) | **escolhido** |
| ntfy (auto-hospedado) | foto como anexo, apps Android/iOS | mais um processo rodando (dezenas de MB), app separado; iOS instantâneo depende do ntfy.sh | não (peso) |
| Telegram bot | foto aparece em qualquer celular; simples | fotos das câmeras do cliente passam pela nuvem do Telegram; tocar abre o Telegram, não o painel | só se a foto no iPhone for indispensável |

Fontes: [PWA push no iOS em 2026](https://webscraft.org/blog/pwa-pushspovischennya-na-ios-u-2026-scho-realno-pratsyuye?lang=en),
[OneSignal: web push no iOS](https://documentation.onesignal.com/docs/web-push-for-ios) (sem imagem no iOS),
[Braze: limite de 4 KB](https://braze.com/docs/help/help_articles/push/reducing_payload_size),
[ntfy auto-hospedado](https://akashrajpurohit.com/blog/selfhost-ntfy-for-push-notifications).

## 2. Por que não afeta a rede das câmeras

- O push sai **da internet deste PC** para o serviço de push do celular (FCM/Apple), ~1 KB
  por notificação. Não passa pelo relay do site.
- A foto é **do quadro que o detector já tem** (stream de detecção, já aberto): nenhuma
  conexão nova ao DVR, nenhuma inferência extra.
- O celular baixa a foto (~30–60 KB) do gateway pelo `tailscale serve`, só quando a
  notificação aparece (Android). Também não passa pelo site.

## 3. Lógica de evento (sem spam)

Por câmera com detecção ligada e "Pessoas" ligado:
- **Entrou**: PESSOA em ≥ 2 das últimas 3 inferências (corta falso positivo de 1 quadro).
- **Foto**: durante até 3 s após entrar, guarda o melhor quadro por
  `nº de pessoas` → `área das caixas` (mais perto) → `nitidez` (variância do Laplaciano no
  recorte; descarta tremido). Uma pessoa: recorte com margem em volta dela. **Várias pessoas
  no mesmo quadro**: recorte da união das caixas (todas na foto) e o texto diz "2 pessoas".
  JPEG ~640 px de largura, qualidade 75 (~30–60 KB), gravado em `.zelo-eventos/` (fora do git).
- **Saiu**: nenhuma PESSOA por 15 s → notificação "saiu · ficou 3 min 20 s" (sem foto).
- Volta em menos de 30 s depois de sair = mesma visita (não notifica de novo).
- Teto de segurança: no máximo 4 notificações por câmera a cada 10 min.
- **Quando notificar** (decisão do usuário, padrão sugerido): só com o **alarme armado**, ou
  por câmera escolhida. Rua (canal 1) com loja aberta teria dezenas por hora.

Texto (legível, curto):
- "Pessoa em Canal 1 · 18:42" / corpo "1 pessoa detectada" + foto (Android).
- "Saiu de Canal 1 · 18:45" / corpo "ficou 3 min 20 s".
- Tocar: abre o PWA em `/?vista=camera&cam=1` (ao vivo) e mostra a foto do evento no topo.

## 4. Peças

- **Detector** (`camera.py`): máquina de estados por câmera em cima das caixas que já existem;
  emite `{"type":"evento", channel, tipo:"entrou"|"saiu", ts, pessoas, duracaoS, jpeg?}`.
- **Gateway**: guarda as inscrições (`.zelo-push.json`, com as chaves VAPID geradas na 1ª vez),
  serve `/eventos/<id>.jpg`, envia o push. Implementação com `node:crypto` (ECDH P-256 +
  HKDF + AES-128-GCM, RFC 8291; JWT ES256 do VAPID, RFC 8292) — sem dependência nova.
- **Painel/PWA**: botão "Notificações" (pede permissão e inscreve este aparelho);
  `sw.js` trata `push` (mostra) e `notificationclick` (abre a câmera ao vivo).

## 5. Como medir o custo real (antes de ligar de vez)

1. **Quantas notificações**: rodar a máquina de estados offline nas gravações do DVR
   (`zelo_detector.avaliar`, modo eventos) de 8 min por câmera, dia e noite →
   notificações/hora estimadas por câmera. Ajustar regras se passar de ~6/h com alarme armado.
2. **Desempenho**: `scripts/ab-env.ps1 -Conjuntos 'ZELO_PUSH=0 ## ZELO_PUSH=1 ## …'`
   (A/B/A/B): detector e gateway iguais (critério: Δ ≤ 0,2 pt de CPU, ≤ 5 MB).
   Custo esperado: ~0,2 ms por inferência com pessoa (estado + nitidez num recorte), ~5 ms
   por evento (1 JPEG), 1 POST HTTPS por evento por aparelho.
3. **Rede do site**: `medir-gpu-rede.ps1` com e sem push — deve ser idêntico (nada passa por lá).
4. **Precisão**: conferir as fotos de 1 dia (nítidas? a pessoa está nelas?).

## 6. Riscos e limites

- iPhone: sem imagem na notificação (limite da Apple); a foto aparece ao tocar.
- Celular precisa do Tailscale ligado para abrir o painel e (Android) carregar a foto.
- Gateway desligado = sem notificação (não há servidor na nuvem, por desenho).

## 7. Como ficou (implementação)

- **Detector** `avisos.py` (`Presenca`): só nas câmeras marcadas (comando `avisar`). Entrou =
  PESSOA em 2 de 3 inferências; foto = melhor quadro dos primeiros 2 s (nº de pessoas → área ×
  nitidez), recorte da união das caixas, JPEG 640 px q80; saiu = 15 s sem pessoa; voltou em
  até 30 s = mesma visita; teto de 6 avisos/câmera em 10 min. Emite `PessoaMsg`.
- **Gateway** `avisos.ts` + `push.ts`: na entrada lê a central **só nessa hora** (cache 60 s,
  sem timer) e avisa se ARMADO; guarda a foto em `.zelo-eventos/` (máx. 200) e serve
  `/eventos/<visita>.jpg`; na saída troca a mesma notificação (mesma tag) **em silêncio** por
  "… · ficou 3 min". Web Push próprio com `node:crypto` (RFC 8291 + VAPID RFC 8292),
  validado contra o vetor de teste da RFC (`pnpm --filter @zelo/gateway test`). Chaves e
  aparelhos em `.zelo-push.json` (fora do git). `ZELO_AVISOS_SEMPRE=1` só para teste.
- **Painel**: link **avisos** ao lado de "agenda" (no controle do alarme): botão "Ativar avisos
  aqui" (pede permissão e inscreve o aparelho), "testar", "desativar"; chips com as câmeras que
  avisam (toque liga/desliga, salva na hora); textos para iPhone sem instalar, sem https e
  bloqueado. Tocar no aviso abre a câmera ao vivo com a foto do evento no topo.
- **Service worker**: no PC (localhost) só é registrado quando se ativa o aviso.

## 8. Pessoas e veículos (10/10, noite)

Por câmera: avisar de **Pessoas**, de **Veículos**, de **ambos** ou de **nenhum** (painel: uma
linha por câmera com dois botões). Mesmo padrão: só com alarme ARMADO, uma visita = um aviso,
saída em silêncio, teto por câmera e grupo. Texto: "Veículo em Canal 3 · 1 carro, 1 moto · 18:42".

**Veículo estacionado não avisa** (`Parados` em `avisos.py`): cada veículo é acompanhado por
sobreposição entre inferências (associação única — um carro passando na frente de um
estacionado não "rouba" a trilha dele); quem está na cena há 60 s, ou já estava quando a câmera
foi marcada (10 s de aquecimento), deixa de contar. Sem isso, a caminhonete parada da loja
deixaria o grupo "presente" para sempre e nenhum carro novo avisaria.
Testes: `apps/detector/tests/test_avisos.py` (9 casos, inclusive estacionado desde o início,
carro chegando com outro parado, carro que estaciona e carro passando na frente).
Id da visita: `<câmera>-<p|v>-<epoch ms>` (tag da notificação e nome da foto).
Fora do escopo por enquanto: aviso de veículo estacionado **saindo** (possível roubo).

## 9. "Sempre" por câmera (10/10, noite)

Pedido do usuário: avisar **também com o alarme desarmado**, mas só nas câmeras que ele escolher.
Cada câmera ganhou o botão **Sempre** (âmbar): marcado, os avisos dela saem desarmado (o gateway
nem consulta a central); sem ele, continua só com o alarme ARMADO. Aviso no painel quando há
alguma câmera com Sempre: "na rua, ~20–37 por hora". Custo: um booleano. Teste no gateway:
desarmado avisa só a câmera com Sempre (e sem consultar a central); armado avisa todas.
