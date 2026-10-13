# Faz o Zelo subir sozinho quando o usuário entra no Windows e religar 1 min depois se cair.
# Tarefa agendada do próprio Windows (sem programa de fora, que o Smart App Control poderia
# barrar): roda como o usuário atual, com a pasta e o .env dele, sem janela.
# Desfazer: powershell -File scripts\remove-servico.ps1
$raiz = Split-Path -Parent $PSScriptRoot
$acao = New-ScheduledTaskAction -Execute "cmd.exe" -Argument ("/c `"" + (Join-Path $raiz "scripts\servico.cmd") + "`"") -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew
$quem = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "Zelo" -Action $acao -Trigger $gatilho -Settings $ajustes -Principal $quem `
  -Description "Zelo: sobe ao entrar no Windows e religa se cair (scripts\servico.cmd)" -Force | Out-Null
"tarefa Zelo registrada: sobe ao entrar no Windows, religa 1 min depois se cair"
