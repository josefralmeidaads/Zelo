# Entrar por CHAVE no SSH desta máquina, sem senha nenhuma.
#
# POR QUE EXISTE (30/10/2026). A conta desta máquina é MicrosoftAccount. O SSH do Windows recusa
# a senha de conta Microsoft na maior parte dos casos — o registro do sshd mostrou
# "Failed password for ilumi" em todas as tentativas. Quem entra com PIN/Windows Hello muitas
# vezes nem tem uma senha que sirva. Chave resolve de vez, e ninguém digita senha em lugar nenhum.
#
# A PEGADINHA DO ADMINISTRADOR: no OpenSSH do Windows, conta que é administrador NÃO usa
# ~\.ssh\authorized_keys. A chave tem de ir para C:\ProgramData\ssh\administrators_authorized_keys,
# e esse arquivo só funciona se as permissões forem SOMENTE SYSTEM e Administradores — com
# qualquer outra permissão o sshd ignora o arquivo em silêncio e continua pedindo senha.
#
# Uso (PowerShell COMO ADMINISTRADOR, na raiz do projeto):
#   powershell -ExecutionPolicy Bypass -File scripts\ssh-chave.ps1
#       gera (se preciso) a chave DESTA máquina e autoriza ela mesma.
#   powershell -ExecutionPolicy Bypass -File scripts\ssh-chave.ps1 -ChavePublica "ssh-ed25519 AAAA... celular"
#       autoriza a chave de OUTRO aparelho (celular, outro PC). Cole a linha inteira do .pub.
#   powershell -ExecutionPolicy Bypass -File scripts\ssh-chave.ps1 -Listar
param([string]$ChavePublica, [switch]$Listar)

$ErrorActionPreference = "Stop"
$alvo = "$env:ProgramData\ssh\administrators_authorized_keys"
function Diz($t) { Write-Host "  $t" }
function Bem($t) { Write-Host "  $t" -ForegroundColor Green }
function Mal($t) { Write-Host "  $t" -ForegroundColor Red }

if ($Listar) {
  if (Test-Path $alvo) {
    Diz "chaves autorizadas em $alvo :"
    Get-Content $alvo | Where-Object { $_.Trim() } | ForEach-Object {
      $p = $_ -split ' '
      Diz "  - $($p[0]) ... $(if ($p.Count -ge 3) { $p[2] } else { '(sem comentário)' })"
    }
  } else { Diz "nenhuma chave autorizada ainda" }
  exit 0
}

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Mal "precisa de PowerShell COMO ADMINISTRADOR (grava em $env:ProgramData\ssh). NADA foi alterado."
  exit 1
}

Write-Host "`n  ===== SSH por chave, sem senha =====" -ForegroundColor White

# 1. de onde vem a chave pública
# Conferir o começo da linha NÃO basta: em 30/10 o dono colou o exemplo do próprio texto de ajuda
# ("ssh-ed25519 AAAA... celular") e o script aceitou, gravando lixo no arquivo de chaves. Aqui se
# confere o que importa: o miolo tem de ser base64 de verdade e carregar, no formato de fio do
# SSH (4 bytes de tamanho + nome), o MESMO tipo declarado no começo da linha.
function ChaveValida($linha) {
  $p = $linha.Trim() -split '\s+'
  if ($p.Count -lt 2) { return $false }
  try { $b = [Convert]::FromBase64String($p[1]) } catch { return $false }
  if ($b.Length -lt 32) { return $false }
  $n = [BitConverter]::ToInt32(@($b[3], $b[2], $b[1], $b[0]), 0)   # big-endian
  if ($n -le 0 -or $n -gt 64 -or $b.Length -lt (4 + $n)) { return $false }
  return ([Text.Encoding]::ASCII.GetString($b, 4, $n) -eq $p[0])
}

if ($ChavePublica) {
  $pub = $ChavePublica.Trim()
  if (-not (ChaveValida $pub)) {
    Mal "isso não é uma chave pública de verdade. NADA foi alterado."
    Diz "cole a LINHA INTEIRA do arquivo .pub do aparelho (uns 80 a 700 caracteres),"
    Diz "não o exemplo do texto de ajuda. No celular/PC, gere com: ssh-keygen -t ed25519"
    exit 1
  }
  Diz "usando a chave que você passou"
} else {
  $priv = "$env:USERPROFILE\.ssh\id_ed25519"
  if (-not (Test-Path "$priv.pub")) {
    New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.ssh" | Out-Null
    # Sem frase secreta: é chave de automação, para o Zelo voltar sozinho de longe. Ela vale
    # apenas dentro da tailnet (a porta 22 só aceita 100.64.0.0/10).
    ssh-keygen -t ed25519 -f $priv -N '""' -C "$env:USERNAME@$env:COMPUTERNAME-zelo" | Out-Null
    Bem "chave nova criada em $priv"
  } else {
    Diz "já existia uma chave em $priv"
  }
  $pub = (Get-Content "$priv.pub" -Raw).Trim()
}

# 2. acrescenta sem apagar as que já estão lá (outros aparelhos)
$linhas = @()
if (Test-Path $alvo) {
  $todas = @(Get-Content $alvo | Where-Object { $_.Trim() })
  $linhas = @($todas | Where-Object { ChaveValida $_ })
  # Limpa sozinho o que não for chave de verdade (o sshd ignora essas linhas, mas elas só
  # atrapalham quem for ler o arquivo depois).
  foreach ($ruim in ($todas | Where-Object { -not (ChaveValida $_) })) {
    Mal "linha invalida removida: $($ruim.Substring(0, [Math]::Min(40, $ruim.Length)))..."
  }
}
$impressao = ($pub -split ' ')[1]
if ($linhas | Where-Object { $_ -like "*$impressao*" }) {
  Diz "esta chave já estava autorizada"
} else {
  $linhas += $pub
  Bem "chave acrescentada"
}
# Sem BOM e sem CRLF estranho: o sshd lê este arquivo como texto puro e um BOM o quebra calado.
[IO.File]::WriteAllText($alvo, (($linhas -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))

# 3. permissões: SÓ SYSTEM e Administradores, senão o sshd ignora o arquivo em silêncio.
#    Por SID (S-1-5-18 = SYSTEM, S-1-5-32-544 = Administradores), porque o nome é traduzido.
icacls $alvo /inheritance:r /grant "*S-1-5-18:(F)" /grant "*S-1-5-32-544:(F)" | Out-Null
Bem "permissões ajustadas (só SYSTEM e Administradores)"

Diz ""
Diz "teste agora, da sua máquina:"
Diz "  ssh $env:USERNAME@$((& 'C:\Program Files\Tailscale\tailscale.exe' status --json 2>$null | ConvertFrom-Json).Self.DNSName -replace '\.$','') `"schtasks /run /tn Zelo`""
Diz ""
Diz "para autorizar o celular ou outro PC, gere a chave lá e traga a linha do .pub:"
Diz "  scripts\ssh-chave.ps1 -ChavePublica `"ssh-ed25519 AAAA... celular`""
Diz "ver o que está autorizado: scripts\ssh-chave.ps1 -Listar"
