# Escotilha de emergência: consertar o Zelo de QUALQUER máquina, sem ir até o cliente.
#
# POR QUE EXISTE. O vigia (docs/specs/partida.md) já traz o Zelo de volta sozinho em ≤ 2 min, e
# com a tarefa sem janela não há o que o cliente feche. Isto é para o que o vigia NÃO cobre:
# olhar o registro, trocar uma linha do .env, rodar a busca de câmera, reinstalar a tarefa — de
# longe. Hoje, com o Zelo fora do ar, o painel não abre (ele É o Zelo) e não sobra nenhuma porta
# de entrada; o Tailscale sobe como serviço do Windows e fica de pé sozinho, então é nele que a
# escotilha se apoia.
#
# O QUE MUDA NA MÁQUINA (precisa de administrador, e é decisão do dono):
#   1. instala o OpenSSH Server, que é recurso do próprio Windows (nada de programa de fora, que
#      o Smart App Control poderia barrar — lição de 11/10);
#   2. põe o serviço "sshd" em automático e o inicia;
#   3. TROCA a regra de firewall que o Windows cria (porta 22 liberada para QUALQUER endereço) por
#      uma que só aceita a faixa da tailnet (100.64.0.0/10). Quem não está no seu Tailscale não
#      alcança a porta 22 desta máquina — nem na rede local do escritório, nem na internet.
#
# CUSTO: o sshd parado é um serviço ocioso (~3–5 MB, 0% de CPU). Não entra em caminho de vídeo,
# de detecção ou de aviso: zero efeito em desempenho. Ninguém conectado = custo zero.
#
# O QUE NÃO FAZ: não mexe em rota, em DNS nem em nada do Tailscale (regra do projeto); não toca
# no DVR nem na rede Intelbras; não guarda, não lê e não digita senha nenhuma.
#
# Uso (PowerShell COMO ADMINISTRADOR, na raiz do projeto):
#   powershell -ExecutionPolicy Bypass -File scripts\instala-ssh-tailscale.ps1 -Instalar
#   powershell -ExecutionPolicy Bypass -File scripts\instala-ssh-tailscale.ps1 -Remover
param([switch]$Instalar, [switch]$Remover, [int]$Porta = 22)

$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
$REGRA = "Zelo SSH (so pela tailnet)"
$REGRA_PADRAO = "OpenSSH-Server-In-TCP"
$FAIXA_TAILNET = "100.64.0.0/10"   # faixa que o Tailscale usa para os endereços da tailnet

function Diz($t) { Write-Host "  $t" }
function Bem($t) { Write-Host "  $t" -ForegroundColor Green }
function Mal($t) { Write-Host "  $t" -ForegroundColor Red }

if (-not $Instalar -and -not $Remover) {
  "Escolha o que fazer: -Instalar ou -Remover (ver o cabeçalho deste arquivo)."
  exit 1
}
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Mal "precisa de PowerShell COMO ADMINISTRADOR (instalar recurso do Windows e mexer no firewall). NADA foi alterado."
  exit 1
}

# ── Estado anterior em medicoes/, ANTES de mexer: regra do projeto para mudança no Windows ──
$pasta = Join-Path $raiz ('medicoes\' + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '_ssh-antes')
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
Get-Service sshd, ssh-agent -ErrorAction SilentlyContinue |
  Select-Object Name, Status, StartType | Out-String -Width 120 |
  Out-File (Join-Path $pasta 'servicos-antes.txt') -Encoding utf8
Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "*SSH*" } |
  Select-Object DisplayName, Enabled, Direction, Action, Profile | Out-String -Width 160 |
  Out-File (Join-Path $pasta 'firewall-antes.txt') -Encoding utf8
(Get-WindowsCapability -Online -Name "OpenSSH.Server*" | Select-Object Name, State | Out-String -Width 120) |
  Out-File (Join-Path $pasta 'recurso-antes.txt') -Encoding utf8
Diz "estado anterior guardado em $pasta"

