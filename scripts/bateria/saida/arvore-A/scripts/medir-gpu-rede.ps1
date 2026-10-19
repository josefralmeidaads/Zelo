param([int]$Minutos = 30, [int]$Intervalo = 10, [string]$Saida = "gpu-rede.csv")
# GPU do detector (maior engine ocupada) e banda recebida pela interface do Tailscale
# (= vídeo puxado do DVR pela internet do cliente).
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
"t,gpu_detector,gpu_total,rx_mbps,tx_mbps" | Out-File $Saida -Encoding utf8
$ad = Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'Tailscale' -or $_.Name -match 'Tailscale' } | Select-Object -First 1
$s0 = Get-NetAdapterStatistics -Name $ad.Name; $t0 = Get-Date
$fim = (Get-Date).AddMinutes($Minutos)
while ((Get-Date) -lt $fim) {
  Start-Sleep $Intervalo
  $det = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -match 'zelo_detector' } | ForEach-Object ProcessId
  $eng = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine
  $max = { param($xs) ($xs | Group-Object { $_.Name -replace '^pid_\d+_', '' } | ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum } | Measure-Object -Maximum).Maximum }
  $gd = & $max ($eng | Where-Object { $det -contains [int]($_.Name -replace '^pid_(\d+)_.*', '$1') })
  $gt = & $max $eng
  $s1 = Get-NetAdapterStatistics -Name $ad.Name; $t1 = Get-Date; $dt = ($t1 - $t0).TotalSeconds
  $rx = ($s1.ReceivedBytes - $s0.ReceivedBytes) * 8 / $dt / 1e6
  $tx = ($s1.SentBytes - $s0.SentBytes) * 8 / $dt / 1e6
  "{0:HH:mm:ss},{1},{2},{3:N2},{4:N3}" -f $t1, [int]$gd, [int]$gt, $rx, $tx | Out-File $Saida -Append -Encoding utf8
  $s0 = $s1; $t0 = $t1
}
