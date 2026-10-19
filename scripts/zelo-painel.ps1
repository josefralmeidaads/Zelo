# Atalho "ZELO SECURY (PAINEL)" da Área de Trabalho: abre o PAINEL, não só o navegador.
#
# Por que existe: o atalho antigo chamava o Edge direto com --app=http://localhost:4800. Se o
# Zelo ainda não estava no ar (a tarefa do Windows sobe ao entrar e leva alguns segundos, e o
# cliente clica antes), o Edge abria uma janela de erro — "só abriu o navegador". Aqui o painel
# só é aberto depois que o gateway responde de verdade em /saude; se não estiver no ar, este
# atalho SOBE o Zelo pela tarefa do Windows (o mesmo caminho de sempre) e espera.
#
# Ultra leve: nenhum processo fica para trás. O Edge abre em modo app (sem barra de endereço,
# sem abas) com o perfil enxuto do Zelo — medido em 09/10: -1 processo e ~-50 MB contra o Edge
# normal. Sem Edge, cai no Chrome; sem Chrome, no navegador padrão.
#
# Uso: powershell -ExecutionPolicy Bypass -File scripts\zelo-painel.ps1 [-Celular]
param([switch]$Celular)

$ErrorActionPreference = "Continue"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$porta = 4800
if (Test-Path "$raiz\.env") {
  $m = Select-String -Path "$raiz\.env" -Pattern '^\s*ZELO_PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($m) { $porta = [int]$m.Matches[0].Groups[1].Value }
}
$url = "http://localhost:$porta/"

function Bem($t) { Write-Host "  $t" -ForegroundColor Green }
function Nota($t) { Write-Host "  $t" -ForegroundColor DarkGray }
function Mal($t) { Write-Host "  $t" -ForegroundColor Red }

# No ar = /saude respondeu. Só a porta aberta não basta: em 13/10 a porta respondia com o
# gateway ainda subindo e o painel abria sem câmera nenhuma.
function NoAr {
  try { $null = Invoke-RestMethod "http://127.0.0.1:$porta/saude" -TimeoutSec 2; return $true } catch { return $false }
}

Write-Host "`n  ===== ZELO - abrir o painel =====" -ForegroundColor White

if (-not (NoAr)) {
  Nota "o Zelo ainda nao esta no ar; subindo (isto leva alguns segundos)..."
  # Mesmo caminho da partida automatica: a tarefa "Zelo" do Windows. Sem ela, servico.cmd.
  $subiu = $false
  try {
    $null = schtasks /query /tn Zelo 2>$null
    if ($LASTEXITCODE -eq 0) { $null = schtasks /run /tn Zelo 2>$null; $subiu = ($LASTEXITCODE -eq 0) }
  } catch {}
  if (-not $subiu) {
    Start-Process -FilePath "$raiz\scripts\servico.cmd" -WorkingDirectory $raiz -WindowStyle Minimized
  }
  # Espera ate 60 s: o servico.cmd ainda espera o Tailscale conectar antes de subir.
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    if (NoAr) { break }
    if ($i -eq 9 -or $i -eq 29) { Nota "ainda subindo..." }
  }
}

if (-not (NoAr)) {
  Mal "o Zelo nao subiu. Use o atalho ZELO SECURY (INICIAR-REINICIAR) e mostre a tela ao suporte."
  Write-Host ""
  Read-Host "  Aperte Enter para fechar" | Out-Null
  exit 1
}
Bem "o Zelo esta no ar"

# Edge enxuto: sem servicos de segundo plano (sync, componentes, rede, relatorio de falhas) e
# 1 processo de pagina. Perfil proprio, para nao mexer no navegador do cliente.
$flags = @(
  "--user-data-dir=$raiz\.edge-profile"
  "--no-first-run"
  "--disable-extensions"
  "--disable-background-networking"
  "--disable-component-update"
  "--disable-sync"
  "--disable-default-apps"
  "--disable-breakpad"
  "--no-default-browser-check"
  "--renderer-process-limit=1"
  "--disable-features=msEdgeSidebarV2,msShoppingTrigger,EdgeCollections,msEdgeTranslate"
)
if ($Celular) { $flags += "--window-size=430,930" }

function Navegador($nomes) {
  foreach ($n in $nomes) {
    $c = (Get-Command $n -ErrorAction SilentlyContinue)
    if ($c) { return $c.Source }
  }
  foreach ($p in @(
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
      "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe")) {
    if (Test-Path $p) { return $p }
  }
  return $null
}

$nav = Navegador @("msedge.exe", "chrome.exe")
if ($nav) {
  Start-Process -FilePath $nav -ArgumentList (@("--app=$url") + $flags)
  Bem "painel aberto em $url"
} else {
  Start-Process $url # navegador padrao do Windows
  Nota "painel aberto no navegador padrao ($url)"
}
Start-Sleep -Milliseconds 400
exit 0
