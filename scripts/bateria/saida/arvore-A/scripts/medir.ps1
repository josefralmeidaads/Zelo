param([int]$Minutos = 30, [int]$Intervalo = 10, [string]$Saida = "medir.csv")
# CPU por processo da cadeia Zelo (turbo/pnpm/node/uv/python + Edge do painel) e CPU/RAM da máquina.
# Contador de CPU via WMI porque os nomes do Get-Counter estão em português.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\medir.ps1 -Minutos 30 -Saida medir.csv
# Cultura invariável: em pt-BR o decimal sai com vírgula e quebra as colunas do CSV.
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$ncpu = [Environment]::ProcessorCount
"t,maquina_cpu,ram_livre_mb,detector_cpu,detector_mb,gateway_cpu,gateway_mb,cadeia_mb,edge_cpu,edge_mb" | Out-File $Saida -Encoding utf8
function Arvore {
  $all = Get-CimInstance Win32_Process
  $raiz = $all | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'start\.cmd' } | Select-Object -First 1
  $ids = @{}; if ($raiz) { $ids[[int]$raiz.ProcessId] = $true }
  do { $n = $ids.Count; foreach ($p in $all) { if ($ids.ContainsKey([int]$p.ParentProcessId)) { $ids[[int]$p.ProcessId] = $true } } } while ($ids.Count -ne $n)
  $edge = $all | Where-Object { $_.Name -eq 'msedge.exe' -and $_.CommandLine -match '\.edge-profile' }
  return @{ tree = $all | Where-Object { $ids.ContainsKey([int]$_.ProcessId) }; edge = $edge }
}
$fim = (Get-Date).AddMinutes($Minutos)
$prev = @{}; $tprev = Get-Date
while ((Get-Date) -lt $fim) {
  $a = Arvore; $agora = Get-Date; $dt = ($agora - $tprev).TotalSeconds
  $cpu = @{}
  foreach ($p in @($a.tree) + @($a.edge)) {
    try { $pr = Get-Process -Id $p.ProcessId -ErrorAction Stop } catch { continue }
    $t = $pr.TotalProcessorTime.TotalSeconds
    if ($prev.ContainsKey($p.ProcessId) -and $dt -gt 0) { $cpu[[int]$p.ProcessId] = 100 * ($t - $prev[$p.ProcessId]) / $dt / $ncpu }
    $prev[$p.ProcessId] = $t
  }
  $tprev = $agora
  $det = @($a.tree | Where-Object { $_.Name -eq 'python.exe' } | Sort-Object WorkingSetSize -Descending)[0]
  $gw = @($a.tree | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'dist[\\/]index\.js' })[0]
  $outros = $a.tree | Where-Object { $_.ProcessId -ne $det.ProcessId -and $_.ProcessId -ne $gw.ProcessId }
  $mb = { param($xs) [int](($xs | Measure-Object WorkingSetSize -Sum).Sum / 1MB) }
  $edgecpu = ($a.edge | ForEach-Object { $cpu[[int]$_.ProcessId] } | Measure-Object -Sum).Sum
  $maq = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $livre = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB)
  if ($cpu.Count -gt 0) {
    "{0:HH:mm:ss},{1},{2},{3:N1},{4},{5:N1},{6},{7},{8:N1},{9}" -f $agora, $maq, $livre, $cpu[[int]$det.ProcessId], (& $mb $det), $cpu[[int]$gw.ProcessId], (& $mb $gw), (& $mb $outros), $edgecpu, (& $mb $a.edge) | Out-File $Saida -Append -Encoding utf8
  }
  Start-Sleep $Intervalo
}
