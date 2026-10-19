@echo off
rem Sobe o Zelo: reconstroi so o que mudou e SAI; em execucao fica so o node do gateway
rem (que serve o painel e inicia o detector). Fechar a janela encerra tudo.
rem Medido (09/10): -145 MB de RAM contra "turbo run start", que deixava turbo + pnpm vivos.
rem 11/10: o build de partida deixou de usar o turbo.exe (o Smart App Control do Windows
rem passou a bloquea-lo e o atalho parava aqui): scripts\build-se-mudou.mjs so usa o node.
title ZELO_SECURY_LEVE
cd /d "%~dp0.."
rem 17/10: com a tarefa "Zelo" do Windows no ar, clicar neste atalho subia um SEGUNDO gateway e ele
rem morria com a porta ocupada (erro cru na tela do cliente). Confere antes e avisa em portugues.
node scripts\porta-livre.mjs
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
node scripts\build-se-mudou.mjs
if errorlevel 1 (
  echo.
  echo Falha no build do Zelo. Veja o erro acima.
  pause
  exit /b 1
)
cd apps\gateway
node dist\index.js
