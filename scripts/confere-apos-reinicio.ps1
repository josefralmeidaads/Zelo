# Conferência depois de reiniciar o PC: o Zelo subiu sozinho, o Tailscale está conectado e as
# câmeras estão chegando? Só LÊ — não mexe em nada. Pensado para o passo 5 do início automático
# (scripts\instala-servico.ps1 -AoLigar).
# Uso: powershell -ExecutionPolicy Bypass -File scripts\confere-apos-reinicio.ps1
$ErrorActionPreference = "Continue"
$raiz = Split-Path -Parent $PSScriptRoot
$falhas = 0
function Diz($ok, $texto) {
  if ($ok) { Write-Host "  OK   $texto" -ForegroundColor Green }
  else { Write-Host "  FALHOU  $texto" -ForegroundColor Red; $script:falhas++ }
}

Write-Host "`n== Tarefa do Windows =="
$t = Get-ScheduledTask -TaskName Zelo -ErrorAction SilentlyContinue
if (-not $t) { Diz $false "a tarefa 'Zelo' não existe" }
else {
  $gatilhos = @($t.Triggers | ForEach-Object { $_.CimClass.CimClassName })
  Diz ($t.State -eq "Running") "tarefa Zelo: $($t.State)"
  # 30/10: a ação tem de ser o wscript (scripts\zelo-oculto.vbs). Chamando cmd.exe direto o
  # Windows abre uma janela de console VISÍVEL na Área de Trabalho do cliente, e fechá-la derruba
  # gateway + detector + o laço de religar de uma vez. Ver docs/specs/partida.md.
  $exe = $t.Actions[0].Execute
  Diz ($exe -match 'wscript') "sobe sem janela pelo wscript (ação: $exe)"
  # Vigia: gatilho que repete. No ar a repetição é ignorada sem criar processo (IgnoreNew).
  $rep = @($t.Triggers | Where-Object { $_.Repetition.Interval }) | Select-Object -First 1
  Diz ($null -ne $rep) "vigia presente (repete a cada $(if ($rep) { $rep.Repetition.Interval } else { 'NADA' }))"
  Diz ($t.Settings.MultipleInstances -eq "IgnoreNew") "não sobe cópia dupla (MultipleInstances: $($t.Settings.MultipleInstances))"
  # Gatilho de boot é DECISÃO DO DONO (recusado em 18/10): informa, não reprova.
  Write-Host "       gatilhos: $($gatilhos -join ', ')"
  if ($gatilhos -notcontains "MSFT_TaskBootTrigger") {
    Write-Host "       sem gatilho de boot (decisão do dono, 18/10): com a conta do Windows FECHADA o Zelo não sobe" -ForegroundColor DarkYellow
  }
  Write-Host "       roda como: $($t.Principal.UserId) / $($t.Principal.LogonType)"
  $info = Get-ScheduledTaskInfo -TaskName Zelo
  Write-Host "       última execução: $($info.LastRunTime)"
}

Write-Host "`n== Tailscale =="
$svc = Get-Service Tailscale -ErrorAction SilentlyContinue
Diz ($svc -and $svc.Status -eq "Running") "serviço Tailscale: $(if ($svc) { $svc.Status } else { 'não encontrado' })"
$ts = "C:\Program Files\Tailscale\tailscale.exe"
if (Test-Path $ts) {
  $est = & $ts status --json 2>$null | ConvertFrom-Json
  Diz ($est.BackendState -eq "Running") "Tailscale conectado (BackendState: $($est.BackendState))"
}

Write-Host "`n== Processos do Zelo =="
$gw = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'dist[\\/]index' })
$det = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'zelo_detector' })
Diz ($gw.Count -ge 1) "gateway rodando ($($gw.Count) processo(s))"
Diz ($det.Count -ge 1) "detector rodando ($($det.Count) processo(s))"

