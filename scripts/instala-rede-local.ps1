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
  [switch] $ComMetrica,   # ver "Métrica das placas", abaixo
  [string] $Nome = 'Zelo rede'
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$decisor = Join-Path $PSScriptRoot 'rede-rotas.mjs'
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
$marcaMetrica = Join-Path $raiz '.zelo-metricas.json'

# ── Métrica das placas (-ComMetrica) ─────────────────────────────────────────────────────
# Rota de host resolve quando o Tailscale anuncia a rede INTEIRA (/24): /32 é mais específico e
# ganha. Não resolve quando ele anuncia a câmera sozinha (/32, como as câmeras 6 e 7 em 20/10):
# aí empata no tamanho e decide a métrica — 5 do túnel contra 35/40 da placa. Baixar a métrica
# da placa desempata. Medido em 20/10: nada mais empata hoje, então o efeito fica nessas rotas.
# A métrica anterior de cada placa vai para .zelo-metricas.json e volta com -Remover.
function AjustaMetricas {
  # Rodar o instalador duas vezes não pode apagar a métrica de ORIGEM: na segunda vez o que
  # está valendo já é 2/3, e guardar isso como "antes" deixaria o -Remover sem para onde voltar.
  if (Test-Path $marcaMetrica) {
    Write-Output '  (a métrica de origem já está guardada de uma instalação anterior; mantida)'
    foreach ($nome in 'Ethernet', 'Wi-Fi') {
      $ip = Get-NetIPInterface -InterfaceAlias $nome -AddressFamily IPv4 -ErrorAction SilentlyContinue
      if ($ip) { Write-Output ("  {0,-10} métrica {1}" -f $nome, $ip.InterfaceMetric) }
    }
    return
  }
  $antes = @()
  $i = 2
  foreach ($nome in 'Ethernet', 'Wi-Fi') {
    $ip = Get-NetIPInterface -InterfaceAlias $nome -AddressFamily IPv4 -ErrorAction SilentlyContinue
    if (-not $ip) { continue }
    $antes += [pscustomobject]@{ alias = $nome; metrica = $ip.InterfaceMetric; automatica = "$($ip.AutomaticMetric)" }
    Set-NetIPInterface -InterfaceAlias $nome -AddressFamily IPv4 -InterfaceMetric $i
    Write-Output ("  {0,-10} métrica {1} -> {2}" -f $nome, $ip.InterfaceMetric, $i)
    $i++   # Ethernet 2, Wi-Fi 3: a ordem entre elas continua a mesma de antes
  }
  if ($antes) { @{ quando = (Get-Date).ToString('s'); placas = $antes } | ConvertTo-Json -Depth 4 | Out-File $marcaMetrica -Encoding utf8 }
}

function VoltaMetricas {
  if (-not (Test-Path $marcaMetrica)) { return }
  foreach ($p in (Get-Content $marcaMetrica -Raw | ConvertFrom-Json).placas) {
    try {
      if ($p.automatica -eq 'Enabled') { Set-NetIPInterface -InterfaceAlias $p.alias -AddressFamily IPv4 -AutomaticMetric Enabled }
      else { Set-NetIPInterface -InterfaceAlias $p.alias -AddressFamily IPv4 -InterfaceMetric $p.metrica }
      Write-Output "  $($p.alias): métrica de volta ao que era"
    } catch { Write-Output "  $($p.alias): não deu para voltar a métrica ($($_.Exception.Message))" }
  }
  Remove-Item $marcaMetrica -Force
}

function Elevado {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

if ($Remover) {
  if (-not (Elevado)) { Write-Output 'Abra o PowerShell como administrador para remover.'; exit 1 }
  & node $decisor --desfazer
  VoltaMetricas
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
if ($ComMetrica) {
  Write-Output ''
  Write-Output '  E TAMBÉM (-ComMetrica): métrica das placas Ethernet -> 2 e Wi-Fi -> 3.'
  Write-Output '    Para quê: a câmera que o Tailscale anuncia sozinha (/32, como as 6 e 7) empata'
  Write-Output '    com a rota local no tamanho, e aí quem decide é a métrica (5 do túnel contra'
  Write-Output '    35/40 das placas). Baixar desempata. A ordem entre Ethernet e Wi-Fi não muda,'
  Write-Output '    e nada mais empata hoje. Volta ao que era com -Remover.'
}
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
  # Só a lista de permissões, sem mexer no DONO da tarefa: pôr SYSTEM como dono dá
  # 0x8007051B (medido em 20/10) — nem administrador faz isso sem privilégio de restauração,
  # e não é preciso. SY/BA = SYSTEM e administradores mandam; GRGX = o dono do Zelo só LÊ e
  # EXECUTA (não altera a tarefa).
  $sddl = "D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGX;;;$sid)"
  $svc = New-Object -ComObject Schedule.Service
  $svc.Connect()
  $svc.GetFolder('\').GetTask($Nome).SetSecurityDescriptor($sddl, 0)
  Write-Output "permissão dada a $dono para o Zelo poder pedir reavaliação (só ler e executar)"
} catch {
  Write-Output "AVISO: não deu para liberar o pedido do Zelo ($($_.Exception.Message))."
  Write-Output "       A tarefa funciona pelos gatilhos do Windows; só a reavaliação sob demanda fica de fora."
}

# A métrica vai ANTES da primeira execução: é ela que decide o empate, então o decisor já põe
# (e confere) as rotas que passaram a valer a pena.
if ($ComMetrica) {
  Write-Output 'métrica das placas:'
  AjustaMetricas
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
