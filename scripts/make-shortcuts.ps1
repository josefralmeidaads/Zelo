# Gera os atalhos do Zelo na Área de Trabalho, todos com o ícone do Zelo (scripts\zelo.ico,
# gerado por scripts\gera-icones.py).
#   ZELO_SECURY_LEVE(PAINEL_LEVE)      -> abre o painel no Edge em modo app, leve
#   ZELO_SECURY_LEVE(INICIAR-REINICIAR)-> inicia ou reinicia o Zelo pelo caminho oficial
#   ZELO_SECURY_LEVE(TERMINAL)         -> sobe o gateway na tela (diagnóstico; recusa se já há Zelo no ar)
# Uso: powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath("Desktop")
$ws = New-Object -ComObject WScript.Shell

# Ícone do Zelo nos três atalhos (o cliente reconhece o escudo verde na Área de Trabalho).
# Sem o .ico, cai no ícone do cmd.exe e do Edge, como era até 17/10.
$icone = Join-Path $root "scripts\zelo.ico"
if (-not (Test-Path $icone)) {
  $py = Join-Path $root "apps\detector\.venv\Scripts\python.exe"
  if (Test-Path $py) { & $py -I (Join-Path $root "scripts\gera-icones.py") | Out-Null }
}

# porta do painel (lê do .env, senão 4800)
$port = 4800
$envFile = Join-Path $root ".env"
if (Test-Path $envFile) {
  $m = Select-String -Path $envFile -Pattern '^\s*ZELO_PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
}

# --- Atalho 1: TERMINAL (gateway buildado) ---
$startCmd = Join-Path $root "scripts\start.cmd"

$lnk1 = $ws.CreateShortcut((Join-Path $desktop "ZELO_SECURY_LEVE(TERMINAL).lnk"))
$lnk1.TargetPath = $startCmd
$lnk1.WorkingDirectory = $root
if (Test-Path $icone) { $lnk1.IconLocation = "$icone,0" } else { $lnk1.IconLocation = "$env:SystemRoot\System32\cmd.exe,0" }
$lnk1.Description = "Zelo - sobe o servidor na tela (diagnostico)"
$lnk1.Save()

# --- Atalho 3: INICIAR-REINICIAR (o que o cliente usa se o Zelo parar) ---
# Chama scripts\zelo-servico.cmd -> reinicia-producao.ps1 (build + fumaça + reinício + conferência).
$lnk3 = $ws.CreateShortcut((Join-Path $desktop "ZELO_SECURY_LEVE(INICIAR-REINICIAR).lnk"))
$lnk3.TargetPath = Join-Path $root "scripts\zelo-servico.cmd"
$lnk3.WorkingDirectory = $root
if (Test-Path $icone) { $lnk3.IconLocation = "$icone,0" }
$lnk3.Description = "Zelo - iniciar ou reiniciar com seguranca"
$lnk3.Save()

# --- Atalho 2: PAINEL_LEVE (Edge em modo app) ---
$edge = (Get-Command msedge.exe -ErrorAction SilentlyContinue).Source
if (-not $edge) {
  foreach ($p in @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")) {
    if (Test-Path $p) { $edge = $p; break }
  }
}
if (-not $edge) { $edge = "msedge.exe" }

$profileDir = Join-Path $root ".edge-profile"
$lnk2 = $ws.CreateShortcut((Join-Path $desktop "ZELO_SECURY_LEVE(PAINEL_LEVE).lnk"))
$lnk2.TargetPath = $edge
# Edge enxuto: sem serviços de segundo plano (sync, componentes, rede, relatório de
# falhas) e 1 processo de página. Medido (09/10): -1 processo e ~-50 MB, CPU igual.
$lnk2.Arguments = "--app=http://localhost:$port --user-data-dir=`"$profileDir`" --no-first-run --disable-extensions " +
  "--disable-background-networking --disable-component-update --disable-sync --disable-default-apps " +
  "--disable-breakpad --no-default-browser-check --renderer-process-limit=1 " +
  "--disable-features=msEdgeSidebarV2,msShoppingTrigger,EdgeCollections,msEdgeTranslate"
$lnk2.WorkingDirectory = $root
if (Test-Path $icone) { $lnk2.IconLocation = "$icone,0" }
$lnk2.Description = "Zelo - abre o painel leve no Edge"
$lnk2.Save()

Write-Host "3 atalhos criados na Area de Trabalho (porta $port), com o icone do Zelo."
