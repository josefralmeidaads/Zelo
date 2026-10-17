# Botão "REINICIAR O ZELO" da Área de Trabalho: analisa, derruba tudo e sobe de novo, falando
# em português simples. Pensado para o cliente, não para quem programa: nenhuma mensagem crua.
#
# Otimizado para ser rápido quando dá: se o painel já está buildado e nada mudou, pula a
# reconstrução e o teste de fumaça (que levam ~1 min) e vai direto ao reinício. Se algo mudou,
# constrói e TESTA antes de derrubar a produção — se o teste falhar, não derruba nada.
#
# Uso: powershell -ExecutionPolicy Bypass -File scripts\zelo-reiniciar.ps1
$ErrorActionPreference = "Continue"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$porta = 4800
if (Test-Path "$raiz\.env") {
  $m = Select-String -Path "$raiz\.env" -Pattern '^\s*ZELO_PORT\s*=\s*(\d+)' | Select-Object -First 1
  if ($m) { $porta = [int]$m.Matches[0].Groups[1].Value }
}

function Passo($n, $texto) { Write-Host "`n  [$n/5] $texto" -ForegroundColor Cyan }
function Bem($t) { Write-Host "        $t" -ForegroundColor Green }
function Mal($t) { Write-Host "        $t" -ForegroundColor Red }
function Nota($t) { Write-Host "        $t" -ForegroundColor DarkGray }
function NoAr { try { $null = Invoke-RestMethod "http://127.0.0.1:$porta/saude" -TimeoutSec 3; $true } catch { $false } }

Write-Host "`n  ===== ZELO - reiniciar =====" -ForegroundColor White

# 1. Como está agora
Passo 1 "Vendo como o Zelo esta agora"
$antes = NoAr
if ($antes) { Bem "o Zelo esta no ar" } else { Nota "o Zelo nao esta respondendo (vamos subir)" }

# 2. Construir e testar, só se precisar
Passo 2 "Conferindo se o programa esta atualizado"
$saidaBuild = & node scripts\build-se-mudou.mjs 2>&1
$mudou = ($saidaBuild | Out-String) -match "reconstruindo"
if ($LASTEXITCODE -ne 0) {
  Mal "nao foi possivel preparar o programa. O Zelo NAO foi mexido."
  Nota ($saidaBuild | Select-Object -Last 3)
  Write-Host "`n  Avise o suporte e mostre esta tela.`n" -ForegroundColor Yellow
  Read-Host "  Aperte Enter para fechar" | Out-Null
  exit 1
}
if ($mudou) {
  Bem "programa atualizado"
  Nota "testando antes de reiniciar (leva cerca de 1 minuto)..."
  & node scripts\fumaca.mjs 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Mal "o teste falhou. O Zelo NAO foi mexido e continua como estava."
    Write-Host "`n  Avise o suporte e mostre esta tela.`n" -ForegroundColor Yellow
    Read-Host "  Aperte Enter para fechar" | Out-Null
    exit 1
  }
  Bem "teste passou"
} else {
  Bem "ja estava atualizado (nada a construir)"
}

# 3. Derrubar tudo
Passo 3 "Encerrando o Zelo"
$tarefa = Get-ScheduledTask -TaskName "Zelo" -ErrorAction SilentlyContinue
if ($tarefa) { Stop-ScheduledTask -TaskName "Zelo" -ErrorAction SilentlyContinue }
$alvos = @(Get-CimInstance Win32_Process | Where-Object {
    $_.Name -match '^(cmd|node|python)\.exe$' -and
    $_.CommandLine -match 'dist[\\/]index|zelo_detector|start\.cmd|servico\.cmd'
  })
foreach ($p in $alvos) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 3
$vivos = @(Get-CimInstance Win32_Process | Where-Object {
    $_.Name -match '^(node|python)\.exe$' -and $_.CommandLine -match 'dist[\\/]index|zelo_detector'
  })
if ($vivos.Count -eq 0) { Bem "encerrado ($($alvos.Count) programa(s))" } else { Nota "ainda fechando..." ; Start-Sleep 3 }

# 4. Subir de novo
Passo 4 "Ligando o Zelo"
if ($tarefa) {
  Start-ScheduledTask -TaskName "Zelo"
} else {
  Start-Process cmd -ArgumentList '/c', "$raiz\scripts\servico.cmd" -WindowStyle Hidden | Out-Null
}
$t0 = Get-Date
while (-not (NoAr) -and ((Get-Date) - $t0).TotalSeconds -lt 150) { Start-Sleep 2 }
if (-not (NoAr)) {
  Mal "o Zelo nao subiu em 2 minutos e meio."
  Write-Host "`n  Avise o suporte e mostre esta tela.`n" -ForegroundColor Yellow
  Read-Host "  Aperte Enter para fechar" | Out-Null
  exit 1
}
Bem "no ar em $([math]::Round(((Get-Date) - $t0).TotalSeconds)) s"

# 5. Conferir as câmeras
Passo 5 "Conferindo as cameras"
Start-Sleep 12
try {
  $s = Invoke-RestMethod "http://127.0.0.1:$porta/saude" -TimeoutSec 15
  $comVideo = @($s.cameras.PSObject.Properties | Where-Object { $_.Value.fase -eq 'streaming' } |
      ForEach-Object { ($_.Name -split '/')[0] } | Sort-Object -Unique).Count
  $total = @($s.cameras.PSObject.Properties | ForEach-Object { ($_.Name -split '/')[0] } | Sort-Object -Unique).Count
  Bem "$comVideo de $total cameras com imagem"
  # quantas detectam e o teto quem diz (o stream aberto nao quer dizer que esteja inferindo)
  Bem "$($s.teto.ativas) cameras detectando (teto $($s.teto.modo))"
  if ($s.licenca.estado -eq 'ativa') { Bem "licenca ativa" } else { Nota "licenca: $($s.licenca.estado)" }
  if ($s.detector_falou_ha_s -lt 15) { Bem "deteccao funcionando" } else { Mal "a deteccao nao deu sinal" }
} catch { Nota "nao consegui ler os detalhes, mas o Zelo esta no ar" }

Write-Host "`n  =============================" -ForegroundColor White
Write-Host "   ZELO NO AR. Pode fechar." -ForegroundColor Green
Write-Host "  =============================`n" -ForegroundColor White
Read-Host "  Aperte Enter para fechar" | Out-Null
exit 0
