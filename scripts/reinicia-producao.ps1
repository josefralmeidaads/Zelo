# Reinicia a produção com segurança: constrói, prova o build na pilha de teste (scripts/fumaca.mjs)
# e SÓ ENTÃO reinicia. Se o teste falhar, a produção fica como está. No fim confere a produção de
# verdade: detector gastando CPU e quadros chegando de cada câmera.
# Uso (PowerShell, na raiz do projeto): powershell -File scripts\reinicia-producao.ps1 [-SemTeste]
param([switch]$SemTeste)
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$logs = Join-Path $raiz "logs"
New-Item -ItemType Directory -Force $logs | Out-Null

node scripts/build-se-mudou.mjs
if ($LASTEXITCODE -ne 0) { "BUILD FALHOU: produção intocada"; exit 1 }

if (-not $SemTeste) {
  node scripts/fumaca.mjs
  if ($LASTEXITCODE -ne 0) { "TESTE FALHOU: produção intocada"; exit 1 }
}

# Para só o Zelo de produção: gateway (dist/index.js), detector e o start.cmd. A pilha de teste já
# foi derrubada pelo teste; outros node (medidores, ferramentas) não casam com o filtro.
Get-CimInstance Win32_Process | Where-Object {
  ($_.CommandLine -match 'dist[\\/]index|zelo_detector|start\.cmd') -and $_.Name -match '^(cmd|node|python)\.exe$'
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 3

$log = Join-Path $logs ("producao-" + (Get-Date -Format "yyyyMMdd-HHmm") + ".log")
Start-Process cmd -ArgumentList '/c', (Join-Path $raiz 'scripts\start.cmd'), '>', $log, '2>&1' -WindowStyle Hidden | Out-Null
$t0 = Get-Date
do { Start-Sleep 2; $ok = Test-NetConnection 127.0.0.1 -Port 4800 -InformationLevel Quiet -WarningAction SilentlyContinue } until ($ok -or ((Get-Date) - $t0).TotalSeconds -gt 120)
if (-not $ok) { "PRODUÇÃO NÃO SUBIU em 120 s (registro: $log)"; exit 1 }

Start-Sleep 20
$py = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -match 'zelo_detector' } | Sort-Object WorkingSetSize -Descending | Select-Object -First 1
if (-not $py) { "DETECTOR NÃO ESTÁ RODANDO (registro: $log)"; exit 1 }
$a = (Get-Process -Id $py.ProcessId).CPU; Start-Sleep 8; $b = (Get-Process -Id $py.ProcessId).CPU
"detector: $([math]::Round($b - $a, 2)) s de CPU em 8 s, $([math]::Round((Get-Process -Id $py.ProcessId).WorkingSet64 / 1MB)) MB"
node scripts/fumaca.mjs --porta=4800 --so-conferir
"registro: $log"
