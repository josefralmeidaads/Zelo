@echo off
rem Sobe o Zelo: o turbo reconstroi o que mudou (com cache) e SAI; em execucao
rem fica so o node do gateway (que serve o painel e inicia o detector).
rem Medido (09/10): -145 MB de RAM e partida ~1 s mais rapida que "turbo run start",
rem que deixava turbo + pnpm vivos sem uso. Fechar a janela encerra tudo.
title ZELO_SECURY_LEVE
cd /d "%~dp0.."
call node_modules\.bin\turbo run build --output-logs=errors-only
if errorlevel 1 (
  echo.
  echo Falha no build do Zelo. Veja o erro acima.
  pause
  exit /b 1
)
cd apps\gateway
node dist\index.js
