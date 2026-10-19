# Amostra de recursos da pilha de teste: RAM do detector e do gateway, RAM livre da máquina,
# CPU da máquina e uso da GPU pelo detector (classe CIM, que não depende do idioma do Windows).
# Uso: powershell -File recursos.ps1 <pid do gateway> [amostras=5] [intervalo s=3]   -> 1 linha JSON
param([int]$Gw, [int]$N = 5, [int]$Cada = 3)
$todos = Get-CimInstance Win32_Process
# o python da .venv é um lançador: o detector de verdade é o filho dele (o de mais memória)
$f = @($Gw)
for ($i = 0; $i -lt 3; $i++) { $f += @($todos | Where-Object { $f -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) }
$det = @($todos | Where-Object { $f -contains $_.ProcessId -and $_.Name -eq 'python.exe' } | Sort-Object WorkingSetSize -Descending | Select-Object -First 1).ProcessId
$cpu = @(); $gpu = @(); $livre = @(); $rd = @(); $rg = @()
for ($i = 0; $i -lt $N; $i++) {
  $cpu += (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $livre += [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
  if ($det) {
    $g = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name like 'pid_$($det)_%'" -ErrorAction SilentlyContinue
    $gpu += ($g | Measure-Object -Property UtilizationPercentage -Sum).Sum
    $rd += [math]::Round((Get-Process -Id $det).WorkingSet64 / 1MB)
  }
  $rg += [math]::Round((Get-Process -Id $Gw).WorkingSet64 / 1MB)
  Start-Sleep -Seconds $Cada
}
$m = { param($v) if ($v.Count) { [math]::Round(($v | Measure-Object -Average).Average, 1) } else { $null } }
@{ maquina_cpu = (& $m $cpu); gpu_detector = (& $m $gpu); ram_livre_mb = (& $m $livre); ram_detector_mb = (& $m $rd); ram_gateway_mb = (& $m $rg) } | ConvertTo-Json -Compress
