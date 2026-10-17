# Gera os atalhos do Zelo na Área de Trabalho, todos com o ícone do Zelo (scripts\zelo.ico,
# gerado por scripts\gera-icones.py).
#
#   ZELO SECURY (PAINEL PC)       -> painel buildado no Edge em modo app, enxuto
#   ZELO SECURY (PAINEL CELULAR)  -> o MESMO painel na janela do tamanho de um celular
#   ZELO SECURY (REINICIAR)       -> analisa, derruba tudo e religa, em português simples
#
# Atalhos antigos do Zelo (os que apontam para esta pasta ou para o painel) são removidos, para a
# Área de Trabalho do cliente ficar só com estes três. -SemLimpar mantém os antigos.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1 [-SemLimpar]
param([switch]$SemLimpar)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath("Desktop")
$ws = New-Object -ComObject WScript.Shell

# Ícone do Zelo. Sem o .ico, cairia no ícone do cmd.exe e do Edge (como era até 17/10).
$icone = Join-Path $root "scripts\zelo.ico"
if (-not (Test-Path $icone)) {
  $py = Join-Path $root "apps\detector\.venv\Scripts\python.exe"
  if (Test-Path $py) { & $py -I (Join-Path $root "scripts\gera-icones.py") | Out-Null }
}

# Porta do painel (lê do .env, senão 4800)
$port = 4800
$envFile = Join-Path $root ".env"
if (Test-Path $envFile) {
  $m = Select-String -Path $envFile -Pattern '^\s*ZELO_PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
}

# Limpa atalhos antigos do Zelo (só os que apontam para esta pasta ou para o painel nesta porta)
if (-not $SemLimpar) {
  foreach ($f in Get-ChildItem $desktop -Filter *.lnk -ErrorAction SilentlyContinue) {
    $l = $ws.CreateShortcut($f.FullName)
    $meu = ($l.TargetPath -like "$root*") -or ($l.Arguments -like "*localhost:$port*")
    if ($meu) { Remove-Item $f.FullName -Force -ErrorAction SilentlyContinue }
  }
}

# Edge enxuto: sem serviços de segundo plano (sync, componentes, rede, relatório de falhas) e
# 1 processo de página. Medido (09/10): -1 processo e ~-50 MB, CPU igual.
$edge = (Get-Command msedge.exe -ErrorAction SilentlyContinue).Source
if (-not $edge) {
  foreach ($p in @(
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")) {
    if (Test-Path $p) { $edge = $p; break }
  }
}
if (-not $edge) { $edge = "msedge.exe" }
$perfil = Join-Path $root ".edge-profile"
$flags = "--user-data-dir=`"$perfil`" --no-first-run --disable-extensions " +
  "--disable-background-networking --disable-component-update --disable-sync --disable-default-apps " +
  "--disable-breakpad --no-default-browser-check --renderer-process-limit=1 " +
  "--disable-features=msEdgeSidebarV2,msShoppingTrigger,EdgeCollections,msEdgeTranslate"

function Atalho($nome, $alvo, $args, $descricao) {
  $l = $ws.CreateShortcut((Join-Path $desktop "$nome.lnk"))
  $l.TargetPath = $alvo
  if ($args) { $l.Arguments = $args }
  $l.WorkingDirectory = $root
  if (Test-Path $icone) { $l.IconLocation = "$icone,0" }
  $l.Description = $descricao
  $l.Save()
  Write-Host "  criado: $nome"
}

Atalho "ZELO SECURY (PAINEL PC)" $edge "--app=http://localhost:$port $flags" `
  "Zelo - painel no computador"

# Mesma build, mesma porta, só a janela do tamanho de um celular: serve para ver e testar no PC
# exatamente o que o celular mostra. No celular de verdade o acesso e pelo Tailscale.
Atalho "ZELO SECURY (PAINEL CELULAR)" $edge "--app=http://localhost:$port $flags --window-size=430,930" `
  "Zelo - painel do celular (mesma tela que o celular ve)"

Atalho "ZELO SECURY (REINICIAR)" (Join-Path $root "scripts\zelo-servico.cmd") $null `
  "Zelo - analisa, encerra e religa o Zelo"

Write-Host "`n3 atalhos na Area de Trabalho, com o icone do Zelo (porta $port)."
