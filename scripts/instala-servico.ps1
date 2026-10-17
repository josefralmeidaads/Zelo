# Faz o Zelo subir sozinho e religar 1 min depois se cair.
# Tarefa agendada do próprio Windows (sem programa de fora, que o Smart App Control poderia
# barrar): roda como o usuário atual, com a pasta e o .env dele, sem janela.
#
#   (padrão)   sobe quando o usuário ENTRA no Windows.
#   -AoLigar   sobe também AO LIGAR A MÁQUINA, sem ninguém entrar. Para a entrega ao cliente
#              (17/10): se o PC reiniciar por falta de luz e parar na tela de bloqueio, sem isto
#              o Zelo NÃO sobe. Roda como SYSTEM, que não exige guardar a senha de ninguém.
# Desfazer: powershell -File scripts\remove-servico.ps1, ou voltar ao estado anterior com
#           schtasks /create /tn Zelo /xml medicoes\2026-10-17_tarefa-zelo-antes\Zelo.xml /f
param([switch]$AoLigar)
$raiz = Split-Path -Parent $PSScriptRoot
$acao = New-ScheduledTaskAction -Execute "cmd.exe" -Argument ("/c `"" + (Join-Path $raiz "scripts\servico.cmd") + "`"") -WorkingDirectory $raiz
$gatilho = @(New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME")
if ($AoLigar) {
  $boot = New-ScheduledTaskTrigger -AtStartup
  # 30 s de espera (17/10). O Zelo NÃO precisa do Tailscale para subir — o detector tenta a câmera
  # para sempre (espera no máximo 15 s entre tentativas) e a licença só consulta 30 s depois, com
  # cache em disco. Mas o Tailscale é serviço automático e leva alguns segundos para fechar o
  # caminho: subir junto com ele só enche o registro de "sem caminho até a câmera" e disputa o
  # boot do Windows. 30 s evita isso sem atrasar nada que o cliente perceba.
  $boot.Delay = "PT30S"
  $gatilho += $boot
}
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew -Priority 4
# Prioridade 4 = normal. O padrão de tarefa agendada é 7 (abaixo do normal): medido em 13/10, o
# gateway e o detector rodavam "BelowNormal" e perdiam CPU para os outros programas da máquina.
# Com -AoLigar a tarefa roda como SYSTEM: é o único jeito de subir ANTES de alguém entrar sem
# guardar a senha de um usuário no Windows. O gateway e o detector não precisam de tela.
$quem = if ($AoLigar) {
  New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
} else {
  New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
}
if ($AoLigar -and -not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  # 17/10: sem isto o Register-ScheduledTask dava "Acesso negado" e o script ainda dizia que
  # tinha registrado. Rodar como SYSTEM exige administrador.
  Write-Error "-AoLigar precisa de PowerShell COMO ADMINISTRADOR (a tarefa roda como SYSTEM). A tarefa NAO foi alterada."
  exit 1
}
Register-ScheduledTask -TaskName "Zelo" -Action $acao -Trigger $gatilho -Settings $ajustes -Principal $quem `
  -Description "Zelo: sobe ao entrar no Windows e religa se cair (scripts\servico.cmd)" -Force -ErrorAction Stop | Out-Null
if ($AoLigar) {
  "tarefa Zelo registrada: sobe AO LIGAR A MAQUINA (como SYSTEM) e ao entrar no Windows; servico.cmd religa 10 s depois de cair"
} else {
  "tarefa Zelo registrada: sobe ao entrar no Windows, prioridade normal; servico.cmd religa 10 s depois de cair"
}