# ───────────────────────────────── REMOVER ─────────────────────────────────
if ($Remover) {
  Write-Host "`n  ===== desfazendo a escotilha de SSH =====" -ForegroundColor White
  $svc = Get-Service sshd -ErrorAction SilentlyContinue
  if ($svc) {
    if ($svc.Status -eq "Running") { Stop-Service sshd -Force }
    Set-Service sshd -StartupType Disabled
    Bem "serviço sshd parado e desabilitado"
  } else { Diz "serviço sshd não existe (nada a parar)" }
  foreach ($n in @($REGRA, $REGRA_PADRAO)) {
    $r = Get-NetFirewallRule -DisplayName $n -ErrorAction SilentlyContinue
    if ($r) { Remove-NetFirewallRule -DisplayName $n; Bem "regra de firewall removida: $n" }
  }
  # As regras abertas que o -Instalar desligou ficam DESLIGADAS de proposito: religa-las aqui
  # reabriria a porta 22 para qualquer endereco justamente ao "desfazer".
  Diz "as regras abertas desligadas na instalacao continuam desligadas (religa-las reabriria a porta)"
  # O recurso do Windows fica instalado de propósito: tirá-lo pede reinício e não há ganho nenhum
  # em tirar, já que o serviço está parado e desabilitado e não há porta aberta no firewall.
  Diz "o recurso OpenSSH Server fica instalado, mas parado, desabilitado e sem porta no firewall"
  Write-Host ""
  Bem "pronto: ninguém mais entra por SSH nesta máquina"
  exit 0
}

# ───────────────────────────────── INSTALAR ─────────────────────────────────
Write-Host "`n  ===== escotilha de SSH, só pela tailnet =====" -ForegroundColor White

# 1. o sshd já está na máquina? Pode ter vindo por dois caminhos, e os dois servem: o recurso do
#    Windows (C:\Windows\System32\OpenSSH) ou o pacote da Microsoft pelo winget
#    (C:\Program Files\OpenSSH). O que importa daqui para a frente é o serviço "sshd".
$sshd = @("$env:SystemRoot\System32\OpenSSH\sshd.exe", "$env:ProgramFiles\OpenSSH\sshd.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if ($sshd -or (Get-Service sshd -ErrorAction SilentlyContinue)) {
  Diz "OpenSSH Server já está nesta máquina ($(if ($sshd) { $sshd } else { 'serviço sshd registrado' }))"
} else {
  # REINÍCIO PENDENTE trava o Add-WindowsCapability. Medido em 30/10 nesta máquina: ficou 10 min
  # sem sair do lugar, DismHost sem gastar CPU, com CBS RebootPending = True. Nesse caso nem
  # tenta — e reiniciar esta máquina NÃO é de graça: sem o -AoLigar, o Zelo só volta quando
  # alguém entra no Windows. O caminho do winget não passa pelo Windows Update nem pelo CBS.
  if (Test-Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending") {
    Mal "esta máquina tem reinício de manutenção PENDENTE: instalar pelo recurso do Windows vai travar."
    Diz "instale por fora do Windows Update e rode este script de novo:"
    Diz "  winget install --id Microsoft.OpenSSH.Preview --exact --accept-package-agreements --accept-source-agreements"
    Diz "NADA foi alterado."
    exit 1
  }
  $cap = Get-WindowsCapability -Online -Name "OpenSSH.Server*" | Select-Object -First 1
  if (-not $cap) { Mal "este Windows não oferece o recurso OpenSSH.Server. NADA foi alterado."; exit 1 }
  Diz "instalando o OpenSSH Server (recurso do Windows; de 1 a 5 min, a barra fica parada)..."
  Add-WindowsCapability -Online -Name $cap.Name | Out-Null
  Bem "OpenSSH Server instalado"
}

# 2. serviço em automático. O sshd escuta em todas as placas; quem restringe é o firewall (passo 3).
#    Amarrar o sshd ao IP do Tailscale por "ListenAddress" seria mais bonito, mas se o túnel ainda
#    não subiu quando o serviço inicia, o bind falha e o serviço morre na partida — justamente
#    quando a escotilha mais precisa estar de pé.
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
  Mal "o serviço 'sshd' não existe nem depois da instalação. NADA mais foi alterado."
  Diz "confira o que o instalador deixou em $env:ProgramFiles\OpenSSH e peça ajuda."
  exit 1
}
Set-Service sshd -StartupType Automatic
if ((Get-Service sshd).Status -ne "Running") { Start-Service sshd }
Bem "serviço sshd: $((Get-Service sshd).Status), partida automática"

