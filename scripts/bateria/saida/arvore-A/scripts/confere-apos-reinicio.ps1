# Conferência depois de reiniciar o PC: o Zelo subiu sozinho, o Tailscale está conectado e as
# câmeras estão chegando? Só LÊ — não mexe em nada. Pensado para o passo 5 do início automático
# (scripts\instala-servico.ps1 -AoLigar).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\confere-apos-reinicio.ps1
$ErrorActionPreference = "Continue"
$raiz = Split-Path -Parent $PSScriptRoot
$falhas = 0
function Diz($ok, $texto) {
  if ($ok) { Write-Host "  OK   $texto" -ForegroundColor Green }
  else { Write-Host "  FALHOU  $texto" -ForegroundColor Red; $script:falhas++ }
}

Write-Host "`n== Tarefa do Windows =="
$t = Get-ScheduledTask -TaskName Zelo -ErrorAction SilentlyContinue
if (-not $t) { Diz $false "a tarefa 'Zelo' não existe" }
else {
  $gatilhos = @($t.Triggers | ForEach-Object { $_.CimClass.CimClassName })
  Diz ($t.State -eq "Running") "tarefa Zelo: $($t.State)"
  Diz ($gatilhos -contains "MSFT_TaskBootTrigger") "gatilho de boot presente (gatilhos: $($gatilhos -join ', '))"
  Write-Host "       roda como: $($t.Principal.UserId) / $($t.Principal.LogonType)"
  $info = Get-ScheduledTaskInfo -TaskName Zelo
  Write-Host "       última execução: $($info.LastRunTime)"
}

Write-Host "`n== Tailscale =="
$svc = Get-Service Tailscale -ErrorAction SilentlyContinue
Diz ($svc -and $svc.Status -eq "Running") "serviço Tailscale: $(if ($svc) { $svc.Status } else { 'não encontrado' })"
$ts = "C:\Program Files\Tailscale\tailscale.exe"
if (Test-Path $ts) {
  $est = & $ts status --json 2>$null | ConvertFrom-Json
  Diz ($est.BackendState -eq "Running") "Tailscale conectado (BackendState: $($est.BackendState))"
}

Write-Host "`n== Processos do Zelo =="
$gw = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'dist[\\/]index' })
$det = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'zelo_detector' })
Diz ($gw.Count -ge 1) "gateway rodando ($($gw.Count) processo(s))"
Diz ($det.Count -ge 1) "detector rodando ($($det.Count) processo(s))"

Write-Host "`n== /saude =="
try {
  $s = Invoke-RestMethod "http://127.0.0.1:4800/saude" -TimeoutSec 15
  Diz $s.ok "gateway responde /saude"
  Diz ($s.detector_falou_ha_s -lt 15) "detector falou há $($s.detector_falou_ha_s) s (tem de ser poucos segundos)"
  Diz ($s.licenca.estado -eq "ativa") "licença: $($s.licenca.estado)"
  $paradas = @($s.cameras.PSObject.Properties | Where-Object { $_.Value.fase -ne "streaming" } | ForEach-Object { $_.Name })
  # canais sem detecção e ao vivo que ninguém abriu ficam "parado" de propósito
  $semVideo = @($paradas | Where-Object { $_ -match "/deteccao$" })
  Write-Host "       fora de streaming: $(if ($paradas) { $paradas -join ', ' } else { 'nenhuma' })"
  Diz ($semVideo.Count -le 2) "streams de detecção parados: $($semVideo.Count) (4/deteccao e 7/deteccao são normais)"
} catch {
  Diz $false "gateway não respondeu em 127.0.0.1:4800 ($($_.Exception.Message))"
}

Write-Host ""
if ($falhas -eq 0) {
  Write-Host "  TUDO OK: o Zelo subiu sozinho." -ForegroundColor Green
} else {
  Write-Host "  $falhas item(ns) com problema." -ForegroundColor Red
  Write-Host "  Para voltar ao início só por logon, num PowerShell COMO ADMINISTRADOR:"
  Write-Host "    schtasks /create /tn Zelo /xml `"$raiz\medicoes\2026-10-17_tarefa-zelo-antes\Zelo.xml`" /f"
}
exit $falhas
