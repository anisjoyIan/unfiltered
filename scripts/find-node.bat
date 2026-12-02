@echo off
rem This script is called inside setup.bat or start.bat's local environment.
set "UNFILTERED_NODE_CHECK=%~dp0check-node.mjs"
where.exe node.exe >nul 2>nul
if not errorlevel 1 (
    node.exe "%UNFILTERED_NODE_CHECK%" >nul 2>nul
    if not errorlevel 1 exit /b 0
)

rem File Explorer can retain an older PATH after Node.js is installed.
if defined ProgramW6432 (
    call :try_node "%ProgramW6432%\nodejs"
    if not errorlevel 1 exit /b 0
)
if defined ProgramFiles (
    call :try_node "%ProgramFiles%\nodejs"
    if not errorlevel 1 exit /b 0
)
if defined LOCALAPPDATA (
    call :try_node "%LOCALAPPDATA%\Programs\nodejs"
    if not errorlevel 1 exit /b 0
)

where.exe node.exe >nul 2>nul
if errorlevel 1 goto node_missing
node.exe "%UNFILTERED_NODE_CHECK%"
exit /b 1

:try_node
if not exist "%~1\node.exe" exit /b 1
"%~1\node.exe" "%UNFILTERED_NODE_CHECK%" >nul 2>nul
if errorlevel 1 exit /b 1
set "PATH=%~1;%PATH%"
exit /b 0

:node_missing
echo Windows could not find Node.js.
echo If Node.js is installed, sign out and back in or run this script from the Node.js command prompt.
echo Otherwise, install Node.js 26 or 24 LTS from https://nodejs.org/.
exit /b 1
