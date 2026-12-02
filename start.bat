@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 goto extract
if not exist "package.json" goto extract
if not exist "setup.bat" goto extract
if not exist "scripts\find-node.bat" goto extract
if not exist "scripts\check-node.mjs" goto extract
if not exist "server\index.mjs" goto extract

call "scripts\find-node.bat"
if errorlevel 1 goto failed
if not exist "node_modules\express\package.json" goto setup
if not exist "dist\index.html" goto setup
goto launch

:setup
echo Unfiltered needs a one-time setup. Keep this window open while it installs the local server.
call "%~dp0setup.bat" --from-start
if errorlevel 1 goto failed

:launch
if "%~1"=="" (
    node.exe server\index.mjs --open
) else (
    node.exe server\index.mjs --open "%~1"
)
if errorlevel 1 goto failed
exit /b 0

:extract
echo Right-click the downloaded ZIP, choose Extract All, and run start.bat from the extracted Unfiltered folder.

:failed
pause
exit /b 1
