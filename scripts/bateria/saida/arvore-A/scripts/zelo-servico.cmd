@echo off
rem Atalho "ZELO SECURY (REINICIAR)" da Area de Trabalho.
rem Toda a conversa com o cliente esta em scripts\zelo-reiniciar.ps1 (portugues simples, sem
rem mensagem crua). Aqui so se chama o PowerShell e se garante que a janela nao some sozinha.
title Zelo - reiniciar
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0zelo-reiniciar.ps1"
if errorlevel 1 (
  echo.
  echo   Algo deu errado. Avise o suporte e mostre esta tela.
  echo.
  pause
)
