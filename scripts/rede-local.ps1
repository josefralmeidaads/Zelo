# Porta de entrada manual para as rotas locais das câmeras (20/10). A decisão mora toda em
# scripts\rede-rotas.mjs (Node, ~45 ms de CPU): aqui só se confere o administrador e se chama.
# Quem roda sozinho é a tarefa "Zelo rede" (scripts\instala-rede-local.ps1), que chama o mesmo
# decisor. Uma lógica só, duas portas.
#
#   powershell -File scripts\rede-local.ps1            # prévia: diz o que faria, sem mudar nada
#   powershell -File scripts\rede-local.ps1 -Aplicar   # aplica (precisa de administrador)
#   powershell -File scripts\rede-local.ps1 -Desfazer  # tira as rotas que o Zelo pôs
#
# Por quê: a rota aceita do Tailscale ganha da placa de rede, então até câmera que está ao lado
# dá a volta pelo túnel e passa a depender de outro PC estar ligado. Medido em 20/10: 28,1 ms
# pelo túnel contra 14,7 ms direto. Ver docs\specs\rede-local.md.
param(
  [switch] $Aplicar,
  [switch] $Desfazer
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$decisor = Join-Path $PSScriptRoot 'rede-rotas.mjs'

function Elevado {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (($Aplicar -or $Desfazer) -and -not (Elevado)) {
  Write-Output 'Mexer em rota exige administrador. Abra o PowerShell como administrador e rode de novo.'
  Write-Output '(Sem administrador dá para ver a prévia: powershell -File scripts\rede-local.ps1)'
  exit 1
}

if ($Desfazer) {
  & node $decisor --desfazer
  exit $LASTEXITCODE
}

if ($Aplicar) {
  # O estado anterior fica guardado antes de qualquer mudança (regra do projeto para Windows).
  $pasta = Join-Path $raiz ('medicoes\' + (Get-Date -Format 'yyyy-MM-dd_HHmm') + '_rotas')
  New-Item -ItemType Directory -Force -Path $pasta | Out-Null
  Get-NetRoute -AddressFamily IPv4 | Sort-Object DestinationPrefix |
    Format-Table DestinationPrefix, NextHop, RouteMetric, InterfaceMetric, InterfaceAlias -AutoSize |
    Out-String -Width 200 | Out-File (Join-Path $pasta 'antes.txt') -Encoding utf8
  Write-Output "estado anterior guardado em $pasta\antes.txt"
  & node $decisor --auto
  Write-Output ''
  Write-Output "Confira no painel (Ajustes > Rede das câmeras, botão 'Testar os endereços agora'):"
  Write-Output "o aviso 'dando volta pelo Tailscale' deve sumir das câmeras daqui."
  Write-Output "Para voltar atrás: -Desfazer (ou reiniciar o Windows: a rota não é persistente)."
  exit $LASTEXITCODE
}

& node $decisor
exit $LASTEXITCODE
