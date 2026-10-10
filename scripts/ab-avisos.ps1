param([int]$Minutos = 3, [string]$Cameras = "1,2,3,4")
# A/B intercalado do custo dos avisos: câmeras marcadas para avisar x nenhuma (troca pelo WS,
# sem reiniciar). Mede o detector por $Minutos em cada fase: sem, com, sem, com. No fim desmarca.
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$raiz = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $raiz ("medicoes\" + (Get-Date -Format "yyyy-MM-dd_HHmm") + "_ab-avisos")
New-Item -ItemType Directory -Force $dir | Out-Null
function Marca([string]$lista) {
  $js = "const w=new WebSocket('ws://127.0.0.1:4800/ws');w.onopen=()=>{w.send(JSON.stringify({type:'avisosCameras',cameras:[$lista]}));setTimeout(()=>process.exit(0),500)}"
  node -e $js
}
function Mediana($xs) { $s = @($xs | Sort-Object); if ($s.Count -eq 0) { return 0 }; return $s[[int][Math]::Floor($s.Count / 2)] }
$res = @(); $i = 0
foreach ($fase in @("", $Cameras, "", $Cameras)) {
  $i++
  Marca $fase
  Start-Sleep 30
  $a = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\medir.ps1", '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$i-cpu.csv" -WindowStyle Hidden -PassThru
  $a.WaitForExit()
  $c = Import-Csv "$dir\$i-cpu.csv"
  $res += [pscustomobject]@{
    fase = $i; avisos = $(if ($fase) { $fase } else { "nenhuma" })
    detector_cpu = Mediana ($c | ForEach-Object { [double]$_.detector_cpu })
    detector_mb = Mediana ($c | ForEach-Object { [double]$_.detector_mb })
    gateway_cpu = Mediana ($c | ForEach-Object { [double]$_.gateway_cpu })
    gateway_mb = Mediana ($c | ForEach-Object { [double]$_.gateway_mb })
  }
}
Marca ""
$res | Format-Table -AutoSize | Out-String -Width 200
"medições em $dir"
