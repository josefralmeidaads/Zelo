@echo off
rem Partida do Zelo pela tarefa do Windows (scripts\instala-servico.ps1): igual ao start.cmd, mas
rem sem janela, sem "pause" e RELIGANDO SOZINHO. A opção "reiniciar se falhar" da tarefa não vale
rem quando o programa sai com erro (medido em 13/10: derrubado, não voltou em 3 min); por isso o
rem laço fica aqui: o gateway caiu -> 10 s -> sobe de novo. Para parar de vez: Stop-ScheduledTask
rem (ou scripts\remove-servico.ps1), que encerra este laço.
cd /d "%~dp0.."
if not exist logs mkdir logs
rem Espera o Tailscale conectar (17/10). Nao e obrigatorio: o detector tenta a camera para sempre.
rem Mas ao entrar no Windows o Tailscale leva alguns segundos, e subir antes dele leva cada camera
rem ao teto de 15 s de espera (primeira imagem ate ~1 min). Nunca impede a partida: estourou, sobe.
node scripts\espera-rede.mjs 45 >> logs\servico.log 2>&1
node scripts\build-se-mudou.mjs >> logs\servico.log 2>&1
rem 30/10: build quebrado nao derruba mais a producao. Com o vigia (gatilho que repete a cada
rem 2 min), um "exit /b 1" aqui viraria tentativa de build a cada 2 min para sempre e o cliente
rem ficaria sem camera por causa de um erro de compilacao. Se ja existe build anterior, sobe COM
rem ELE e registra; so desiste se nunca houve build. Quem quer o build novo conferido e o
rem scripts\reinicia-producao.ps1, que faz build + fumaca e reprova.
if errorlevel 1 (
  if exist apps\gateway\dist\index.js (
    echo [servico] %DATE% %TIME% build falhou; subindo com o build ANTERIOR >> logs\servico.log
  ) else (
    echo [servico] %DATE% %TIME% build falhou e nao existe build anterior; nada a subir >> logs\servico.log
    exit /b 1
  )
)
cd apps\gateway
:volta
node dist\index.js >> ..\..\logs\servico.log 2>&1
echo [servico] %DATE% %TIME% gateway saiu com codigo %errorlevel%; religando em 10 s >> ..\..\logs\servico.log
rem "timeout" não funciona sem console (tarefa agendada); ping serve de espera
ping -n 11 127.0.0.1 > nul
goto volta
