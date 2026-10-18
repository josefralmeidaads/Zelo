# Guia completo da licença do Zelo

Primeira licença e renovação mensal, passo a passo, no seu computador e no do cliente.

Este guia junta tudo o que você precisa para cobrar a mensalidade do Zelo: preparar o seu computador
(uma vez), ligar um cliente novo (uma vez por cliente) e renovar todo mês. No fim há **prompts prontos
para colar no Claude Code** em cada máquina.

> **Dois computadores, dois papéis**
>
> - **Seu computador (o do dono):** guarda a chave que assina as licenças. Só nele se cria, renova ou
>   cancela licença. A chave **nunca** vai para o computador do cliente.
> - **Computador do cliente (o do Zelo, com as câmeras):** só recebe a licença. Ele consulta sozinho o
>   endereço da licença e mostra a situação em **Ajustes → Licença**.

**O que o cliente nunca perde, mesmo com a licença vencida:**

- vídeo e fotos no próprio computador do Zelo;
- detecção;
- zonas de invasão e campainha, com sirene e push com foto;
- alarme;
- aviso de local sem câmera;
- os dados dele.

A licença atrasada só desliga, por etapas, serviços de conforto:

| a partir do dia do atraso | desliga |
|---|---|
| 8 | ao vivo no celular |
| 16 | avisos de pessoa e veículo, e fotos no celular |
| 31 | mudar configurações |

A política completa está em `docs/licenciamento.md`.

---

## Links para baixar (só no seu computador, uma vez)

| programa | para quê | link |
|---|---|---|
| **Node.js 22 LTS** (22.6 ou mais novo) | roda a ferramenta das licenças | https://nodejs.org/pt-br/download |
| **Git para Windows** | baixa o Zelo e publica as licenças (já traz o gerenciador de login do GitHub) | https://git-scm.com/download/win |
| **pnpm** | instala as dependências do Zelo | https://pnpm.io/pt/installation (ou, no cmd: `npm install -g pnpm`) |
| **Conta no GitHub** | hospeda as licenças de graça (GitHub Pages) | https://github.com/signup |
| Ajuda do GitHub Pages | se algo no passo A5 não bater | https://docs.github.com/pt/pages/getting-started-with-github-pages/creating-a-github-pages-site |
| Código do Zelo | repositório | https://github.com/josefralmeidaads/Zelo |

### Baixar os guias

| o quê | link |
|---|---|
| **Tudo num arquivo só (.zip, MD + PDF)** | https://github.com/josefralmeidaads/Zelo/raw/feat/otimizacao-final/docs/zelo-guias-2026-10-17.zip |
| **Este guia da licença (PDF)** | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-licenca-completo.pdf |
| Este guia da licença (MD) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-licenca-completo.md |
| **Guia dos ícones da Área de Trabalho (PDF)** | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-atalhos-zelo.pdf |
| Guia dos ícones da Área de Trabalho (MD) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-atalhos-zelo.md |
| Instalação do zero | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/BRIEFING.md |