Write-Host "`n== Nenhuma janela para o cliente fechar =="
# 30/10: o que derrubava o Zelo era uma janela de console VISÍVEL na Área de Trabalho (a do
# cmd.exe da tarefa, classe PseudoConsoleWindow, sem título nenhum). Aqui se enumeram as janelas
# de nível superior de verdade — "MainWindowHandle = 0" NÃO serve de prova para console.
if (-not ("ZeloJanelas" -as [type])) {
  Add-Type -Language CSharp -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class ZeloJanelas {
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static List<string> Consoles() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      var c = new StringBuilder(200); GetClassName(h, c, 200);
      string cl = c.ToString();
      if (IsWindowVisible(h) && (cl == "ConsoleWindowClass" || cl == "PseudoConsoleWindow"))
        r.Add(pid + "|" + cl);
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
'@
}
# Só interessam as janelas da ÁRVORE do Zelo (o terminal de quem está depurando não conta).
$arvore = @{}
foreach ($p in Get-CimInstance Win32_Process) { $arvore[[int]$p.ProcessId] = [int]$p.ParentProcessId }
$raizesZelo = @(Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -match 'zelo-oculto\.vbs|servico\.cmd|dist[\\/]index|zelo_detector'
  } | ForEach-Object { [int]$_.ProcessId })
function DaArvore([int]$idProc) {
  # $pid é variável reservada do PowerShell: o parâmetro tem de ter outro nome.
  $n = 0
  while ($idProc -gt 4 -and $n -lt 12) {
    if ($raizesZelo -contains $idProc) { return $true }
    if (-not $arvore.ContainsKey($idProc)) { return $false }
    $idProc = $arvore[$idProc]; $n++
  }
  return $false
}
$visiveis = @([ZeloJanelas]::Consoles() | Where-Object { DaArvore ([int](($_ -split '\|')[0])) })
Diz ($visiveis.Count -eq 0) "janelas de console visíveis do Zelo: $($visiveis.Count) (tem de ser 0)"
if ($visiveis.Count -gt 0) {
  foreach ($v in $visiveis) { Write-Host "       janela aberta: PID $(($v -split '\|')[0]) classe $(($v -split '\|')[1])" -ForegroundColor Red }
  Write-Host "       o cliente consegue fechar isso e derrubar o Zelo. Rode scripts\instala-servico.ps1" -ForegroundColor Red
}

Write-Host "`n== /saude =="
try {
  $s = Invoke-RestMethod "http://127.0.0.1:4800/saude" -TimeoutSec 15
  Diz $s.ok "gateway responde /saude"
  Diz ($s.detector_falou_ha_s -lt 15) "detector falou há $($s.detector_falou_ha_s) s (tem de ser poucos segundos)"
  Diz ($s.licenca.estado -eq "ativa") "licença: $($s.licenca.estado)"
  $paradas = @($s.cameras.PSObject.Properties | Where-Object { $_.Value.fase -ne "streaming" } | ForEach-Object { $_.Name })
  # canais sem detecção e ao vivo que ninguém abriu ficam "parado" de propósito
  $semVideo = @($paradas | Where-Object { $_ -match "/deteccao$" })
  Write-Host "       fora de streaming: $(if ($paradas) { $paradas -join ', ' } else { 'nenhuma' })"
  Diz ($semVideo.Count -le 2) "streams de detecção parados: $($semVideo.Count) (4/deteccao e 7/deteccao são normais)"
} catch {
  Diz $false "gateway não respondeu em 127.0.0.1:4800 ($($_.Exception.Message))"
}

Write-Host ""
if ($falhas -eq 0) {
  Write-Host "  TUDO OK: o Zelo subiu sozinho." -ForegroundColor Green
} else {
  Write-Host "  $falhas item(ns) com problema." -ForegroundColor Red
  # O desfazer é o backup mais recente que ainda tem a tarefa ANTIGA (ação cmd.exe). Pegar só "o
  # mais recente" dava um arquivo que já era o formato novo — desfazer que não desfaz (visto 30/10).
  $ultimo = Get-ChildItem (Join-Path $raiz 'medicoes') -Filter '*_tarefa-zelo-antes' -Directory -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |   # por data, não por nome: os nomes têm formatos diferentes
    Where-Object { (Get-Content (Join-Path $_.FullName 'Zelo.xml') -Raw -ErrorAction SilentlyContinue) -match '<Command>cmd\.exe' } |
    Select-Object -First 1
  Write-Host "  Para voltar a tarefa exatamente como estava antes:"
  if ($ultimo) { Write-Host "    schtasks /create /tn Zelo /xml `"$($ultimo.FullName)\Zelo.xml`" /f" }
  else { Write-Host "    (nenhum backup de tarefa em medicoes\*_tarefa-zelo-antes)" }
}
exit $falhas
