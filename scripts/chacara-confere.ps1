param([string]$Camera = "10.0.0.137")
# Conferência para ligar a câmera da chácara neste PC (docs/specs/camera-rtsp-propria.md).
# SÓ LÊ: não cria rota, não muda o Tailscale, não toca no .env. Diz em que pé está cada
# passo e mostra os comandos que faltam (quem roda é você, num PowerShell de administrador).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\chacara-confere.ps1
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$raiz = Split-Path $PSScriptRoot -Parent
function Porta([string]$h, [int]$p, [int]$ms = 2500) {
  $c = New-Object Net.Sockets.TcpClient
  try {
    $a = $c.BeginConnect($h, $p, $null, $null)
    if ($a.AsyncWaitHandle.WaitOne($ms) -and $c.Connected) { return $true }
    return $false
  } catch { return $false } finally { $c.Close() }
}
function Ok([bool]$v) { if ($v) { "[ok]  " } else { "[FALTA] " } }
$prefixo = ($Camera -split '\.')[0..2] -join '.'

"== 1. Rede deste PC"
$placa = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' -and $_.InterfaceAlias -ne 'Tailscale' } | Select-Object -First 1
if (-not $placa) { "[FALTA] sem rede: ligue o cabo (ou o Wi-Fi) e rode de novo."; exit 1 }
$ip = $placa.IPv4Address.IPAddress | Select-Object -First 1
$gw = $placa.IPv4DefaultGateway.NextHop | Select-Object -First 1
$naRede = $ip -like "$prefixo.*"
"      placa: $($placa.InterfaceAlias)   endereco: $ip   roteador: $gw"
(Ok $naRede) + "este PC esta na mesma rede da camera ($prefixo.x)"
if (-not $naRede) {
  "      Este PC nao esta na rede da camera. Na chacara ele recebe um endereco $prefixo.x;"
  "      aqui o resto da conferencia nao se aplica (e nada e testado, para nao bater na rede do escritorio)."
  exit 0
}

"== 2. Tailscale e cameras Intelbras"
$ts = (Get-NetAdapter -Name Tailscale -ErrorAction SilentlyContinue).Status -eq 'Up'
(Ok $ts) + "Tailscale ligado"
$dvr = (Get-Content (Join-Path $raiz ".env") -ErrorAction SilentlyContinue | Where-Object { $_ -match '^\s*DVR_HOST\s*=' } | Select-Object -First 1) -replace '^\s*DVR_HOST\s*=\s*', '' -replace '"', ''
if ($dvr) {
  $rotaDvr = (Find-NetRoute -RemoteIPAddress $dvr -ErrorAction SilentlyContinue | Select-Object -First 1).InterfaceAlias
  (Ok ($rotaDvr -eq 'Tailscale')) + "o DVR ($dvr) vai pelo Tailscale (esta indo por: $rotaDvr)"
  if ($rotaDvr -ne 'Tailscale') { "      Se voce desligou o accept-routes, religue: tailscale set --accept-routes=true" }
  elseif ($dvr -ne $Camera -and $dvr -ne $gw) { (Ok (Porta $dvr 554 4000)) + "o DVR responde na porta de video (554)" }
}

"== 3. Rotas so da camera e do roteador daqui (a rota mais especifica vence a do Tailscale)"
$alvos = @($Camera, $gw) | Where-Object { $_ -like "$prefixo.*" } | Select-Object -Unique
$faltam = @()
foreach ($a in $alvos) {
  $r = (Find-NetRoute -RemoteIPAddress $a -ErrorAction SilentlyContinue | Select-Object -First 1).InterfaceAlias
  $local = $r -eq $placa.InterfaceAlias
  (Ok $local) + "$a sai pela placa local (esta saindo por: $r)"
  if (-not $local) { $faltam += $a }
}
if ($faltam) {
  "      Rode num PowerShell de ADMINISTRADOR:"
  foreach ($a in $faltam) { "        New-NetRoute -DestinationPrefix $a/32 -InterfaceAlias `"$($placa.InterfaceAlias)`" -NextHop 0.0.0.0" }
  "      e rode esta conferencia de novo. (Desfazer: Remove-NetRoute -DestinationPrefix <endereco>/32 -Confirm:`$false)"
  exit 0
}

"== 4. A camera ($Camera)"
$rtsp = Porta $Camera 8554
(Ok $rtsp) + "porta 8554 (video RTSP) aberta"
"      porta 6688 (ONVIF): " + $(if (Porta $Camera 6688) { "aberta" } else { "fechada" })
$risco = @(); if (Porta $Camera 23 1500) { $risco += "23 (telnet)" }; if (Porta $Camera 1300 1500) { $risco += "1300 (comando sem senha)" }
if ($risco) { "      ATENCAO: portas de risco abertas na camera: $($risco -join ', '). Nao expor esta camera a internet." }
if ($rtsp) {
  "      Proximo passo: testar no VLC (Midia > Abrir Fluxo de Rede):"
  "        rtsp://admin:<senha de fabrica>@${Camera}:8554/profile0   e depois   /profile1"
  "      e chamar o Claude para a sonda e para ligar a camera no Zelo."
} else {
  "      A camera nao respondeu na 8554. Confira o endereco dela no app (Configuracoes de rede) e rode:"
  "        powershell -ExecutionPolicy Bypass -File scripts\chacara-confere.ps1 -Camera <endereco>"
}
