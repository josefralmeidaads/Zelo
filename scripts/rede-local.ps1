# Tira o Tailscale do caminho das câmeras que estão NA MESMA REDE desta máquina (20/10).
#
# Por que existe: o Tailscale aceita as rotas anunciadas pelos subnet routers e elas ganham do
# caminho direto (a interface do Tailscale tem métrica 5; a placa de rede, 35/40, e um /32 ganha
# de qualquer /24 local). Resultado medido em 20/10: o DVR, que está ao lado, era alcançado em
# 28,1 ms dando a volta pelo túnel, contra 14,7 ms direto — e dependia de outro PC estar ligado.
#
# O Zelo NÃO faz isto sozinho: mexer em rota é mudança do Windows e a tarefa "Zelo" roda com
# privilégio limitado, de propósito. Quem roda é o dono, vendo o que muda.
#
#   powershell -File scripts\rede-local.ps1            # mostra o que faria (não muda nada)
#   powershell -File scripts\rede-local.ps1 -Aplicar   # aplica (pede administrador)
#   powershell -File scripts\rede-local.ps1 -Desfazer  # tira as rotas que este script pôs
#
# O estado anterior vai para medicoes\<data>_rotas\antes.txt. As rotas NÃO são persistentes
# (sem -p): um reinício do Windows já desfaz tudo.
param(
  [string[]] $Enderecos = @(),   # vazio = lê do .env (DVR_HOST) e das ZELO_RTSP_*/ZELO_HOSTS_*
  [switch]  $Aplicar,
  [switch]  $Desfazer
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$marca = Join-Path $raiz '.zelo-rotas-locais.json'   # o que este script pôs (para desfazer)

function Elevado {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ── endereços das câmeras ────────────────────────────────────────────────────────────────
function EnderecosDoEnv {
  $env_ = Join-Path $raiz '.env'
  if (-not (Test-Path $env_)) { return @() }
  $achados = New-Object System.Collections.Generic.List[string]
  foreach ($linha in Get-Content $env_) {
    if ($linha -match '^\s*#') { continue }
    if ($linha -match '^\s*DVR_HOST\s*=\s*(.+)$') {
      foreach ($h in ($matches[1] -split '[,; ]')) { if ($h.Trim()) { $achados.Add($h.Trim()) } }
    }
    # endereço dentro de uma URL RTSP, sem levar junto usuário e senha
    if ($linha -match '^\s*ZELO_RTSP_\d+\s*=') {
      foreach ($m in [regex]::Matches($linha, 'rtsps?://(?:[^@/\s"]*@)?([0-9]{1,3}(?:\.[0-9]{1,3}){3})')) {
        $achados.Add($m.Groups[1].Value)
      }
    }
    if ($linha -match '^\s*ZELO_HOSTS_\d+\s*=\s*"?([^"]+)"?\s*$') {
      foreach ($h in ($matches[1] -split '[,; ]')) { if ($h.Trim()) { $achados.Add($h.Trim()) } }
    }
  }
  $achados | Select-Object -Unique
}

if (-not $Enderecos -or $Enderecos.Count -eq 0) { $Enderecos = @(EnderecosDoEnv) }
$Enderecos = @($Enderecos | Where-Object { $_ -match '^\d{1,3}(\.\d{1,3}){3}$' } | Select-Object -Unique)

# ── desfazer ─────────────────────────────────────────────────────────────────────────────
if ($Desfazer) {
  if (-not (Test-Path $marca)) { Write-Output 'Nada a desfazer: este script não pôs nenhuma rota.'; exit 0 }
  if (-not (Elevado)) { Write-Output 'Abra o PowerShell como administrador para desfazer.'; exit 1 }
  $postas = (Get-Content $marca -Raw | ConvertFrom-Json).rotas
  foreach ($r in $postas) {
    try {
      Remove-NetRoute -DestinationPrefix "$($r.ip)/32" -InterfaceIndex $r.ifIndex -Confirm:$false -ErrorAction Stop
      Write-Output "tirada a rota de $($r.ip)"
    } catch { Write-Output "rota de $($r.ip) já não existia" }
  }
  Remove-Item $marca -Force
  Write-Output 'Pronto: tudo como era antes.'
  exit 0
}

# ── o que daria para melhorar ────────────────────────────────────────────────────────────
# Origem que o Windows usaria hoje, e as placas de rede locais (sem o Tailscale, 100.64/10).
$locais = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notmatch '^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|169\.254\.)' } |
  Select-Object IPAddress, InterfaceIndex, InterfaceAlias

$plano = @()
foreach ($ip in $Enderecos) {
  $rota = Find-NetRoute -RemoteIPAddress $ip -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $rota) { continue }
  $pelo_tunel = $rota.IPAddress -match '^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.'
  if (-not $pelo_tunel) {
    Write-Output ("{0,-16} já vai direto (por {1})" -f $ip, $rota.IPAddress)
    continue
  }
  # Dá para chegar nele preso a alguma placa local? (TCP na 554; é o mesmo teste do rede.py)
  $achou = $null
  foreach ($l in $locais) {
    $t = [System.Net.Sockets.TcpClient]::new()
    try {
      $t.Client.Bind([Net.IPEndPoint]::new([Net.IPAddress]::Parse($l.IPAddress), 0))
      if ($t.ConnectAsync($ip, 554).Wait(1500)) { $achou = $l; break }
    } catch { } finally { $t.Close() }
  }
  if (-not $achou) {
    Write-Output ("{0,-16} só existe pelo Tailscale (nada a fazer: ela é de outro lugar)" -f $ip)
    continue
  }
  # Na mesma sub-rede da placa, a rota é "na própria rede" (0.0.0.0); fora dela, pelo roteador.
  $mascara = (Get-NetIPAddress -IPAddress $achou.IPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
              Select-Object -First 1).PrefixLength
  $mesmaRede = $false
  if ($mascara) {
    $bits = [BitConverter]::ToUInt32([Net.IPAddress]::Parse($achou.IPAddress).GetAddressBytes()[3..0], 0)
    $alvo = [BitConverter]::ToUInt32([Net.IPAddress]::Parse($ip).GetAddressBytes()[3..0], 0)
    $mask = if ($mascara -eq 0) { 0 } else { [uint32]([uint32]::MaxValue -shl (32 - $mascara)) }
    $mesmaRede = ($bits -band $mask) -eq ($alvo -band $mask)
  }
  $gw = if ($mesmaRede) { $null } else {
    (Get-NetRoute -DestinationPrefix '0.0.0.0/0' -InterfaceIndex $achou.InterfaceIndex -ErrorAction SilentlyContinue |
     Sort-Object RouteMetric | Select-Object -First 1).NextHop
  }
  $plano += [pscustomobject]@{ ip = $ip; ifIndex = $achou.InterfaceIndex; placa = $achou.InterfaceAlias; gw = $gw }
  Write-Output ("{0,-16} DANDO A VOLTA pelo Tailscale; responde direto por {1} ({2})" -f $ip, $achou.IPAddress, $achou.InterfaceAlias)
}

