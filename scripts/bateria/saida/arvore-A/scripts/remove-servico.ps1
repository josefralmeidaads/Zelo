# Desfaz scripts\instala-servico.ps1: para e remove a tarefa "Zelo". O atalho volta a ser o jeito de subir.
Stop-ScheduledTask -TaskName "Zelo" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "Zelo" -Confirm:$false -ErrorAction SilentlyContinue
"tarefa Zelo removida"
