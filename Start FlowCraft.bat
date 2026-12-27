@echo off
rem Double-click this file. It puts FlowCraft on your computer, makes the icon on the desktop and opens it.
rem It needs Python 3.10 or later, and nothing else. No internet is used.
setlocal
title FlowCraft
if not exist "%~dp0flowcraft\app.py" goto notunzipped
set "PY="
py -3 -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>nul && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\PapershelfApp\Scripts\python.exe" set PY="%LOCALAPPDATA%\PapershelfApp\Scripts\python.exe"
if not defined PY goto nopython
cd /d "%~dp0"
%PY% -m flowcraft install
if errorlevel 1 goto failed
exit /b
:notunzipped
echo Please unzip the whole file first: right-click the zip, choose Extract All,
echo then double-click Start FlowCraft in the new folder.
pause
exit /b 1
:nopython
echo Python 3.10 or later was not found.
echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then double-click this file again.
pause
exit /b 1
:failed
echo.
echo FlowCraft could not start. Take a picture of this window.
pause
exit /b 1
