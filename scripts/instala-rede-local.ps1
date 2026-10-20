# Cria a tarefa "Zelo rede": acerta as rotas locais das câmeras sozinha, sem nada ficar rodando.
#
# O problema: a rota aceita do Tailscale ganha da placa de rede, então câmera que está ao lado
# dá a volta pelo túnel e passa a depender de outro PC estar ligado (medido em 20/10: 28,1 ms
# contra 14,7 ms, e os canais 1–4 caíram quando o PC do escritório desligou). Quem conserta é
# uma rota de host, e escrever rota exige administrador — que o Zelo não tem, de propósito.
#
# A solução: uma tarefa separada, minúscula, com privilégio alto, que o WINDOWS acorda:
#   - ao ligar a máquina (antes de qualquer usuário entrar);
#   - quando uma rede conecta (evento 10000) ou cai (evento 10001);
#   - quando o Zelo pede (schtasks /run, que um programa SEM privilégio pode fazer).
# Parado não custa nada: nenhum processo de pé, nenhuma verificação de tempos em tempos.
# Cada acordada são ~1,6 s de relógio e ~45 ms de CPU (node scripts\rede-rotas.mjs --auto).
#
#   powershell -File scripts\instala-rede-local.ps1            # prévia: o que seria criado
#   powershell -File scripts\instala-rede-local.ps1 -Instalar  # cria (precisa de administrador)
#   powershell -File scripts\instala-rede-local.ps1 -Remover   # apaga a tarefa e desfaz as rotas
#
# Ver docs\specs\rede-local.md.
param(
  [switch] $Instalar,
  [switch] $Remover,
  [string] $Nome = 'Zelo rede'
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$decisor = Join-Path $PSScriptRoot 'rede-rotas.mjs'
$node = (Get-Command node -ErrorAction SilentlyContinue).Source

function Elevado {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

if ($Remover) {
  if (-not (Elevado)) { Write-Output 'Abra o PowerShell como administrador para remover.'; exit 1 }
  & node $decisor --desfazer
  if (Get-ScheduledTask -TaskName $Nome -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $Nome -Confirm:$false
    Write-Output "tarefa '$Nome' removida"
  } else {
    Write-Output "tarefa '$Nome' não existia"
  }
  Write-Output 'Pronto: tudo como era antes (o Zelo volta a usar o caminho de fora).'
  exit 0
}

if (-not $node) { Write-Output 'node não encontrado no PATH. Instale o Node ou rode pelo terminal do Zelo.'; exit 1 }

Write-Output "O que seria criado:"
Write-Output "  Tarefa do Windows : $Nome"
Write-Output "  Roda              : $node `"$decisor`" --auto --calado"
Write-Output "  Como              : SYSTEM, privilégio alto (é o que permite escrever rota)"
Write-Output "  Acorda            : ao ligar a máquina; quando uma rede conecta (evento 10000)"
Write-Output "                      ou cai (10001); e quando o Zelo pedir"
Write-Output "  Parado            : nada rodando, nada verificando de tempos em tempos"
Write-Output "  Desfazer          : powershell -File scripts\instala-rede-local.ps1 -Remover"
Write-Output ''

if (-not $Instalar) {
  Write-Output 'Isto foi só a prévia. Para criar: powershell -File scripts\instala-rede-local.ps1 -Instalar'
  exit 0
}
if (-not (Elevado)) { Write-Output 'Abra o PowerShell como administrador para criar a tarefa.'; exit 1 }

# Estado anterior guardado antes de mexer (regra do projeto para mudanças no Windows).
$pasta = Join-Path $raiz ('medicoes\' + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '_tarefa-rede')
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
Get-NetRoute -AddressFamily IPv4 | Sort-Object DestinationPrefix |
  Format-Table DestinationPrefix, NextHop, RouteMetric, InterfaceMetric, InterfaceAlias -AutoSize |
  Out-String -Width 200 | Out-File (Join-Path $pasta 'rotas-antes.txt') -Encoding utf8
Get-ScheduledTask | Select-Object TaskName, State | Sort-Object TaskName |
  Out-String -Width 120 | Out-File (Join-Path $pasta 'tarefas-antes.txt') -Encoding utf8
Write-Output "estado anterior guardado em $pasta"

if (Get-ScheduledTask -TaskName $Nome -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $Nome -Confirm:$false   # recriar limpo
}

$acao = New-ScheduledTaskAction -Execute $node -Argument "`"$decisor`" --auto --calado" -WorkingDirectory $raiz

# Gatilho por evento: o Windows avisa quando uma rede conecta/cai. Nada de verificar de
# tempos em tempos — por isso o custo parado é zero.
function GatilhoEvento([int] $id) {
  $xml = @"
<QueryList><Query Id="0" Path="Microsoft-Windows-NetworkProfile/Operational">
<Select Path="Microsoft-Windows-NetworkProfile/Operational">*[System[EventID=$id]]</Select>
</Query></QueryList>
"@
  $g = Get-CimClass -ClassName MSFT_TaskEventTrigger -Namespace Root/Microsoft/Windows/TaskScheduler
  $t = New-CimInstance -CimClass $g -ClientOnly
  $t.Enabled = $true
  $t.Subscription = $xml
  $t.Delay = 'PT3S'   # deixa a rede assentar antes de decidir
  $t
}

$gatilhos = @((New-ScheduledTaskTrigger -AtStartup), (GatilhoEvento 10000), (GatilhoEvento 10001))
$quem = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
# Nada de parar no meio, nada de repetir, e some da fila se demorar: é um script de 2 s.
$opc = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew -StartWhenAvailable

Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilhos -Principal $quem -Settings $opc `
  -Description 'Zelo: poe as cameras da rede local no caminho direto (sem o Tailscale no meio). Ver docs/specs/rede-local.md' | Out-Null
Write-Output "tarefa '$Nome' criada"

# Tarefa de SYSTEM é fechada: sem isto, o Zelo (que roda SEM privilégio) leva "Acesso negado" ao
# tentar pedir a reavaliação — medido em 20/10. Aqui se dá ao DONO do Zelo o direito de LER e
# EXECUTAR esta tarefa, e só isso: ele continua sem poder mudá-la. Como o Register-ScheduledTask
# não aceita descritor de segurança, a tarefa é regravada pela interface do próprio Agendador.
$dono = (Get-ScheduledTask -TaskName 'Zelo' -ErrorAction SilentlyContinue).Principal.UserId
if (-not $dono) { $dono = "$env:USERDOMAIN\$env:USERNAME" }
try {
  $sid = (New-Object Security.Principal.NTAccount($dono)).Translate([Security.Principal.SecurityIdentifier]).Value
  # SY/BA = SYSTEM e administradores mandam; GRGX = o dono só lê e executa.
  $sddl = "O:SYG:SYD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;$sid)"
  $xml = Export-ScheduledTask -TaskName $Nome
  $svc = New-Object -ComObject Schedule.Service
  $svc.Connect()
  # 6 = criar ou atualizar; 5 = entrar como conta de serviço (SYSTEM)
  $svc.GetFolder('\').RegisterTaskDefinition($Nome, $xml, 6, 'SYSTEM', $null, 5, $sddl) | Out-Null
  Write-Output "permissão dada a $dono para o Zelo poder pedir reavaliação (só ler e executar)"
} catch {
  Write-Output "AVISO: não deu para liberar o pedido do Zelo ($($_.Exception.Message))."
  Write-Output "       A tarefa funciona pelos gatilhos do Windows; só a reavaliação sob demanda fica de fora."
}

# Confere agora, já, em vez de descobrir no dia em que a câmera cair.
Start-ScheduledTask -TaskName $Nome
Start-Sleep -Seconds 5
$ultimo = (Get-ScheduledTaskInfo -TaskName $Nome).LastTaskResult
Write-Output "primeira execução: resultado $ultimo (0 = tudo certo)"

Write-Output ''
Write-Output 'Agora confira no painel (Ajustes > Rede das câmeras, "Testar os endereços agora"):'
Write-Output 'o aviso "dando volta pelo Tailscale" deve sumir das câmeras daqui.'
Write-Output 'Para voltar atrás a qualquer momento: -Remover.'
