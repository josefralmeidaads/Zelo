@echo off
rem Partida do Zelo pela tarefa do Windows (scripts\instala-servico.ps1): igual ao start.cmd, mas
rem sem janela, sem "pause" e RELIGANDO SOZINHO. A opção "reiniciar se falhar" da tarefa não vale
rem quando o programa sai com erro (medido em 13/10: derrubado, não voltou em 3 min); por isso o
rem laço fica aqui: o gateway caiu -> 10 s -> sobe de novo. Para parar de vez: Stop-ScheduledTask
rem (ou scripts\remove-servico.ps1), que encerra este laço.
cd /d "%~dp0.."
if not exist logs mkdir logs
node scripts\build-se-mudou.mjs >> logs\servico.log 2>&1
if errorlevel 1 exit /b 1
cd apps\gateway
:volta
node dist\index.js >> ..\..\logs\servico.log 2>&1
echo [servico] gateway saiu com codigo %errorlevel%; religando em 10 s >> ..\..\logs\servico.log
rem "timeout" não funciona sem console (tarefa agendada); ping serve de espera
ping -n 11 127.0.0.1 > nul
goto volta
