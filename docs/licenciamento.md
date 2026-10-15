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

## O que PODE ser suspenso (só se o contrato disser, depois da tolerância)

| Recurso | Efeito | Exceção de segurança |
|---|---|---|
| `video_remoto` (padrão) | painel **fora** do computador do Zelo (celular pelo Tailscale) não recebe vídeo ao vivo; vê o aviso com o contato | a câmera que teve **alerta de zona nos últimos 10 min** continua ao vivo no celular |
| `avisos_objeto` (opcional) | os pushes "Pessoa/Veículo/Cachorro em …" (com o alarme armado) não saem | zonas, alarme e local sem câmera continuam |

`avisos_objeto` **exige revisão contratual**: a apresentação ao cliente promete "avisos no celular
com foto". A ferramenta do dono avisa ao emitir com ele. Sem cláusula clara, use só `video_remoto`.

## Estados

| Estado | Quando | O que o cliente vê | Suspenso |
|---|---|---|---|
| **ATIVA** | até 7 dias antes do vencimento | nada (seção "Licença" em Ajustes) | nada |
| **PRÓXIMA DO VENCIMENTO** | últimos 7 dias | faixa discreta no topo, que pode ser fechada | nada |
| **TOLERÂNCIA** | 7 dias depois do vencimento | faixa + 1 push por dia (9h–20h de Brasília) | nada |
| **SUSPENSA** | depois da tolerância, ou licença revogada | faixa vermelha com o contato; aviso no ao vivo do celular | só o que a licença lista (acima) |
| **RENOVADA** | licença nova com validade maior chega | faixa verde "Licença renovada" por 10 min | volta tudo **sem reiniciar e sem mexer em dados** |
| **SEM LICENÇA** | instalação nova, licença ainda não publicada | faixa com a data limite | nada nos 7 primeiros dias; depois só `video_remoto` |
| **Validação indisponível** (`semConexao`) | a consulta falha (sem internet, hospedagem fora) | "sem conexão agora: vale a última licença válida" | **não muda nada**; quem cruza o fim da tolerância sem conseguir consultar ganha +3 dias |

Sem internet não é inadimplência: a licença guardada (conferida pela assinatura a cada partida) vale.

## Como funciona

1. **Assinatura**: Ed25519 (`node:crypto`, OpenSSL). Assinado = `"zelo-licenca-v1\n" + dados em
   base64url`. O arquivo publicado é `{formato, dados, assinatura}`; os dados têm: id único da
   licença, instalação, cliente **pseudônimo** (`c_…`; o nome fica só no PC do dono), emissão,
   validade, plano, recursos contratados, versão do formato, política (aviso 7 d, tolerância 7 d,
   +3 d sem rede, 1 aviso/dia), lista de suspensão, contato, computador (opcional) e revogação.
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
