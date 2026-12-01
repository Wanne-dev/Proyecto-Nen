@echo off
setlocal EnableExtensions
pushd "%~dp0"
title BANCA NEN - Arranque local
echo [1/4] Verificando PostgreSQL...
powershell -NoProfile -ExecutionPolicy Bypass -File "app\scripts\asegurar-postgres.ps1"
if errorlevel 1 goto :error
echo [2/4] Preparando datos ficticios...
node "app\scripts\seed-local.cjs"
if errorlevel 1 goto :error
echo [3/4] Iniciando backend y frontend...
powershell -NoProfile -ExecutionPolicy Bypass -File "app\scripts\iniciar-local.ps1"
if errorlevel 1 goto :error
echo [4/4] Verificando 2FA del administrador...
node "app\scripts\configurar-2fa.cjs"
if errorlevel 1 echo Aviso: el 2FA no se pudo configurar; revisa el mensaje anterior.
echo.
echo Listo. Abre http://localhost:5173/login
echo.
type "ACCESOS-LOCAL.txt"
start "" "http://localhost:5173/login"
pause
exit /b 0
:error
echo.
echo No se pudo iniciar. Revisa backend.log, backend-error.log, frontend.log o postgres.log.
pause
exit /b 1