> O repositório é **privado**: abra os links já logado no GitHub. Os mesmos arquivos estão na pasta
> `docs\` do computador do Zelo.

No computador do cliente o Zelo já está instalado (ver `BRIEFING.md`). Para a licença, lá só é preciso o
que o Zelo já usa.

Instale o Node e o Git com as opções padrão (é só "Next" até o fim). Depois, **feche e abra** o Prompt de
Comando para ele achar os programas novos.

---

## PARTE A — Seu computador: preparar uma vez só

Os comandos são para o **Prompt de Comando (cmd)**: tecla Windows → digite `cmd` → Enter. Onde aparecer
`C:\Zelo`, use a pasta onde o Zelo ficar no seu computador.

### A1. Conferir os programas

```bat
node -v
git --version
pnpm -v
```

O Node tem de mostrar `v22.6` ou maior. Se algum comando "não for reconhecido", reinstale pelo link acima e
abra outro cmd.

### A2. Baixar o Zelo

```bat
cd C:\
git clone https://github.com/josefralmeidaads/Zelo.git
cd C:\Zelo
git checkout etapa_final
pnpm install
```

Na 1ª vez o Git abre uma janela para entrar no GitHub: entre com a sua conta, a dona do repositório.

Se o Zelo já estiver baixado, só atualize:

```bat
cd C:\Zelo
git checkout etapa_final
git pull origin etapa_final
pnpm install
```

### A3. Criar o atalho `zl` da ferramenta

```bat
doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*
zl
```

O `zl` sozinho mostra a lista de comandos. **O atalho vale só nessa janela:** repita a linha do `doskey`
sempre que abrir outro cmd.

### A4. Criar a chave das licenças (uma vez na vida)

```bat
zl chaves criar
```

1. Digite uma senha com **pelo menos 12 caracteres** e repita. Ela não aparece na tela enquanto você digita.
2. Se aparecer "AVISO: o cofre do Windows (DPAPI) não respondeu", está tudo bem: a chave fica protegida só
   pela senha.
3. A chave fica em `%APPDATA%\zelo-licenca\`, fora do Zelo e fora do Git.

**Faça o backup agora**, num pendrive (troque `E:` pela letra do pendrive):

```bat
zl chaves exportar --para E:\zelo-chave-backup.pem
```

Guarde o pendrive num lugar e a senha em outro (cofre de senhas ou papel guardado).
**Sem a chave e a senha juntas, não dá para renovar nenhum cliente.** Nunca ponha essa pasta no
OneDrive, no Dropbox nem no Git.

### A5. Criar a hospedagem grátis das licenças (GitHub Pages)

1. Em https://github.com/new crie o repositório:
   - nome `zelo-licencas`;
   - **Public**;
   - sem README;
   - clique em **Create repository**.

   Os arquivos de licença não têm nome nem dado pessoal do cliente.
2. No cmd, troque `SEU-USUARIO` pelo seu usuário do GitHub:
   ```bat
   cd C:\
   git clone https://github.com/SEU-USUARIO/zelo-licencas.git
   cd C:\Zelo
   ```
3. Configure a ferramenta com o seu usuário e o seu WhatsApp. É o contato que o cliente vê quando a licença
   atrasa:
   ```bat
   zl config --contato "WhatsApp (11) 9XXXX-XXXX" --base https://SEU-USUARIO.github.io/zelo-licencas --publicar-dir C:\zelo-licencas
   ```
4. Faça a primeira publicação:
   ```bat
   zl publicar
   cd C:\zelo-licencas
   git add -A
   git commit -m "inicio"
   git branch -M main
   git push -u origin main
   cd C:\Zelo
   ```
5. No GitHub, abra o repositório `zelo-licencas` e vá em **Settings → Pages → Build and deployment**. Escolha:
   - **Source:** Deploy from a branch;
   - **Branch:** `main` e `/(root)`.

   Clique em **Save**. Em 1–2 minutos aparece o endereço `https://SEU-USUARIO.github.io/zelo-licencas/`.

### A6. Pôr a chave pública dentro do Zelo (uma vez)

A chave **pública** só confere a licença; ela não assina. Pode ir para o código sem problema.

```bat
cd C:\Zelo
zl chaves gravar-no-gateway
git add apps/gateway/src/licenca-chave.ts
git commit -m "Grava a chave pública das licenças"
git push origin etapa_final
```

Pronto: o seu computador está preparado. A Parte A não se repete.

---

## PARTE B — Cliente novo, no seu computador (uma vez por cliente)

Abra o cmd e faça o atalho (`doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*`).

### B1. Cadastrar o cliente

```bat
zl cliente novo --nome "Nome do cliente - local"
```

Anote o código que aparece, `c_XXXXXXXX`. O nome fica só no seu computador e não vai para a licença.

### B2. Cadastrar a instalação (o computador do Zelo daquele cliente)

```bat
zl instalacao nova --cliente c_XXXXXXXX --valor 50
```

A ferramenta mostra o cronograma de etapas e **duas linhas** como estas. **Copie as duas para um bloco de
notas**: elas vão para o computador do cliente na Parte C.

