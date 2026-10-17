@echo off
rem Atalho da Area de Trabalho: INICIAR ou REINICIAR o Zelo com seguranca.
rem Chama o caminho oficial (scripts\reinicia-producao.ps1): constroi, prova o build na pilha de
rem teste e so entao reinicia; se o teste falhar, a producao fica como esta. No fim confere que o
rem detector gasta CPU e que chega quadro de cada camera.
rem A janela fica aberta no fim para a pessoa ler o resultado.
title Zelo - iniciar / reiniciar
echo.
echo   Iniciando ou reiniciando o Zelo. Pode levar 1 a 2 minutos.
echo   Nao feche esta janela ate aparecer o resultado.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0reinicia-producao.ps1"
set CODIGO=%errorlevel%
echo.
if "%CODIGO%"=="0" (
  echo   ================================================
  echo    ZELO NO AR. Pode fechar esta janela.
  echo   ================================================
) else (
  echo   ================================================
  echo    ALGO DEU ERRADO ^(codigo %CODIGO%^).
  echo    Leia as linhas acima e avise o suporte.
  echo   ================================================
)
echo.
pause
