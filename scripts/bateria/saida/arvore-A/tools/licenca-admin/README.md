# Licenças do Zelo — ferramenta do dono

Roda **só no seu computador** (Windows, Node 22.6 ou mais novo). Nunca no do cliente. Política e
estados: `docs/licenciamento.md`.

Nos exemplos, `zl` = `tools\licenca-admin\zelo-licenca.cmd` (na pasta do repositório).

## Uma vez só

1. **Chave**
   ```bat
   zl chaves criar
   ```
   Pede uma senha (mín. 12 caracteres). A chave fica em `%APPDATA%\zelo-licenca\`, cifrada com a
   senha e embrulhada pelo cofre do seu usuário do Windows (DPAPI).
   **Backup agora** (o `.dpapi` só abre no seu usuário, neste PC):
   ```bat
   zl chaves exportar --para E:\backup\zelo-chave.pem
   ```
   Guarde o pendrive e a senha separados. Perder os dois = não dá para renovar nenhuma licença (só
   trocando a chave e reinstalando a pública em todos os clientes).

2. **Hospedagem grátis (GitHub Pages)**: crie um repositório **novo e vazio** (ex.:
   `zelo-licencas`, pode ser público — os arquivos não têm dado pessoal), clone em
   `C:\zelo-licencas`, ative *Settings → Pages → Deploy from branch → main / (root)*.
   ```bat
   zl config --contato "WhatsApp (11) 9xxxx-xxxx" --base https://SEU-USUARIO.github.io/zelo-licencas --publicar-dir C:\zelo-licencas
   ```

3. **Chave pública no Zelo** (vai junto em toda versão do programa):
   ```bat
   zl chaves gravar-no-gateway
   ```
   Commit, build e `powershell -File scripts\reinicia-producao.ps1` em cada computador de cliente.

## Cliente novo

```bat
zl cliente novo --nome "Fulano - Chácara"
zl instalacao nova --cliente c_XXXX --valor 50
```
A segunda imprime duas linhas: cole no `.env` do computador do cliente (conta de administrador) e
reinicie o Zelo. Opções: `--maquina NOME-DO-PC` (licença só vale naquele Windows; combine com o
cliente) e `--etapas` (o que sai conforme o atraso; padrão
`"7:video_remoto;15:avisos_objeto,fotos_remotas;30:ajustes"` = dia 8 o ao vivo no celular, dia 16
avisos e fotos no celular, dia 31 os ajustes). Avisos e fotos só com cláusula no contrato. Para mudar
o cronograma depois: `zl instalacao etapas --instalacao i_XXXX --etapas "..."` e emitir/renovar.

```bat
zl emitir --instalacao i_XXXX --ate 2026-11-15
zl publicar --git
```

## Todo mês

```bat
zl vencimentos              :: o que vence nos próximos 10 dias (--dias 30 para mais)
zl pagamento --instalacao i_XXXX --ref "pix 15/10"
zl renovar --instalacao i_XXXX
zl publicar --git
```
`renovar` soma 1 mês ao vencimento atual (quem paga adiantado não perde dias; licença vencida há
mais de 7 dias renova a partir de hoje) e exige um pagamento registrado desde a última licença
(`--sem-pagamento` para cortesia). Depois do `publicar --git`, o Zelo do cliente reconhece em ~1 min
se ele estava perto do vencimento, em tolerância ou suspenso (medido: 52,7 s), ou em até 24 h se a
licença ainda estava ativa; o cliente também pode tocar "Já paguei: verificar agora" em Ajustes.

## Outros

```bat
zl listar                   :: todas as instalações, situação, último pagamento
zl historico                :: tudo o que foi feito (sem senha nem chave)
zl revogar --instalacao i_XXXX --motivo "contrato encerrado"
zl conferir https://SEU-USUARIO.github.io/zelo-licencas/l/XXXX.json --instalacao i_XXXX
```

## Segurança

- A pasta `%APPDATA%\zelo-licenca\` tem a chave e o cadastro (nomes dos clientes): não a ponha no
  OneDrive/Dropbox sem cifrar, nem no Git (a ferramenta recusa usar pasta dentro do repositório).
- `ZELO_LICENCA_SENHA` existe para automação; não deixe definida no Windows: digite a senha.
- O `cadastro.json.anterior` é a versão de um passo antes (desfazer um erro de digitação).
