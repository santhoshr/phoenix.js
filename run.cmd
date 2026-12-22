@echo off
setlocal EnableExtensions EnableDelayedExpansion

:: ============================================================================
:: run.cmd -- Launch PhoenixWin (phoenix-win.exe)
:: ============================================================================
::
:: MODES (default: release):
::   release    win\bin\Release\net10.0-windows\phoenix-win.exe
::   debug      win\bin\Debug\net10.0-windows\phoenix-win.exe
::   publish    win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
::              (aliases: single, singlefile, standalone)
::   help       Show this usage summary
::
:: FLAGS (may be placed in any order):
::   --npm, -n  Run `npm run build` (.phoenix.js) before launching
::   --restart  Stop any running phoenix-win.exe before launching (alias: --kill)
::   --build    Build the selected mode first via build.cmd before launching
:: ============================================================================

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"
set "WIN_DIR=%REPO_ROOT%\win"

set "MODE=release"
set "BUILD_MODE=release"
set "DO_RESTART=0"
set "DO_BUILD=0"
set "DO_NPM=0"

:parse_args
if "%~1"=="" goto :args_done
set "ARG=%~1"
if /I "%ARG%"=="help"        goto :show_help
if /I "%ARG%"=="-h"          goto :show_help
if /I "%ARG%"=="--help"      goto :show_help
if /I "%ARG%"=="/?"          goto :show_help
if /I "%ARG%"=="release"     (set "MODE=release" & set "BUILD_MODE=release"    & shift & goto :parse_args)
if /I "%ARG%"=="debug"       (set "MODE=debug"   & set "BUILD_MODE=debug"      & shift & goto :parse_args)
if /I "%ARG%"=="publish"     (set "MODE=publish" & set "BUILD_MODE=publish"    & shift & goto :parse_args)
if /I "%ARG%"=="single"      (set "MODE=publish" & set "BUILD_MODE=single"     & shift & goto :parse_args)
if /I "%ARG%"=="singlefile"  (set "MODE=publish" & set "BUILD_MODE=single"     & shift & goto :parse_args)
if /I "%ARG%"=="standalone"  (set "MODE=publish" & set "BUILD_MODE=standalone" & shift & goto :parse_args)
if /I "%ARG%"=="--restart"   (set "DO_RESTART=1" & shift & goto :parse_args)
if /I "%ARG%"=="--kill"      (set "DO_RESTART=1" & shift & goto :parse_args)
if /I "%ARG%"=="--build"     (set "DO_BUILD=1"   & shift & goto :parse_args)
if /I "%ARG%"=="--npm"       (set "DO_NPM=1"     & shift & goto :parse_args)
if /I "%ARG%"=="-n"          (set "DO_NPM=1"     & shift & goto :parse_args)

echo [ERROR] Unknown argument: %ARG%
echo Run "%~nx0 help" for usage.
exit /b 1

:args_done

if "%DO_BUILD%"=="1" (
    set "BUILD_FLAGS=--run"
    if "%DO_RESTART%"=="1" set "BUILD_FLAGS=!BUILD_FLAGS! --kill"
    if "%DO_NPM%"=="1" set "BUILD_FLAGS=!BUILD_FLAGS! --npm"
    call "%REPO_ROOT%\build.cmd" %BUILD_MODE% !BUILD_FLAGS!
    exit /b !ERRORLEVEL!
)

if "%DO_NPM%"=="1" (
    echo [JS] Building .phoenix.js via npm run build...
    pushd "%REPO_ROOT%"
    call npm run build
    set "JS_ERR=!ERRORLEVEL!"
    popd
    if not "!JS_ERR!"=="0" (
        echo [ERROR] npm run build failed.
        exit /b !JS_ERR!
    )
)

if /I "%MODE%"=="release" (
    set "EXE=%WIN_DIR%\bin\Release\net10.0-windows\phoenix-win.exe"
) else if /I "%MODE%"=="debug" (
    set "EXE=%WIN_DIR%\bin\Debug\net10.0-windows\phoenix-win.exe"
) else if /I "%MODE%"=="publish" (
    set "EXE=%WIN_DIR%\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe"
)

if not exist "%EXE%" (
    echo [ERROR] Binary not found for mode "%MODE%":
    echo         %EXE%
    echo         Build it first:
    echo           build.cmd %BUILD_MODE%
    exit /b 1
)

tasklist /FI "IMAGENAME eq phoenix-win.exe" 2>nul | find /I "phoenix-win.exe" >nul
if not errorlevel 1 (
    if "%DO_RESTART%"=="1" (
        echo [STOP] Stopping running phoenix-win.exe...
        taskkill /F /IM phoenix-win.exe >nul 2>&1
        timeout /t 1 /nobreak >nul
    ) else (
        echo [ERROR] phoenix-win.exe is already running.
        echo         Exit it from the tray icon, or re-run with --restart:
        echo           run.cmd %MODE% --restart
        exit /b 1
    )
)

echo [RUN] Launching ^(%MODE%^):
echo       %EXE% -c "%REPO_ROOT%\.phoenix.js"
start "" "%EXE%" -c "%REPO_ROOT%\.phoenix.js"
exit /b 0

:show_help
echo Usage: run.cmd [mode] [flags]
echo.
echo Modes ^(default: release^):
echo   release      Run win\bin\Release\net10.0-windows\phoenix-win.exe
echo   debug        Run win\bin\Debug\net10.0-windows\phoenix-win.exe
echo   publish      Run win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
echo                ^(aliases: single, singlefile, standalone^)
echo   help         Show this help
echo.
echo Flags:
echo   --npm, -n    Run `npm run build` ^(.phoenix.js^) before launching
echo   --restart    Stop any running phoenix-win.exe before launching ^(alias: --kill^)
echo   --build      Build via build.cmd before launching
echo.
echo Examples:
echo   run.cmd                    Launch Release build
echo   run.cmd -n --restart       Rebuild .phoenix.js and restart Release build
echo   run.cmd debug              Launch Debug build
echo   run.cmd publish --restart  Restart Publish/Single-file build
echo   run.cmd release --build --npm --restart
exit /b 0
