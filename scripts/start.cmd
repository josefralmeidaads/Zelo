@echo off
rem Sobe o Zelo buildado: gateway (serve o painel) + detector.
rem `node` direto em vez de `pnpm start`: evita um processo pnpm residente.
title ZELO_SECURY_LEVE
cd /d "%~dp0.."
node apps\gateway\dist\index.js
