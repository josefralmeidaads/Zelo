# CPU (% de UM núcleo) e RAM do detector e do gateway de uma pilha durante N segundos.
# Uso: powershell -File cpu-proc.ps1 <pid do gateway> [segundos=25]   -> 1 linha JSON
param([int]$Gw, [int]$Seg = 25)
function Arvore {
  $todos = Get-CimInstance Win32_Process
  $f = @($Gw)
  for ($i = 0; $i -lt 3; $i++) { $f += @($todos | Where-Object { $f -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) }
  $det = @($todos | Where-Object { $f -contains $_.ProcessId -and $_.Name -eq 'python.exe' } | Sort-Object WorkingSetSize -Descending | Select-Object -First 1).ProcessId
  return $det
}
$det = Arvore
$d0 = (Get-Process -Id $det).TotalProcessorTime.TotalSeconds; $g0 = (Get-Process -Id $Gw).TotalProcessorTime.TotalSeconds; $t0 = Get-Date
Start-Sleep -Seconds $Seg
$pd = Get-Process -Id $det; $pg = Get-Process -Id $Gw
$dt = ((Get-Date) - $t0).TotalSeconds
@{ detector_cpu = [math]::Round(100 * ($pd.TotalProcessorTime.TotalSeconds - $d0) / $dt, 1); gateway_cpu = [math]::Round(100 * ($pg.TotalProcessorTime.TotalSeconds - $g0) / $dt, 1); detector_mb = [math]::Round($pd.WorkingSet64 / 1MB); detector_priv_mb = [math]::Round($pd.PrivateMemorySize64 / 1MB); gateway_mb = [math]::Round($pg.WorkingSet64 / 1MB) } | ConvertTo-Json -Compress
