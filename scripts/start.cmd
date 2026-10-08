@echo off
rem Sobe o Zelo pelo turbo: reconstrói o que mudou (com cache) e roda o
rem gateway buildado, que serve o painel e inicia o detector.
title ZELO_SECURY_LEVE
cd /d "%~dp0.."
call node_modules\.bin\turbo run start
