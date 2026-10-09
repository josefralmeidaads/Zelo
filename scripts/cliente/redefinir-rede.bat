@echo off
rem Zelo - Redefinir rede e reiniciar (o mesmo que Configuracoes > Rede e Internet >
rem Redefinicao de rede), garantindo que o Tailscale volte sozinho depois.
rem Para o cliente: copiar para a Area de Trabalho e dar duplo clique.
title Redefinir rede

rem Precisa de administrador: se nao tiver, pede e reabre.
net session >nul 2>&1
if errorlevel 1 (
    echo Pedindo permissao de administrador...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo.
echo  Este procedimento vai:
echo    1. Deixar o Tailscale iniciando sozinho (mesmo sem ninguem logado)
echo    2. Redefinir todas as conexoes de rede para o padrao
echo    3. Reiniciar o computador
echo.
echo  A internet vai cair por alguns minutos. Salve os arquivos abertos.
echo.
choice /c SN /m " Continuar"
if errorlevel 2 exit /b

set "TS=%ProgramFiles%\Tailscale\tailscale.exe"

echo.
echo [1/3] Tailscale iniciando sozinho...
rem Antes do reset: o comando do Tailscale precisa do servico no ar.
sc config Tailscale start= auto >nul
if exist "%TS%" (
    "%TS%" set --unattended=true
) else (
    echo   Tailscale nao encontrado em "%TS%"
)

echo.
echo [2/3] Redefinindo a rede...
netsh winsock reset
netsh int ip reset
netsh int ipv6 reset
ipconfig /flushdns
rem Reinstala os adaptadores de rede (o que o botao do Windows faz). O adaptador
rem do Tailscale e recriado sozinho quando o servico sobe apos o reinicio.
netcfg -d

echo.
echo [3/3] Reiniciando em 30 segundos... (para cancelar: shutdown /a)
shutdown /r /t 30 /c "Redefinicao de rede concluida. O computador vai reiniciar."
timeout /t 25
