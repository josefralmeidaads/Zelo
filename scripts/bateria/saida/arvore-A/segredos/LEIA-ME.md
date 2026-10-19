# Segredos do Zelo (cifrados)

`zelo-segredos.tar.gpg` guarda, cifrados com gpg (AES-256) e a senha do dono, os arquivos que nunca podem
ficar abertos no git. Foi feito em 17/10/2026, antes de o PC do Zelo ir para o cliente.

| arquivo dentro | o que é |
|---|---|
| `.env` | configuração da produção: DVR, câmeras (com senha), alarme (MAC e senha da central), licença, ajustes |
| `.env.backup-*`, `.env.antes-*` | versões anteriores do `.env` |
| `.zelo-push.json` | chaves do push (VAPID, inclui a privada) e os aparelhos inscritos |
| `.dvr-encode-backup-30fps.txt` | backup da configuração de vídeo do DVR |
| `scripts/bateria/cert.pem`, `chave.pem`, `inscricao.json` | certificado e inscrição do push FALSO da bateria (teste) |

## Abrir

Precisa da senha (o dono a guarda junto da senha da chave das licenças). Num terminal Git Bash, na raiz do
projeto:

```bash
gpg -d segredos/zelo-segredos.tar.gpg > /tmp/zelo-segredos.tar
tar -tf /tmp/zelo-segredos.tar
tar -xf /tmp/zelo-segredos.tar -C <pasta onde quer os arquivos>
rm /tmp/zelo-segredos.tar
```

No PowerShell, o gpg do Git: `& 'C:\Program Files\Git\usr\bin\gpg.exe' -d segredos\zelo-segredos.tar.gpg`.

Extrair por cima de um Zelo em uso substitui o `.env` e as chaves do push: faça backup antes. Nunca faça
commit dos arquivos extraídos (o `.gitignore` já os bloqueia).