# 3. firewall: a regra do Windows libera a porta 22 para QUALQUER endereço. Troca por uma que só
#    aceita a faixa da tailnet.
# NAO depender de nome (30/10): o recurso do Windows cria "OpenSSH-Server-In-TCP"; o pacote do
# winget cria "OpenSSH SSH Server Preview (sshd)", com remoto=Any. Confiar no nome deixou a porta
# 22 aberta para QUALQUER endereco, inclusive a rede 192.168.1.x das cameras. Agora se desliga
# toda regra de entrada que libere esta porta e nao seja a nossa, venha de onde vier.
# Vai da REGRA para o filtro de porta, nunca o contrario: canalizar
# Get-NetFirewallPortFilter | Get-NetFirewallRule devolve VAZIO nesta maquina (medido em 30/10),
# e um detector que nao acha nada aqui deixaria a porta 22 aberta em silencio.
# Filtrar por PARAMETRO (-Direction/-Enabled/-Action) devolvia VAZIO nesta maquina, e um detector
# cego aqui deixa a porta 22 aberta em silencio: foi assim que a regra "OpenSSH SSH Server (sshd)"
# passou despercebida. Filtra-se no Where-Object, que e o caminho medido como correto em 30/10.
$outras = @(
  Get-NetFirewallRule -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' -and $_.Enabled -eq 'True' -and $_.DisplayName -ne $REGRA
    } |
    Where-Object {
      $pf = $_ | Get-NetFirewallPortFilter -ErrorAction SilentlyContinue
      $pf -and (@($pf.LocalPort) -contains "$Porta")
    }
)
foreach ($o in $outras) {
  Disable-NetFirewallRule -Name $o.Name
  Diz "regra aberta desligada: $($o.DisplayName)"
}
if (-not $outras) { Diz "nenhuma outra regra abria a porta $Porta" }
$nossa = Get-NetFirewallRule -DisplayName $REGRA -ErrorAction SilentlyContinue
if ($nossa) { Remove-NetFirewallRule -DisplayName $REGRA }
New-NetFirewallRule -DisplayName $REGRA -Direction Inbound -Action Allow -Protocol TCP `
  -LocalPort $Porta -RemoteAddress $FAIXA_TAILNET -Profile Any `
  -Description "Zelo: SSH so para quem esta na tailnet (scripts\instala-ssh-tailscale.ps1)" | Out-Null
Bem "firewall: porta $Porta liberada SÓ para $FAIXA_TAILNET"

# 4. conferência: a porta responde no endereço do Tailscale?
$ts = "C:\Program Files\Tailscale\tailscale.exe"
$ip = $null; $nome = $null
if (Test-Path $ts) {
  $ip = (& $ts ip -4 2>$null | Select-Object -First 1)
  $nome = ((& $ts status --json 2>$null | ConvertFrom-Json).Self.DNSName -replace '\.$', '')
}
Write-Host ""
if ($ip) {
  $ok = Test-NetConnection $ip -Port $Porta -InformationLevel Quiet -WarningAction SilentlyContinue
  if ($ok) { Bem "porta $Porta respondendo em $ip" } else { Mal "porta $Porta NÃO respondeu em $ip" }
} else {
  Diz "não achei o endereço do Tailscale para conferir (o serviço do Tailscale está conectado?)"
}

Write-Host "`n  ===== como usar, de qualquer máquina da sua tailnet =====" -ForegroundColor White
$alvo = if ($nome) { "$env:USERNAME@$nome" } elseif ($ip) { "$env:USERNAME@$ip" } else { "$env:USERNAME@<ip-do-tailscale>" }
# SEM aspas simples em volta do caminho (30/10): digitado num PowerShell, o `ssh` recebia o
# caminho com as aspas DOBRADAS ('' ... '') e o PowerShell do outro lado respondia "Não há
# suporte para o formato do caminho dado". O caminho do projeto não tem espaço, então aspas não
# são necessárias. Se um dia a pasta tiver espaço, use `ssh --% ...` no PowerShell.
Diz "subir o Zelo na hora : ssh $alvo `"schtasks /run /tn Zelo`""
Diz "ver se está no ar    : ssh $alvo `"curl -s http://127.0.0.1:4800/saude`""
Diz "ver o registro       : ssh $alvo `"powershell -c Get-Content $raiz\logs\servico.log -Tail 40`""
Diz "conferir tudo        : ssh $alvo `"powershell -ExecutionPolicy Bypass -File $raiz\scripts\confere-apos-reinicio.ps1`""
Write-Host ""
Diz "entra com o usuário e a senha do Windows desta máquina. Para entrar por CHAVE (sem senha),"
Diz "ponha a sua chave pública em $env:USERPROFILE\.ssh\authorized_keys — pede um ajuste a mais"
Diz "no sshd_config para conta de administrador; peça que eu faço."
Diz "desfazer tudo        : scripts\instala-ssh-tailscale.ps1 -Remover"
