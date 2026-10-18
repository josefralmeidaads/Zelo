param([int]$Minutos = 4, [string]$Rotulo = "base", [string]$Vivo = "1,2,3,4")
# Linha de base de desempenho, para comparar antes/depois de cada mudança nas mesmas
# condições: (1) parado, painéis fechados; (2) câmeras ao vivo pedidas por um cliente de
# teste. Mede CPU/RAM (máquina, detector, gateway, Edge), GPU do detector, rede do
# Tailscale, quadros/s e inferência. A pilha precisa estar rodando (atalho/start.cmd).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\linha-base.ps1 -Minutos 4 -Rotulo antes
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$raiz = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $raiz ("medicoes\" + (Get-Date -Format "yyyy-MM-dd_HHmm") + "_$Rotulo")
New-Item -ItemType Directory -Force $dir | Out-Null
function Fase([string]$nome, [scriptblock]$durante) {
  $a = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\medir.ps1", '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$nome-cpu.csv" -WindowStyle Hidden -PassThru
  $b = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$PSScriptRoot\medir-gpu-rede.ps1", '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$nome-gpu.csv" -WindowStyle Hidden -PassThru
  & $durante
  $a.WaitForExit(); $b.WaitForExit()
}
function Mediana($xs) { $s = @($xs | Sort-Object); if ($s.Count -eq 0) { return 0 }; return $s[[int][Math]::Floor($s.Count / 2)] }
Fase "parado" {}
Fase "vivo" { node "$PSScriptRoot\cliente-vivo.mjs" $Vivo ($Minutos * 60 - 5) "$dir\vivo-cliente.json" | Out-Null }
$linhas = foreach ($f in "parado", "vivo") {
  $c = Import-Csv "$dir\$f-cpu.csv"; $g = Import-Csv "$dir\$f-gpu.csv"
  [pscustomobject]@{
    fase = $f
    maquina_cpu = Mediana ($c | ForEach-Object { [double]$_.maquina_cpu })
    detector_cpu = Mediana ($c | ForEach-Object { [double]$_.detector_cpu })
    detector_mb = Mediana ($c | ForEach-Object { [double]$_.detector_mb })
    gateway_cpu = Mediana ($c | ForEach-Object { [double]$_.gateway_cpu })
    gateway_mb = Mediana ($c | ForEach-Object { [double]$_.gateway_mb })
    edge_mb = Mediana ($c | ForEach-Object { [double]$_.edge_mb })
    ram_livre_mb = Mediana ($c | ForEach-Object { [double]$_.ram_livre_mb })
    gpu_detector = Mediana ($g | ForEach-Object { [double]$_.gpu_detector })
    rede_mbps = Mediana ($g | ForEach-Object { [double]$_.rx_mbps })
  }
}
$linhas | Export-Csv "$dir\resumo.csv" -NoTypeInformation
$linhas | Format-Table -AutoSize | Out-String -Width 200
Get-Content "$dir\vivo-cliente.json" -Raw
"medições em $dir"
