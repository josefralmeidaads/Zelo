# Derruba SÓ a pilha de teste de 9 câmeras (porta 4801): o gateway do pilha9.pid, o detector
# filho dele, o lançador (pilha9.mjs), a câmera RTSP de mentira, a central de mentira (9915),
# o push falso e a rede lenta de mentira (rede4g.mjs). A produção (porta 4800) não é tocada:
# nada aqui mata por porta, só pela linha de comando.
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
# Lido aqui fora: dentro do bloco do Where-Object, $args é o do bloco (vazio), e a rede de
# mentira nunca era derrubada (13/10: ficou uma no ar ocupando as portas 4900–4906).
$rede = $args -contains '-Rede'
$gw = [int](Get-Content (Join-Path $aqui 'pilha9.pid') -ErrorAction SilentlyContinue)
$todos = Get-CimInstance Win32_Process
$alvos = @()
if ($gw) {
  $p = $todos | Where-Object { $_.ProcessId -eq $gw -and $_.CommandLine -like '*dist/index.js*' }
  if ($p) {
    $alvos += $gw
    $alvos += @($todos | Where-Object { $_.ParentProcessId -eq $gw } | ForEach-Object { $_.ProcessId })
    $alvos += @($todos | Where-Object { $alvos -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })
  }
}
$alvos += @($todos | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -like '*rtsp-teste.py*' } | ForEach-Object { $_.ProcessId })
$alvos += @($todos | Where-Object { $_.Name -eq 'node.exe' -and ($_.CommandLine -like '*pilha9.mjs*' -or $_.CommandLine -like '*central-falsa.ts*9915*' -or $_.CommandLine -like '*push-falso.mjs*' -or ($rede -and $_.CommandLine -like '*rede4g.mjs*')) } | ForEach-Object { $_.ProcessId })
foreach ($id in ($alvos | Select-Object -Unique)) {
  try { Stop-Process -Id $id -Force -Confirm:$false -ErrorAction Stop; "parou $id" } catch {}
}
