@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 goto extract
if not exist "package-lock.json" goto extract
if not exist "scripts\find-node.bat" goto extract
if not exist "scripts\check-node.mjs" goto extract

call "scripts\find-node.bat"
if errorlevel 1 goto failed
where.exe npm.cmd >nul 2>nul
if errorlevel 1 goto npm_missing

echo Installing Unfiltered dependencies. An internet connection is needed for this step.
if not exist "dist\index.html" goto build
call npm.cmd ci --no-audit --no-fund --omit=dev
if errorlevel 1 goto failed
goto finish

:build
call npm.cmd ci --no-audit --no-fund --include=dev
if errorlevel 1 goto failed
echo Building Unfiltered...
call npm.cmd run build
if errorlevel 1 goto failed

:finish
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0scripts\create-shortcut.ps1"
echo.
echo Setup complete.
if /i "%~1"=="--from-start" exit /b 0
echo Double-click start.bat to open Unfiltered.
pause
exit /b 0

:npm_missing
echo Node.js was found, but npm.cmd is missing. Open the Node.js command prompt and try setup again.
goto failed

:extract
echo Right-click the downloaded ZIP, choose Extract All, and run setup.bat from the extracted Unfiltered folder.

:failed
echo Setup did not finish. Check the message above.
if /i not "%~1"=="--from-start" pause
exit /b 1
