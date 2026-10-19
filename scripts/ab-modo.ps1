param([string]$Modos = "hibrido,s,hibrido,s", [int]$Minutos = 4, [string]$Volta = "")
# A/B intercalado do modo do modelo com a pilha já rodando: troca pelo WebSocket (sem
# reiniciar), espera 60 s assentar e mede CPU/RAM/GPU por $Minutos, painéis fechados.
# Volta = modo para deixar no fim (vazio = o primeiro da lista).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\ab-modo.ps1 -Modos 'hibrido,s,hibrido,s'
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$raiz = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $raiz ("medicoes\" + (Get-Date -Format "yyyy-MM-dd_HHmm") + "_ab-modo")
New-Item -ItemType Directory -Force $dir | Out-Null
$lista = @($Modos -split ',' | Where-Object { $_ })
function Mediana($xs) { $s = @($xs | Sort-Object); if ($s.Count -eq 0) { return 0 }; return $s[[int][Math]::Floor($s.Count / 2)] }
$res = @(); $i = 0
foreach ($m in $lista) {
  $i++
  node "$PSScriptRoot\set-modo.mjs" $m
  Start-Sleep 60
  $a = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\medir.ps1", '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$i-$m-cpu.csv" -WindowStyle Hidden -PassThru
  $b = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\medir-gpu-rede.ps1", '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$i-$m-gpu.csv" -WindowStyle Hidden -PassThru
  $a.WaitForExit(); $b.WaitForExit()
  $c = Import-Csv "$dir\$i-$m-cpu.csv"; $g = Import-Csv "$dir\$i-$m-gpu.csv"
  $res += [pscustomobject]@{
    fase = $i; modo = $m
    detector_cpu = Mediana ($c | ForEach-Object { [double]$_.detector_cpu })
    detector_mb = Mediana ($c | ForEach-Object { [double]$_.detector_mb })
    gpu_detector = Mediana ($g | ForEach-Object { [double]$_.gpu_detector })
    maquina_cpu = Mediana ($c | ForEach-Object { [double]$_.maquina_cpu })
  }
}
node "$PSScriptRoot\set-modo.mjs" ($(if ($Volta) { $Volta } else { $lista[0] }))
$res | Format-Table -AutoSize | Out-String -Width 200
$res | Export-Csv "$dir\resumo.csv" -NoTypeInformation
"medições em $dir"
