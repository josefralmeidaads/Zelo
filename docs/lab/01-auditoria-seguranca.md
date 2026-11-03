# Matheus Lab — 01. Auditoria de segurança (GATE 1)

Data: 03/11/2026. Branch auditada: `computador_jose` (`b072ffd`), com histórico e remotas.
Método: varredura dos arquivos rastreados comparando com os valores do `.env` **em memória**,
sem imprimir nada; só nomes de variável, tamanho e arquivo. Valor nenhum aparece aqui.

Nenhuma ação destrutiva foi executada (sem reescrever histórico, `push --force`, revogar ou
trocar senha). Todas abaixo dependem de **decisão humana**.

## P0

### P0-1. `.env` real, 7 backups e `.env.zip` rastreados no git
- Entraram em `d997be3` (29/10), com a mensagem *"Poe as .env no git a pedido do dono"* e o
  aviso registrado. **Decisão do dono, documentada.** O repositório é **privado**.
- Estão em `origin/computador_jose`, `origin/feat/partida-sem-janela` e `origin/feat/rede-local`.
- O `.env` traz `DVR_USER/DVR_PASSWORD`, `ALARME_SENHA` (4 dígitos), `ALARME_MAC`, credenciais
  RTSP das câmeras 5–8, hosts e a instalação da licença.
- O `.env.zip` traz também `.zelo-push.json` (**chave VAPID privada** do push), o backup de
  configuração do DVR (`.dvr-encode-backup-30fps.txt`) e o estado (`.zelo-estado.json*`).
- Risco: quem tiver acesso ao repositório (um colaborador, uma chave SSH vazada, um clone esquecido
  numa máquina) fica com o DVR, as câmeras, a **central de alarme** e o envio de push.
- **Efeito no laboratório:** a `lab/matheus-vm` nasce da `computador_jose` e carrega tudo isso.
  Copiar o repositório inteiro para a VM levaria credenciais reais para dentro dela, e o plano
  (§21) proíbe. Ver a decisão G06 em `00-grill-results.md`.
- Se o dono quiser desfazer: **primeiro** trocar as senhas (DVR, câmeras, central) e gerar uma
  VAPID nova (os celulares precisam se inscrever de novo); **depois** reescrever o histórico e
  dar `push --force` em todas as remotas. Na ordem inversa, as senhas antigas continuam valendo.

### P0-2. Senha real da câmera da Chácara num guia versionado
- `docs/passo-a-passo-chacara.md` contém o valor real da senha do RTSP da câmera 5.
- No histórico desde `64d7f11`, presente em **24 branches remotas**.
- Fora do `.env`, e foi isso que a regra do CLAUDE.md quis evitar.

### P0-3. Senha do DVR em log sem máscara
- `scripts/bateria/saida/grava-c12.log` (commit `ed86dbb`, em 3 remotas) contém o valor real
  de `DVR_PASSWORD`.
- Isso também é **bug de código**: a ferramenta que gerou o log imprimiu a URL sem máscara.
  Candidato a ticket TDD (reproduzir → máscara → regressão), como manda o §35.

## P1 / P2

- **P2. `memory.md`** traz MACs, IPs internos, nomes de máquina e o nome da conta da tailnet.
  Não é senha, mas a regra *"nunca commitar host"* do CLAUDE.md cobre isso.
- **OK** `segredos/zelo-segredos.tar.gpg`: cifrado (AES-256, senha do dono). Não foi aberto.
- **OK** `docs/zelo-guias-2026-10-17.zip`: nenhum `.env`, push ou senha entre os nomes.
- **OK** testes do detector (`test_busca.py`, `test_config.py`…): só credenciais de exemplo, que
  não batem com nenhum valor real.
- **OK** nenhuma chave privada PEM/OpenSSH em arquivo rastreado.
- Primeira varredura (frouxa): 32 arquivos "batiam". Eram o PIN de 4 dígitos coincidindo com
  números de medida, como o `memory.md` já previa. A varredura estrita (PIN só junto de
  `senha=`/`password=`) deixou só P0-2 e P0-3.

## Regras para o laboratório (derivadas)

1. Nada de `.env*`, `segredos/`, `.zelo-push.json`, `.zelo-*` ou `logs/` vai para a VM. O código
   entra por lista de permissão (`git archive` de caminhos escolhidos), nunca por cópia da pasta.
2. O `.env` da VM é gerado pelo laboratório, com credenciais **de mentira**.
3. Toda subida em modo LAB confere que nenhum valor real está presente (conferência por hash,
   sem guardar o valor).
4. Relatórios do laboratório passam pela mesma varredura estrita antes do commit.

## Perguntas para o dono / ChatGPT

`CHATGPT_REVIEW_NEEDED` — **SEC-1**: manter a decisão de 29/10 (`.env` no repositório privado)
ou voltar ao cofre `.gpg`? Evidência: P0-1 a P0-3. Alternativas: (a) manter e só apagar P0-2 e
P0-3 daqui para frente; (b) trocar as senhas e a VAPID e depois reescrever o histórico; (c) manter
tudo. Pergunta objetiva: o ganho de não precisar da senha do `.gpg` compensa ter a central de
alarme e a VAPID em texto puro em 3 remotas?
