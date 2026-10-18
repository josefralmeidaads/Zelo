# Passo a passo — ligar a licença do Zelo (no seu computador Windows)

Faça na ordem. Cada passo diz **onde** rodar. "Pasta do Zelo" = onde está o repositório (ex.:
`C:\Zelo`). Os comandos são para o **Prompt de Comando** (cmd), não o PowerShell, salvo onde indicado.

## 0. Antes de começar (uma vez)

1. Confira o Node (precisa ser 22.6 ou mais novo): `node -v`.
2. Confira o Git e que você está logado no GitHub (o mesmo usuário do repositório do Zelo): `git --version`.
3. Atualize o Zelo:
   ```bat
   cd C:\Zelo
   git checkout etapa_final
   git pull origin etapa_final
   pnpm install
   pnpm build
   ```
4. Crie um atalho para a ferramenta (vale só nesta janela do cmd; repita ao abrir outra):
   ```bat
   doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*
   ```
   Teste: `zl` (mostra a lista de comandos).

## 1. Criar a chave das licenças (uma vez só na vida)

```bat
zl chaves criar
```
- Digite uma senha com **pelo menos 12 caracteres** (não aparece na tela) e repita.
- Se aparecer "AVISO: o cofre do Windows (DPAPI) não respondeu", tudo bem: a chave fica protegida só
  pela senha.
- Ela fica em `%APPDATA%\zelo-licenca\` (fora do Zelo e fora do Git).

**Backup agora** (pendrive):
```bat
zl chaves exportar --para E:\zelo-chave-backup.pem
```
Guarde o pendrive num lugar e a senha em outro (cofre de senhas, papel guardado). Sem a chave e a
senha não dá para renovar nenhum cliente.

## 2. Criar a hospedagem grátis das licenças (GitHub Pages, uma vez)

1. No navegador, em github.com: **New repository** → nome `zelo-licencas` → **Public** → sem README
   → **Create repository**. (Os arquivos não têm nome nem dado pessoal do cliente.)
2. No cmd:
   ```bat
   cd C:\
   git clone https://github.com/SEU-USUARIO/zelo-licencas.git
   ```
3. Configure a ferramenta (troque `SEU-USUARIO` e o seu WhatsApp):
   ```bat
   zl config --contato "WhatsApp (11) 9XXXX-XXXX" --base https://SEU-USUARIO.github.io/zelo-licencas --publicar-dir C:\zelo-licencas
   ```
4. Primeira publicação (cria a pasta e manda ao GitHub):
   ```bat
   zl publicar
   cd C:\zelo-licencas
   git add -A
   git commit -m "inicio"
   git branch -M main
   git push -u origin main
   cd C:\Zelo
   ```
5. No GitHub, no repositório `zelo-licencas`: **Settings → Pages → Build and deployment → Source:
   Deploy from a branch → Branch: `main` / `(root)` → Save**. Em 1–2 minutos aparece o endereço
   `https://SEU-USUARIO.github.io/zelo-licencas/`.

## 3. Pôr a chave pública dentro do Zelo (uma vez)

```bat
cd C:\Zelo
zl chaves gravar-no-gateway
git add apps/gateway/src/licenca-chave.ts
git commit -m "Grava a chave pública das licenças"
git push origin etapa_final
```
(A chave pública pode ir ao Git sem problema: ela só confere, não assina.)

## 4. Cadastrar o cliente e a instalação

```bat
zl cliente novo --nome "Nome do cliente - local"
```
Anote o código `c_...` que aparece. Depois:
```bat
zl instalacao nova --cliente c_XXXXXXXX --valor 50
```
Ela mostra o cronograma (dia 8: ao vivo no celular; dia 16: avisos e fotos no celular; dia 31:
ajustes) e **duas linhas** como estas — copie para um bloco de notas:
```
ZELO_LICENCA_URL=https://SEU-USUARIO.github.io/zelo-licencas/l/XXXXXXXXXXXXXXXXXXXXXXXX.json
ZELO_LICENCA_INSTALACAO=i_XXXXXXXX
```
- Sem cláusula no contrato sobre avisos e fotos, use um cronograma só com o vídeo:
  `zl instalacao nova --cliente c_XXXXXXXX --valor 50 --etapas "7:video_remoto;30:ajustes"`