if ($plano.Count -eq 0) { Write-Output "`nNada a mudar."; exit 0 }

Write-Output "`nO que seria feito (rota de host, não persistente — some no próximo reinício):"
foreach ($p in $plano) {
  $via = if ($p.gw) { "pelo roteador $($p.gw)" } else { 'na própria rede' }
  Write-Output ("  $($p.ip)/32 $via, saindo por $($p.placa) — métrica 1 (ganha da do Tailscale)")
}

if (-not $Aplicar) {
  Write-Output "`nIsto foi só a prévia. Para aplicar: powershell -File scripts\rede-local.ps1 -Aplicar"
  exit 0
}
if (-not (Elevado)) { Write-Output "`nAbra o PowerShell como administrador para aplicar."; exit 1 }

# ── aplicar, guardando o antes ───────────────────────────────────────────────────────────
$pasta = Join-Path $raiz ("medicoes\" + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '_rotas')
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
Get-NetRoute -AddressFamily IPv4 | Sort-Object DestinationPrefix |
  Format-Table DestinationPrefix, NextHop, RouteMetric, InterfaceMetric, InterfaceAlias -AutoSize |
  Out-String -Width 200 | Out-File (Join-Path $pasta 'antes.txt') -Encoding utf8
Write-Output "estado anterior guardado em $pasta\antes.txt"

$postas = @()
foreach ($p in $plano) {
  $nh = if ($p.gw) { $p.gw } else { '0.0.0.0' }
  try {
    New-NetRoute -DestinationPrefix "$($p.ip)/32" -InterfaceIndex $p.ifIndex -NextHop $nh -RouteMetric 1 -ErrorAction Stop | Out-Null
    $postas += $p
    Write-Output "posta a rota de $($p.ip)"
  } catch { Write-Output "não deu para pôr a rota de $($p.ip): $($_.Exception.Message)" }
}
@{ quando = (Get-Date).ToString('s'); rotas = $postas } | ConvertTo-Json -Depth 4 | Out-File $marca -Encoding utf8

Write-Output "`nConfira no painel (Ajustes > Rede das câmeras, botão 'Testar os endereços agora'):"
Write-Output "o 'dando volta pelo Tailscale' deve sumir. Para voltar atrás: -Desfazer (ou reiniciar o Windows)."
