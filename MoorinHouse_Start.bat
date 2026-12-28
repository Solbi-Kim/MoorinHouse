@echo off
setlocal
cd /d "%~dp0" || exit /b 1

if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js was not found. Run MoorinHouse_Setup.bat first.
    pause
    exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
    echo Vite was not found. Run MoorinHouse_Setup.bat first.
    pause
    exit /b 1
)

set "BROWSER=chrome"
node.exe "node_modules\vite\bin\vite.js" --open
if errorlevel 1 pause
