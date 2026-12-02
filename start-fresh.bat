@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 goto extract
if not exist "start.bat" goto extract
if not exist "server\fresh-start.mjs" goto extract
if not exist "scripts\find-node.bat" goto extract

echo Use this once to leave your test entries in the existing vault and start with an empty Archive.
echo The new vault uses the same password, recovery key and Gemini settings.
choice.exe /N /C YN /M "Start an empty personal vault? [Y/N] "
if errorlevel 2 exit /b 0
if not errorlevel 1 exit /b 1
call "scripts\find-node.bat"
if errorlevel 1 goto failed
node.exe server\fresh-start.mjs
if errorlevel 1 goto failed
call "%~dp0start.bat" --personal
exit /b %ERRORLEVEL%

:extract
echo Extract the entire Unfiltered ZIP before opening start-fresh.bat.
:failed
pause
exit /b 1
