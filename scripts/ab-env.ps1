param([string]$Conjuntos, [int]$Minutos = 4, [string]$Rotulo = "ab")
# A/B intercalado de conjuntos de variáveis do .env. Rode A ## B ## A ## B: o horário e a
# cena mudam o custo (o portão de movimento infere mais com movimento), então só a
# intercalação separa o efeito da mudança do efeito do momento.
# Cada conjunto: "VAR=valor;VAR=valor" ("VAR=" = vazio). Conjuntos separados por " ## "
# (o -File do PowerShell não passa array). Para cada um: grava o .env, sobe a pilha
# buildada, espera 60 s, mede CPU/RAM/GPU/rede por $Minutos. No fim restaura o .env.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\ab-env.ps1 -Rotulo x -Conjuntos 'A=1 ## A=2 ## A=1 ## A=2'
[Threading.Thread]::CurrentThread.CurrentCulture = [Globalization.CultureInfo]::InvariantCulture
$raiz = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $raiz ("medicoes\" + (Get-Date -Format "yyyy-MM-dd_HHmm") + "_ab-$Rotulo")
New-Item -ItemType Directory -Force $dir | Out-Null
$envFile = Join-Path $raiz ".env"
$utf8 = New-Object Text.UTF8Encoding($false)
$original = [IO.File]::ReadAllText($envFile, $utf8)
function Para {
  Get-CimInstance Win32_Process | Where-Object { ($_.CommandLine -match 'turbo|dist[\\/]index|zelo_detector|start\.cmd') -and $_.Name -match '^(cmd|node|turbo|uv|python)\.exe$' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  # Quem ainda escuta a porta do gateway (ex.: aberto pelo atalho) também sai.
  Get-NetTCPConnection -LocalPort 4800 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
  Start-Sleep 3
}
function Mediana($xs) { $s = @($xs | Sort-Object); if ($s.Count -eq 0) { return 0 }; return $s[[int][Math]::Floor($s.Count / 2)] }
$res = @()
try {
  $i = 0
  foreach ($c in ($Conjuntos -split ' ## ')) {
    $i++
    $t = $original
    foreach ($par in ($c -split ';' | Where-Object { $_ -match '=' })) {
      $var = $par.Split('=')[0].Trim()
      $t = $t -replace "(?m)^$var=[^\r\n]*\r?\n?", ''
      $t = $t.TrimEnd() + "`r`n$($par.Trim())`r`n"
    }
    [IO.File]::WriteAllText($envFile, $t, $utf8)
    Para
    Start-Process cmd -ArgumentList '/c', (Join-Path $PSScriptRoot 'start.cmd'), '>', "$dir\$i.log", '2>&1' -WindowStyle Hidden | Out-Null
    $t0 = Get-Date
    do { Start-Sleep 2; $ok = Test-NetConnection 127.0.0.1 -Port 4800 -InformationLevel Quiet -WarningAction SilentlyContinue } until ($ok -or ((Get-Date) - $t0).TotalSeconds -gt 240)
    Start-Sleep 60
    $a = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'medir.ps1'), '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$i-cpu.csv" -WindowStyle Hidden -PassThru
    $b = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'medir-gpu-rede.ps1'), '-Minutos', $Minutos, '-Intervalo', 10, '-Saida', "$dir\$i-gpu.csv" -WindowStyle Hidden -PassThru
    # Saúde do vídeo no fim da fase: quadros/s ao vivo de 1–4 por 15 s (detector travado
    # ou stream parado aparece aqui, não só como "CPU baixa").
    $vivo = node (Join-Path $PSScriptRoot 'cliente-vivo.mjs') '1,2,3,4' 15 | ConvertFrom-Json
    $a.WaitForExit(); $b.WaitForExit()
    $cc = Import-Csv "$dir\$i-cpu.csv"; $g = Import-Csv "$dir\$i-gpu.csv"
    $res += [pscustomobject]@{
      fase = $i; conjunto = $c
      detector_cpu = Mediana ($cc | ForEach-Object { [double]$_.detector_cpu })
      detector_mb = Mediana ($cc | ForEach-Object { [double]$_.detector_mb })
      gateway_mb = Mediana ($cc | ForEach-Object { [double]$_.gateway_mb })
      gpu_detector = Mediana ($g | ForEach-Object { [double]$_.gpu_detector })
      maquina_cpu = Mediana ($cc | ForEach-Object { [double]$_.maquina_cpu })
      rede_mbps = Mediana ($g | ForEach-Object { [double]$_.rx_mbps })
      fps_vivo = (($vivo.cameras.PSObject.Properties | ForEach-Object { $_.Value.fps }) -join '/')
    }
  }
} finally {
  [IO.File]::WriteAllText($envFile, $original, $utf8)
  Para
  $res | Format-Table -AutoSize | Out-String -Width 220
  $res | Export-Csv "$dir\resumo.csv" -NoTypeInformation
  "restaurado .env; pilha parada (suba de novo pelo atalho). Medições em $dir"
}
