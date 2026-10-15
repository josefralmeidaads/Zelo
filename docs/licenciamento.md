# Licenciamento do Zelo (assinatura mensal)

Controle comercial do direito de uso, **transparente**: o cliente vê a situação no painel, recebe
aviso antes de vencer, tem tolerância e um caminho claro para regularizar. Não é trava escondida:
não apaga nem cifra dado nenhum, não desliga o Windows, não para a proteção.

- Código: `apps/gateway/src/licenca.ts` (cliente), `tools/licenca-admin/` (dono).
- Testes: `apps/gateway/test/licenca.test.ts` (25), `scripts/bateria/licenca-ponta.mjs`,
  `scripts/e2e/licenca-painel.mjs`, `scripts/bateria/ab-licenca.mjs` (custo).
- Relatório da implantação e medidas: `docs/relatorio-2026-10-15-licenca.md`.

## O que NUNCA é suspenso (garantido no código, nem a licença consegue pedir)

| Sempre funciona | Por quê |
|---|---|
| Vídeo ao vivo e fotos **no computador do Zelo** | visualização local é proteção básica |
| Detecção (todas as câmeras escolhidas, todos os modelos) | tirar ou piorar a detecção reduz a segurança |
| **Zonas de invasão e campainha**: sirene no painel **e push no celular com foto** | proteção crítica prometida na apresentação |
| Alarme: armar/desarmar, agenda, aviso de armado/desarmado | proteção crítica |
| Aviso de "local sem câmera" | sem ele o cliente não sabe que está desprotegido |
| Painel de regularização, dados, configurações, fotos dos avisos | o cliente nunca perde nada |

A lista do que **pode** ser suspenso é fechada no código (`SUSPENSIVEIS`): qualquer outro nome dentro
de uma licença é ignorado (teste "suspensão só do que é suspensível").

## O que PODE ser suspenso: por etapas, conforme o atraso cresce

Escolha do dono (15/10): quanto mais tempo vencida, mais serviços ficam indisponíveis. Padrão
(dias **depois do vencimento**; as etapas acumulam):

| Quando | Fica indisponível | Exceção de segurança |
|---|---|---|
| dias 1–7 (tolerância) | nada | — |
| a partir do **dia 8** | `video_remoto`: ao vivo no celular (painel fora do computador do Zelo) | a câmera com **alerta de zona nos últimos 10 min** continua ao vivo no celular |
| a partir do **dia 16** | + `avisos_objeto`: pushes "Pessoa/Veículo/Cachorro em …" | zonas, alarme e local sem câmera continuam avisando |
| a partir do **dia 16** | + `fotos_remotas`: fotos das câmeras e fotos dos avisos no celular | foto do **alerta de zona** sempre abre; as fotos continuam guardadas no PC |
| a partir do **dia 31** | + `ajustes`: mudar configurações (modelo, detecção, avisos, zonas, agenda, vídeo, teto, "não é pessoa") | o que já está configurado continua valendo; **ligar uma zona**, armar/desarmar e inscrever aparelho continuam liberados |

As etapas vão **assinadas dentro da licença** (`etapas: [{dias, suspende}]`): dá para mudar por
cliente (`zl instalacao etapas --instalacao i_x --etapas "7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes"`),
mas o código só aceita os quatro nomes acima. Sem internet, cada etapa espera +3 dias. Licença
revogada: todas as etapas de uma vez. Instalação sem licença: as mesmas etapas contadas do dia em
que o licenciamento foi ligado. O painel e o aviso diário dizem **o que já saiu e o que sai a seguir,
com a data**.

`avisos_objeto` e `fotos_remotas` **exigem revisão contratual**: a apresentação ao cliente promete
"avisos no celular com foto". A ferramenta avisa ao emitir. Sem cláusula clara, tire-os das etapas.

## Estados

| Estado | Quando | O que o cliente vê | Suspenso |
|---|---|---|---|
| **ATIVA** | até 7 dias antes do vencimento | nada (seção "Licença" em Ajustes) | nada |
| **PRÓXIMA DO VENCIMENTO** | últimos 7 dias | faixa discreta no topo, que pode ser fechada | nada |
| **TOLERÂNCIA** | 7 dias depois do vencimento | faixa + 1 push por dia (9h–20h de Brasília) | nada |
| **SUSPENSA** | a partir da 1ª etapa (dia 8), ou licença revogada | faixa vermelha com o contato, o que está suspenso e o que sai a seguir | as etapas já alcançadas (acima) |
| **RENOVADA** | licença nova com validade maior chega | faixa verde "Licença renovada" por 10 min | volta tudo **sem reiniciar e sem mexer em dados** |
| **SEM LICENÇA** | instalação nova, licença ainda não publicada | faixa com a próxima etapa | nada nos 7 primeiros dias; depois as etapas padrão |
| **Validação indisponível** (`semConexao`) | a consulta falha (sem internet, hospedagem fora) | "sem conexão agora: vale a última licença válida" | **não muda nada**; cada etapa espera +3 dias enquanto a consulta falha |

