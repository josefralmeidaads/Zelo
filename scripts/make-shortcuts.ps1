# Gera os atalhos do Zelo na Área de Trabalho, todos com o ícone do Zelo (scripts\zelo.ico,
# gerado por scripts\gera-icones.py). São DOIS, como o dono pediu em 18/10:
#
#   ZELO SECURY (INICIAR-REINICIAR) -> analisa, derruba tudo e religa, em português simples
#   ZELO SECURY (PAINEL)            -> abre o PAINEL (não só o navegador): confere que o Zelo
#                                      responde em /saude, sobe o Zelo se precisar, e só então
#                                      abre o Edge em modo app no perfil enxuto
#
# -ComCelular acrescenta um terceiro, a mesma build numa janela do tamanho de um celular (serve
# para conferir no PC o que o celular vê; não é para a Área de Trabalho do cliente).
# Atalhos antigos do Zelo (os que apontam para esta pasta ou para o painel) são removidos, para a
# Área de Trabalho do cliente ficar só com estes. -SemLimpar mantém os antigos.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1 [-SemLimpar] [-ComCelular]
param([switch]$SemLimpar, [switch]$ComCelular)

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

# O Edge enxuto (perfil próprio, sem serviços de segundo plano, 1 processo de página) agora é
# escolhido e aberto por scripts\zelo-painel.ps1, que também confere se o Zelo está no ar.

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

Atalho "ZELO SECURY (INICIAR-REINICIAR)" (Join-Path $root "scripts\zelo-servico.cmd") $null `
  "Zelo - analisa, encerra e religa o Zelo"

# Painel: passa pelo zelo-painel.cmd em vez de chamar o Edge direto. O Edge direto abria uma
# janela de erro quando o Zelo ainda nao tinha subido (a tarefa do Windows sobe ao entrar);
# o script confere /saude, sobe o Zelo se precisar e so entao abre a janela do painel.
Atalho "ZELO SECURY (PAINEL)" (Join-Path $root "scripts\zelo-painel.cmd") $null `
  "Zelo - abre o painel no computador (porta $port)"

$n = 2
if ($ComCelular) {
  # Mesma build, mesma porta, só a janela do tamanho de um celular: serve para ver e testar no PC
  # exatamente o que o celular mostra. No celular de verdade o acesso e pelo Tailscale.
  Atalho "ZELO SECURY (PAINEL CELULAR)" (Join-Path $root "scripts\zelo-painel.cmd") "-Celular" `
    "Zelo - painel do celular (mesma tela que o celular ve)"
  $n = 3
}

Write-Host "`n$n atalhos na Area de Trabalho, com o icone do Zelo (porta $port)."
