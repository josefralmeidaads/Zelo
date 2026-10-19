@echo off
rem Ferramenta de licenças do Zelo (só no PC do dono). Ex.: zelo-licenca.cmd vencimentos
node --experimental-transform-types --no-warnings "%~dp0zelo-licenca.ts" %*
