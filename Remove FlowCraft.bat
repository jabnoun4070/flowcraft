@echo off
rem Takes the program away. Your projects stay in their folder.
setlocal
title Remove FlowCraft
set "PY="
py -3 -V >nul 2>nul && set "PY=py -3"
if not defined PY python -V >nul 2>nul && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\PapershelfApp\Scripts\python.exe" set PY="%LOCALAPPDATA%\PapershelfApp\Scripts\python.exe"
cd /d "%~dp0"
%PY% -m flowcraft uninstall
pause