```
ZELO_LICENCA_URL=https://SEU-USUARIO.github.io/zelo-licencas/l/XXXXXXXXXXXXXXXXXXXXXXXX.json
ZELO_LICENCA_INSTALACAO=i_XXXXXXXX
```

Opções:

- **Sem cláusula no contrato** sobre avisos e fotos no celular: use um cronograma só com o vídeo e os ajustes:
  ```bat
  zl instalacao nova --cliente c_XXXXXXXX --valor 50 --etapas "7:video_remoto;30:ajustes"
  ```
- `--maquina NOME-DO-PC` prende a licença ao nome daquele Windows. Avise o cliente se usar.

### B3. Registrar o 1º pagamento, emitir a 1ª licença e publicar

Escolha até quando a licença vale (exemplo: um mês a partir de hoje). A emissão pede a senha da chave
(a da A4).

```bat
zl pagamento --instalacao i_XXXXXXXX --valor 50 --ref "pix 16/10"
zl emitir --instalacao i_XXXXXXXX --ate 2026-11-16
zl publicar --git
```

### B4. Conferir a publicação

Espere 1–2 minutos (o GitHub Pages atualiza) e confira com o endereço da B2:

```bat
zl conferir https://SEU-USUARIO.github.io/zelo-licencas/l/XXXXXXXXXXXXXXXXXXXXXXXX.json --instalacao i_XXXXXXXX
```

Tem de aparecer `OK: ... até 16/11/2026`.

---

## PARTE C — Computador do cliente: ligar a licença (uma vez)

Faça no computador do Zelo, com uma conta de **administrador** (a sua, não a do cliente).

### C1. Atualizar o Zelo

Isso traz a chave pública da A6. Abra o **Prompt de Comando** na pasta do Zelo:

```bat
cd C:\Zelo
git pull origin etapa_final
```

### C2. Colar as duas linhas no `.env`

1. Abra o arquivo `.env` (na pasta do Zelo) no **Bloco de Notas**.
2. Cole **no fim** as duas linhas da B2 (`ZELO_LICENCA_URL=...` e `ZELO_LICENCA_INSTALACAO=...`).
3. Salve.

Não apague nem mude nenhuma outra linha: o `.env` tem as senhas das câmeras.

### C3. Reiniciar a produção

Abra o **PowerShell** na pasta do Zelo:

```powershell
powershell -File scripts\reinicia-producao.ps1
```

Ele constrói o Zelo, testa numa cópia isolada e só então reinicia.

### C4. Conferir, uns 40 segundos depois

1. No navegador, abra `http://127.0.0.1:4800/saude`. Tem de mostrar `"licenca": { "estado": "ativa", ... }`.
2. No painel do PC e no celular, abra **Ajustes → Licença**. Tem de mostrar "Ativa", válida até a data
   emitida.
3. Confira que as câmeras, o alarme e as zonas estão funcionando como antes.

Se aparecer **"Aguardando a 1ª licença"**:

- espere 1 minuto ou toque em **"Já paguei: verificar agora"**;
- se continuar, confira se o endereço no `.env` é exatamente o mesmo da B4.

### C5. Antes de entregar ao cliente

- Deixe o cliente numa conta do Windows **sem administrador**. Quem é administrador pode desligar a licença no
  `.env`.
