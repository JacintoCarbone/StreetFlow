@echo off
setlocal enabledelayedexpansion
title StreetFlow - Servidor Local
cd /d "%~dp0"

set "PYCMD="

:: 1. Probar py -3
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 -c "import json,sqlite3" >nul 2>nul
  if !errorlevel!==0 (
    set "PYCMD=py -3"
    goto :found
  )
)

:: 2. Probar python (descartando stub de Microsoft Store)
where python >nul 2>nul
if %errorlevel%==0 (
  python -c "import json,sqlite3" >nul 2>nul
  if !errorlevel!==0 (
    set "PYCMD=python"
    goto :found
  )
)

:: 3. Buscar Python incluido en Blender
for /d %%B in ("C:\Program Files\Blender Foundation\Blender*") do (
  for /d %%V in ("%%B\*") do (
    if exist "%%V\python\bin\python.exe" (
      "%%V\python\bin\python.exe" -c "import json,sqlite3" >nul 2>nul
      if !errorlevel!==0 (
        set "PYCMD="%%V\python\bin\python.exe""
        goto :found
      )
    )
  )
)

echo.
echo [ERROR] No se encontro Python 3 en esta PC.
echo Instala Python 3 desde https://www.python.org/downloads/
echo (marca la casilla "Add Python to PATH" al instalar).
echo.
pause
exit /b 1

:found
echo Usando Python: %PYCMD%
echo Iniciando StreetFlow en http://localhost:8080 ...
start "" "http://localhost:8080"
%PYCMD% server.py 8080
pause