Sem internet não é inadimplência: a licença guardada (conferida pela assinatura a cada partida) vale.

## Como funciona

1. **Assinatura**: Ed25519 (`node:crypto`, OpenSSL). Assinado = `"zelo-licenca-v1\n" + dados em
   base64url`. O arquivo publicado é `{formato, dados, assinatura}`; os dados têm: id único da
   licença, instalação, cliente **pseudônimo** (`c_…`; o nome fica só no PC do dono), emissão,
   validade, plano, recursos contratados, versão do formato, política (aviso 7 d, +3 d sem rede,
   1 aviso/dia), etapas de suspensão, contato, computador (opcional) e revogação.
2. **Chave**: a privada só no PC do dono (`%APPDATA%\zelo-licenca`, cifrada com senha — PKCS#8
   AES-256 — e, no Windows, também pelo cofre do usuário, DPAPI). A pública vai no gateway
   (`apps/gateway/src/licenca-chave.ts`). A ferramenta recusa guardar dados dentro do repositório.
3. **Distribuição** sem servidor pago: uma pasta estática (GitHub Pages, ou qualquer hospedagem de
   arquivos) com `l/<id opaco de 144 bits>.json`. Cada instalação só conhece o próprio endereço
   (no `.env`). Trocar de hospedagem = mudar `ZELO_LICENCA_URL`; a cripto não muda.
4. **Consulta** (só no gateway, nunca no detector): 30 s depois de subir; depois a cada 24 h; a cada
   60 s enquanto há renovação pendente (próxima, tolerância, suspensa, sem licença), com ETag (a
   resposta repetida é um 304 vazio). Falha: recuo exponencial com sorteio (60 s → 1 h). Botão
   "Já paguei: verificar agora" (no máx. 1 a cada 10 s). Só aceita licença com assinatura válida,
   desta instalação e **não mais velha** que a guardada; troca atômica do cache em disco.
5. **Relógio**: guarda a maior hora já vista; relógio voltado para trás não ressuscita licença
   vencida (`relogioAtrasado`). Relógio que pulou para a frente é corrigido pela hora do servidor
   na consulta seguinte.
6. **Caminho crítico**: nada roda por quadro, inferência ou push. O vídeo e os avisos só perguntam
   `permite()` (lista em memória, ~6 ns). Ver o custo medido no relatório.
7. **Auditoria**: `.zelo-licenca/auditoria.log` na pasta de dados do Zelo (aceita, recusada, estado
   mudou, relógio, aviso enviado), sem segredos: o endereço da licença sai mascarado.

## Limites (dito com franqueza)

- Quem tem **administrador** no computador do Zelo pode mexer no `.env` (`ZELO_LICENCA=0`) ou no
  programa. Nenhuma licença local resiste a isso; é por isso que o computador fica em **comodato**
  com o cliente numa conta **sem administrador** (ver `docs/cobranca.md`).
- **Duplicação da instalação**: copiar o `.env` para outro computador faz os dois valerem, porque
  não há servidor que conte cópias. Opcional e com o cliente sabendo: `--maquina NOME-DO-PC` na
  instalação fixa a licença ao nome do Windows (não é impressão digital de hardware).
- Apagar a pasta `.zelo-licenca` recomeça a carência de instalação nova (7 dias): mais um motivo para
  a conta do cliente não ser administradora.
- **Revogação**: o dono emite uma licença `revogada` e publica; vale na próxima consulta (até 24 h,
  ou na hora com "verificar agora"). Sem internet, o computador só a vê quando voltar.
- GitHub Pages é grátis, mas **grátis não é garantia de disponibilidade** (limite de uso aceitável,
  ~100 GB/mês de tráfego; quedas ocasionais). Hospedagem fora do ar não suspende ninguém: vale a
  última licença válida.
- O endereço da licença é público para quem o conhecer (é imprevisível, 144 bits). O arquivo não
  tem nome nem dado pessoal do cliente: só ids pseudônimos, datas, plano e o contato do dono.

## Ligar numa instalação

1. Dono: `chaves gravar-no-gateway` (uma vez, ver `tools/licenca-admin/README.md`), build e
   `scripts\reinicia-producao.ps1`. Sem chave pública no código, o licenciamento fica desligado.
2. Dono: `instalacao nova …` imprime as duas linhas do `.env` do cliente:
   `ZELO_LICENCA_URL=…` e `ZELO_LICENCA_INSTALACAO=…`.
3. `emitir` + `publicar --git`. O painel mostra "Licença ativa até …" em Ajustes.

## Desligar / desfazer

- Desligar numa instalação: apagar as duas linhas do `.env` (ou `ZELO_LICENCA=0`) e reiniciar.
  Tudo volta a funcionar como antes, sem licença.
- Desfazer o código: voltar ao commit `0cc8bb1` (o último antes da licença; `git checkout 0cc8bb1 -- .` ou `git revert` dos commits da licença).
