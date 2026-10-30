# Faz o Zelo subir sozinho e religar 1 min depois se cair.
# Tarefa agendada do próprio Windows (sem programa de fora, que o Smart App Control poderia
# barrar): roda como o usuário atual, com a pasta e o .env dele, sem janela.
#
#   (padrão)   sobe quando o usuário ENTRA no Windows, SEM JANELA e com vigia (ver abaixo).
#   -AoLigar   sobe também AO LIGAR A MÁQUINA, sem ninguém entrar. Para a entrega ao cliente
#              (17/10): se o PC reiniciar por falta de luz e parar na tela de bloqueio, sem isto
#              o Zelo NÃO sobe. Roda como SYSTEM, que não exige guardar a senha de ninguém.
#   -ComJanela volta ao jeito antigo (janela de console visível, sem vigia). Só para depurar.
# Desfazer: powershell -File scripts\remove-servico.ps1, ou voltar ao estado anterior com
#           schtasks /create /tn Zelo /xml medicoes\<data>_tarefa-zelo-antes\Zelo.xml /f
#           (este script guarda um desses a cada vez que roda; use o mais recente)
param([switch]$AoLigar, [switch]$ComJanela)
$raiz = Split-Path -Parent $PSScriptRoot

# Estado anterior da tarefa guardado em medicoes/ ANTES de mexer: é o desfazer de um comando só
# (schtasks /create /tn Zelo /xml <arquivo> /f). Regra do projeto para mudança no Windows.
# ARMADILHA (vista em 30/10): rodando este script DE NOVO, o que ele guardaria já é o formato
# novo — um "desfazer" que não desfaz nada. Por isso só guarda enquanto a tarefa ainda é a
# antiga (ação cmd.exe), e no fim sempre aponta o backup mais recente que de fato tem o cmd.exe.
$atual = Get-ScheduledTask -TaskName "Zelo" -ErrorAction SilentlyContinue
if ($atual -and $atual.Actions[0].Execute -match 'cmd\.exe') {
  $antes = Join-Path $raiz ('medicoes\' + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '_tarefa-zelo-antes')
  New-Item -ItemType Directory -Force -Path $antes | Out-Null
  schtasks /query /tn Zelo /xml ONE | Out-File -FilePath (Join-Path $antes 'Zelo.xml') -Encoding utf8
  Write-Output "estado anterior da tarefa guardado em $antes\Zelo.xml"
} elseif ($atual) {
  Write-Output "a tarefa já está no formato novo: nada novo a guardar (o desfazer continua sendo o backup antigo)"
}

# SEM JANELA (30/10). Chamar cmd.exe aqui abria uma janela de console VISÍVEL na Área de Trabalho
# do cliente (confirmado enumerando as janelas: PID do cmd da tarefa com janela PseudoConsoleWindow
# visível e sem título). Fechar aquela janela derrubava o gateway, o detector e o próprio laço de
# religar do servico.cmd de uma vez — em 83 partidas o registro nunca teve "gateway saiu com
# codigo", prova de que o laço morria junto. A opção "Oculta" da tarefa não resolve: o Windows a
# ignora em tarefa com token interativo. Então a tarefa chama o wscript.exe (binário do próprio
# Windows, que o Smart App Control não barra) com scripts\zelo-oculto.vbs, que roda o servico.cmd
# com janela 0 e ESPERA: nada aparece na tela, nada no Alt+Tab, e a tarefa continua "Em execução"
# enquanto o Zelo roda. Custo medido: +4,4 MB de memória privada, 0,09 s de CPU uma vez; o node e
# o python são os mesmos de antes, na mesma sessão e na mesma prioridade.
$acao = if ($ComJanela) {
  New-ScheduledTaskAction -Execute "cmd.exe" -Argument ("/c `"" + (Join-Path $raiz "scripts\servico.cmd") + "`"") -WorkingDirectory $raiz
} else {
  New-ScheduledTaskAction -Execute "wscript.exe" -Argument ("//B `"" + (Join-Path $raiz "scripts\zelo-oculto.vbs") + "`"") -WorkingDirectory $raiz
}
$gatilho = @(New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME")

# VIGIA DE GRAÇA (30/10): um gatilho que repete a cada 2 minutos, para sempre. Com
# MultipleInstances=IgnoreNew (logo abaixo), enquanto o Zelo está no ar o Agendador IGNORA a
# repetição SEM CRIAR PROCESSO NENHUM — documentado pela Microsoft: não executa a nova instância
# e não para a que já está rodando. Custo parado: zero de CPU, RAM e GPU; nenhum script de
# verificação, nenhuma consulta a /saude de minuto em minuto. Se o Zelo NÃO estiver rodando
# (processo encerrado no Gerenciador de Tarefas, falha, janela fechada no modo -ComJanela), a
# próxima repetição o sobe sozinho: volta em no máximo 2 min, sem ninguém na máquina.
# Limite conhecido: isto só vale com a conta do Windows ABERTA. Se o cliente SAIR da conta (ou a
# máquina reiniciar e parar na tela de bloqueio), nada aqui sobe o Zelo — só o -AoLigar resolve.
if (-not $ComJanela) {
  $vigia = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 2)
  $vigia.Repetition.StopAtDurationEnd = $false   # duração vazia + isto = repete indefinidamente
  $gatilho += $vigia
}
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
  -Description "Zelo: sobe ao entrar no Windows, sem janela, e religa sozinho se cair (scripts\zelo-oculto.vbs -> servico.cmd). Ver docs/specs/partida.md" -Force -ErrorAction Stop | Out-Null
$janela = if ($ComJanela) { "COM janela de console (modo antigo, so para depurar), SEM vigia" } else { "SEM JANELA NENHUMA (wscript + zelo-oculto.vbs) e com VIGIA a cada 2 min" }
if ($AoLigar) {
  "tarefa Zelo registrada: sobe AO LIGAR A MAQUINA (como SYSTEM) e ao entrar no Windows; $janela; servico.cmd religa 10 s depois de cair"
} else {
  "tarefa Zelo registrada: sobe ao entrar no Windows, prioridade normal; $janela; servico.cmd religa 10 s depois de cair"
}
if (-not $ComJanela) {
  "  vigia: enquanto o Zelo esta no ar a repeticao e ignorada sem criar processo (custo zero); caido, volta em <= 2 min"
  "  limite: so com a conta do Windows aberta. Se o cliente SAIR da conta, so o -AoLigar sobe o Zelo."
}
# O desfazer de verdade e o backup mais recente que ainda tem a acao ANTIGA (cmd.exe).
$bom = Get-ChildItem (Join-Path $raiz 'medicoes') -Filter '*_tarefa-zelo-antes' -Directory -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |   # por data, não por nome: os nomes têm formatos diferentes
  Where-Object { (Get-Content (Join-Path $_.FullName 'Zelo.xml') -Raw -ErrorAction SilentlyContinue) -match '<Command>cmd\.exe' } |
  Select-Object -First 1
if ($bom) { "  desfazer: schtasks /create /tn Zelo /xml `"$($bom.FullName)\Zelo.xml`" /f" }
else { "  desfazer: nenhum backup com a tarefa antiga em medicoes\*_tarefa-zelo-antes" }