- Opcional: `--maquina NOME-DO-PC` prende a licença ao nome daquele Windows (avise o cliente).

## 5. Emitir a 1ª licença e publicar

Escolha até quando vale (ex.: um mês a partir de hoje):
```bat
zl emitir --instalacao i_XXXXXXXX --ate 2026-11-16
zl publicar --git
```
Espere 1–2 minutos (o GitHub Pages atualiza) e confira:
```bat
zl conferir https://SEU-USUARIO.github.io/zelo-licencas/l/XXXXXXXXXXXXXXXXXXXXXXXX.json --instalacao i_XXXXXXXX
```
Deve aparecer `OK: ... até 16/11/2026`.

## 6. Ligar no computador do Zelo (o das câmeras)

1. Atualize o código (traz a chave pública do passo 3):
   ```bat
   cd C:\Zelo
   git pull origin etapa_final
   ```
2. Abra o `.env` (na pasta do Zelo) no Bloco de Notas e cole no fim as **duas linhas** do passo 4.
   Salve.
3. Reinicie a produção (no **PowerShell**, na pasta do Zelo):
   ```powershell
   powershell -File scripts\reinicia-producao.ps1
   ```
4. Confira, uns 40 segundos depois:
   - no navegador: `http://127.0.0.1:4800/saude` → `"licenca": { "estado": "ativa", ... }`;
   - no painel: **Ajustes → Licença** → "Ativa", válida até a data que você emitiu;
   - as câmeras, o alarme e as zonas funcionando como antes.

Se a licença aparecer como "Aguardando a 1ª licença", espere 1 minuto ou toque **"Já paguei:
verificar agora"**. Se continuar, confira se o endereço no `.env` é exatamente o do `zl conferir`.

## 7. Todo mês

```bat
doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*
zl vencimentos
```
Quando o cliente pagar (Pix):
```bat
zl pagamento --instalacao i_XXXXXXXX --ref "pix 16/11"
zl renovar --instalacao i_XXXXXXXX
zl publicar --git
```
O Zelo do cliente reconhece sozinho (até 24 h se ainda não tinha vencido; ~1 min se já estava perto
do vencimento, em tolerância ou suspenso). O cliente também pode tocar em "Já paguei: verificar
agora" em Ajustes → Licença.

Outros: `zl listar` (todos os clientes), `zl historico` (tudo o que foi feito),
`zl revogar --instalacao i_X --motivo "..."` (encerrar contrato; depois `zl publicar --git`).

## 8. Antes de entregar o notebook ao cliente

Só se o notebook do Zelo for o mesmo computador onde você criou a chave. A chave tem que sair dele:

1. No **seu outro computador**, instale o Node 22 e o Git e clone o Zelo
   (`git clone https://github.com/josefralmeidaads/Zelo.git` e `git checkout etapa_final`).
2. Copie do notebook para o pendrive a pasta inteira `%APPDATA%\zelo-licenca` e cole em
   `%APPDATA%\zelo-licenca` do outro computador.
3. Nela, apague `chave-privada.dpapi` (só abre no Windows/usuário onde foi criado) e copie o backup do
   passo 1 (`zelo-chave-backup.pem`) para dentro com o nome `chave-privada.pem`.
4. No outro computador: `doskey zl=C:\Zelo\tools\licenca-admin\zelo-licenca.cmd $*` e `zl listar`
   (deve mostrar o cliente). Para conferir a chave sem mudar nada:
   `zl emitir --instalacao i_XXXXXXXX --ate 2026-11-16` (pede a senha do **backup**) e depois
   `zl publicar --git`. Funcionou: a chave está ali.
5. **Apague** `%APPDATA%\zelo-licenca` do notebook do cliente.
6. Deixe o cliente numa conta do Windows **sem administrador** (ele não mexe no `.env`).

Na dúvida em qualquer passo, o detalhe está em `tools/licenca-admin/README.md` e a política em
`docs/licenciamento.md`.
