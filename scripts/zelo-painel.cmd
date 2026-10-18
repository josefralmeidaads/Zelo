@echo off
rem Atalho "ZELO SECURY (PAINEL)" da Area de Trabalho.
rem A conversa com o cliente esta em scripts\zelo-painel.ps1 (portugues simples). Aqui so se
rem chama o PowerShell; a janela some sozinha quando da tudo certo.
title Zelo - painel
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0zelo-painel.ps1" %*
