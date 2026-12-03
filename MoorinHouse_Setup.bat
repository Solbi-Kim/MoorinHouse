@echo off
setlocal EnableExtensions
cd /d "%~dp0" || exit /b 1
title Moorin House Setup

if not exist "package-lock.json" (
    echo package-lock.json was not found. Keep this file in the project folder.
    goto :failed
)

if exist "%ProgramFiles%\nodejs\npm.cmd" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Installing Node.js LTS...
    where winget.exe >nul 2>&1
    if errorlevel 1 (
        echo Install App Installer or Node.js LTS, then run this file again.
        goto :failed
    )
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    if errorlevel 1 goto :failed
)

if exist "%ProgramFiles%\nodejs\npm.cmd" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Reopen this window and run this file again to pick up the Node.js PATH.
    goto :failed
)

echo Installing project dependencies, including Vite...
call npm.cmd ci --include=dev
if errorlevel 1 goto :failed

echo Setup complete. Double-click MoorinHouse_Start.bat to start the app.
pause
exit /b 0

:failed
echo Setup could not finish. See the message above.
pause
exit /b 1