- Se este computador for o mesmo onde você criou a chave, **a chave tem de sair dele** (Parte F, "Trocar a
  chave de computador").

---

## PARTE D — Todo mês: renovar (no seu computador)

No computador do cliente não se faz nada.

1. Abra o cmd e faça o atalho:
   ```bat
   doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*
   ```
2. Veja quem vence nos próximos 10 dias (use `--dias 30` para ver mais longe):
   ```bat
   zl vencimentos
   ```
   Para ver todos os clientes, com situação e último pagamento: `zl listar`.
3. Quando o cliente pagar, registre o pagamento:
   ```bat
   zl pagamento --instalacao i_XXXXXXXX --ref "pix 16/11"
   ```
4. Renove (pede a senha da chave):
   ```bat
   zl renovar --instalacao i_XXXXXXXX
   ```
   - Soma **1 mês ao vencimento atual**: quem paga adiantado não perde dias.
   - Vencida há mais de 7 dias, renova a partir de hoje.
   - Para pagar vários meses de uma vez, use `--meses 3`.
   - Só renova se houver pagamento registrado. Cortesia: `--sem-pagamento`.
5. Publique. Um comando só publica todas as renovações do dia:
   ```bat
   zl publicar --git
   ```
6. Se quiser, confira 1–2 minutos depois:
   ```bat
   zl conferir <endereço da licença> --instalacao i_XXXXXXXX
   ```

**Quando o cliente vê a renovação:**

- em ~1 minuto se a licença já estava perto do vencimento, em tolerância ou suspensa (medido: 53 s);
- em até 24 h se ainda estava longe do vencimento;
- na hora, se ele tocar em **"Já paguei: verificar agora"** em Ajustes → Licença.

Ao renovar, tudo volta **sem reiniciar e sem mexer em dados**: o painel mostra "Licença renovada" por 10 min.

---

## PARTE E — O que o cliente vê em cada situação

| situação | quando | o que aparece | o que desliga |
|---|---|---|---|
| Ativa | até 7 dias antes de vencer | nada (só em Ajustes → Licença) | nada |
| Próxima do vencimento | últimos 7 dias | faixa discreta no topo | nada |
| Tolerância | 7 dias depois de vencer | faixa e 1 push por dia (9h–20h) | nada |
| Suspensa | a partir do dia 8 de atraso | faixa vermelha com o seu contato | etapas (dia 8, 16, 31) |
| Sem internet | consulta falha | "sem conexão: vale a última licença" | nada; cada etapa espera +3 dias |
| Renovada | licença nova chega | faixa verde por 10 min | volta tudo |

---

## PARTE F — Situações especiais (no seu computador)

| quero… | comando |
|---|---|
| ver tudo o que foi feito | `zl historico` |
| encerrar um contrato | `zl revogar --instalacao i_X --motivo "contrato encerrado"` e depois `zl publicar --git` |
| mudar as etapas de um cliente | `zl instalacao etapas --instalacao i_X --etapas "7:video_remoto;30:ajustes"` e depois `zl renovar` (ou `zl emitir`) e `zl publicar --git` |
| emitir com data escolhida | `zl emitir --instalacao i_X --ate AAAA-MM-DD` e depois `zl publicar --git` |
| ver a chave pública | `zl chaves publica` |

### Trocar a chave de computador (ou tirá-la do notebook do cliente)

1. No computador novo:
   - instale o Node 22 e o Git (links no topo);
   - clone o Zelo: `git clone https://github.com/josefralmeidaads/Zelo.git`, depois `cd Zelo` e
     `git checkout etapa_final`.
2. Copie a pasta inteira `%APPDATA%\zelo-licenca` do computador antigo (pelo pendrive) para
   `%APPDATA%\zelo-licenca` do novo.
3. No novo:
   - apague `chave-privada.dpapi` (só abre no Windows onde foi criado);
   - copie o backup `zelo-chave-backup.pem` para dentro da pasta com o nome `chave-privada.pem`.
4. Teste: faça o atalho `doskey` e rode `zl listar` (deve mostrar os clientes).
5. Emita uma licença com a mesma data (`zl emitir --instalacao i_X --ate <a mesma data>`, com a senha do
   **backup**) e depois `zl publicar --git`. Se funcionou, a chave está ali.
6. **Apague** `%APPDATA%\zelo-licenca` do computador antigo.

### Perdi o computador

Com o pendrive do backup e a senha, faça a receita acima num computador novo. Sem os dois, é preciso criar
outra chave (A4 a A6) e refazer cada cliente (Partes B e C), porque a chave pública muda e o cadastro
das instalações se perdeu junto.

---

## PARTE G — Prompts para colar no Claude Code

O Claude **não digita senha**: quando um comando pedir a senha da chave, você digita no terminal. Os prompts
abaixo pedem que ele confira cada passo e pare se algo não bater.

### G1. Seu computador — preparar uma vez e ligar um cliente novo

```text
Você vai me guiar na licença do Zelo neste computador, que é o do DONO (onde fica a chave).
Siga docs/guia-licenca-completo.md, Partes A e B, um passo por vez, na ordem.
- Antes de cada passo, diga o que ele faz; rode você os comandos que não pedem senha e me mostre o resultado.
- Quando um comando pedir a senha da chave (chaves criar, chaves exportar, emitir, renovar), PARE e me
  diga o comando exato para eu digitar no meu terminal. Você nunca digita nem vê a senha.
- Confira os pré-requisitos (node -v ≥ 22.6, git, pnpm, login no GitHub) e me dê os links de download
  do guia se faltar algo.
- Se a Parte A já foi feita (zl listar mostra clientes, %APPDATA%\zelo-licenca tem a chave), pule para a B.
- Na B2, me mostre as duas linhas ZELO_LICENCA_URL e ZELO_LICENCA_INSTALACAO para eu levar ao cliente.
- Termine com zl conferir dando OK e um resumo: cliente, instalação, validade, endereço.
Não mude a regra da licença (etapas e o que nunca é suspenso) sem me perguntar.
```

### G2. Computador do cliente — ligar a licença

```text
Este é o computador do Zelo de um cliente (o das câmeras). Vou ligar a licença dele.
Siga docs/guia-licenca-completo.md, Parte C. Regras:
- git pull origin etapa_final; não mexa em nenhuma outra linha do .env (tem senhas das câmeras) e
  nunca imprima o .env. Eu colo as duas linhas ZELO_LICENCA_URL e ZELO_LICENCA_INSTALACAO; você só
  confere que existem (sem mostrar o valor inteiro).
- Reinicie só com: powershell -File scripts\reinicia-producao.ps1
- Confira /saude (licenca.estado = "ativa"), que o detector gasta CPU e que chega quadro das câmeras,
  e me peça para olhar Ajustes → Licença no PC e no celular.
- Confirme que a pasta %APPDATA%\zelo-licenca NÃO tem chave privada neste computador; se tiver, pare e
  me avise (Parte F do guia).
- Não mexa no DVR, na rede, no Tailscale nem nas câmeras.
```

### G3. Todo mês — renovar (no seu computador)

```text
Renovação mensal das licenças do Zelo, neste computador do dono. Siga docs/guia-licenca-completo.md,
Parte D:
1) Faça o atalho zl e rode zl vencimentos --dias 15 e zl listar; me mostre quem vence e quem está atrasado.
2) Para cada cliente que eu disser que pagou: zl pagamento --instalacao i_X --ref "<o que eu disser>".
3) zl renovar --instalacao i_X pede a senha: me dê o comando para EU digitar no meu terminal.
4) Depois de todas: zl publicar --git e, 2 minutos depois, zl conferir de cada um.
5) Resumo final: cliente, nova validade, e o lembrete de que o cliente pode tocar "Já paguei: verificar
   agora" em Ajustes → Licença.
```

---

## Resumo de uma página

| quando | onde | comandos |
|---|---|---|
| uma vez | seu PC | instalar Node, Git, pnpm → `git clone` Zelo → `pnpm install` → `zl chaves criar` → `zl chaves exportar` → repositório `zelo-licencas` + `zl config` + `zl publicar` + Pages → `zl chaves gravar-no-gateway` + push |
| cliente novo | seu PC | `zl cliente novo` → `zl instalacao nova` (anotar as 2 linhas) → `zl pagamento` → `zl emitir --ate` → `zl publicar --git` → `zl conferir` |
| cliente novo | PC do cliente | `git pull origin etapa_final` → 2 linhas no fim do `.env` → `reinicia-producao.ps1` → `/saude` "ativa" → Ajustes → Licença → conta sem administrador |
| todo mês | seu PC | `zl vencimentos` → `zl pagamento` → `zl renovar` → `zl publicar --git` |
| todo mês | PC do cliente | nada (ou "Já paguei: verificar agora") |

Detalhes técnicos:

- política: `docs/licenciamento.md`;
- ferramenta: `tools/licenca-admin/README.md`;
- testes e medidas: `docs/relatorio-2026-10-15-licenca.md`.
