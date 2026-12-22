@echo off
setlocal EnableExtensions EnableDelayedExpansion

:: ============================================================================
:: build.cmd -- Build, clean, test, and publish PhoenixWin (phoenix-win.exe)
:: ============================================================================
::
:: WHY CLEAN FIRST:
::   `dotnet build -c Release` and `dotnet publish -c Release -r win-x64` write
::   to DIFFERENT folders under win\bin\Release\. Cleaning win\bin first removes
::   stale binaries so you can never accidentally launch an older phoenix-win.exe.
::
:: BUILD MODES:
::   release    (DEFAULT) Fast Release build, framework-dependent (~162 KB exe +
::              DLLs). Best for daily local dev on a PC with .NET 10 installed.
::              Output: win\bin\Release\net10.0-windows\phoenix-win.exe
::
::   debug      Debug build with full symbols, unoptimized.
::              Output: win\bin\Debug\net10.0-windows\phoenix-win.exe
::
::   publish    Release publish for win-x64, framework-dependent, DLLs beside exe.
::              Output: win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
::
::   single     Release single-file publish (~12.6 MB exe, framework-dependent:
::              bundles managed + native DLLs, still uses installed .NET 10).
::              Output: win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
::
::   standalone Release single-file self-contained publish (~150+ MB exe:
::              includes the .NET 10 runtime; runs on PCs without .NET installed).
::              Output: win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
::
::   test       Run PhoenixWin.Tests unit tests.
::   clean      Remove win\bin, win\obj, and test bin\obj (no build).
::   all        Build .phoenix.js (npm run build) + run tests + Release build.
::   help       Show this usage summary.
::
:: FLAGS (may be placed in any order):
::   --npm, -n  Run `npm run build` (.phoenix.js) before building C# host.
::   --no-clean Skip deleting win\bin and win\obj before building (incremental).
::   --kill     Stop any running phoenix-win.exe before cleaning/building.
::   --run      Launch the newly built phoenix-win.exe after build succeeds.
:: ============================================================================

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"
set "WIN_DIR=%REPO_ROOT%\win"

set "CSPROJ=%WIN_DIR%\PhoenixWin.csproj"
set "TEST_CSPROJ=%WIN_DIR%\tests\PhoenixWin.Tests\PhoenixWin.Tests.csproj"

set "MODE=release"
set "DO_CLEAN=1"
set "DO_KILL=0"
set "DO_RUN=0"
set "DO_NPM=0"

:parse_args
if "%~1"=="" goto :args_done
set "ARG=%~1"
if /I "%ARG%"=="help"        goto :show_help
if /I "%ARG%"=="-h"          goto :show_help
if /I "%ARG%"=="--help"      goto :show_help
if /I "%ARG%"=="/?"          goto :show_help
if /I "%ARG%"=="release"     (set "MODE=release"    & shift & goto :parse_args)
if /I "%ARG%"=="debug"       (set "MODE=debug"      & shift & goto :parse_args)
if /I "%ARG%"=="publish"     (set "MODE=publish"    & shift & goto :parse_args)
if /I "%ARG%"=="single"      (set "MODE=single"     & shift & goto :parse_args)
if /I "%ARG%"=="singlefile"  (set "MODE=single"     & shift & goto :parse_args)
if /I "%ARG%"=="standalone"  (set "MODE=standalone" & shift & goto :parse_args)
if /I "%ARG%"=="test"        (set "MODE=test"       & shift & goto :parse_args)
if /I "%ARG%"=="clean"       (set "MODE=clean"      & shift & goto :parse_args)
if /I "%ARG%"=="all"         (set "MODE=all"        & shift & goto :parse_args)
if /I "%ARG%"=="--no-clean"  (set "DO_CLEAN=0"      & shift & goto :parse_args)
if /I "%ARG%"=="--kill"      (set "DO_KILL=1"       & shift & goto :parse_args)
if /I "%ARG%"=="--run"       (set "DO_RUN=1"        & shift & goto :parse_args)
if /I "%ARG%"=="--npm"       (set "DO_NPM=1"        & shift & goto :parse_args)
if /I "%ARG%"=="-n"          (set "DO_NPM=1"        & shift & goto :parse_args)

echo [ERROR] Unknown argument: %ARG%
echo Run "%~nx0 help" for usage.
exit /b 1

:args_done

if /I "%MODE%"=="clean" (
    call :check_or_kill_running || exit /b 1
    call :clean_outputs || exit /b 1
    echo [OK] Clean complete.
    exit /b 0
)

if /I "%MODE%"=="test" (
    if "%DO_NPM%"=="1" (
        call :run_npm_build || exit /b !ERRORLEVEL!
    )
    echo [TEST] Running PhoenixWin unit tests...
    dotnet test "%TEST_CSPROJ%"
    exit /b !ERRORLEVEL!
)

if /I "%MODE%"=="all" (
    call :check_or_kill_running || exit /b 1
    call :run_npm_build || exit /b !ERRORLEVEL!
    if "%DO_CLEAN%"=="1" (
        call :clean_outputs || exit /b 1
    )
    echo [TEST] Running PhoenixWin unit tests...
    dotnet test "%TEST_CSPROJ%"
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "MODE=release"
    set "DO_CLEAN=0"
    set "DO_NPM=0"
)

if "%DO_NPM%"=="1" (
    call :run_npm_build || exit /b !ERRORLEVEL!
)

call :check_or_kill_running || exit /b 1

if "%DO_CLEAN%"=="1" (
    call :clean_outputs || exit /b 1
)

set "OUT_EXE="

if /I "%MODE%"=="release" (
    echo [BUILD] Release ^(framework-dependent, fast local dev^)...
    dotnet build "%CSPROJ%" -c Release
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "OUT_EXE=%WIN_DIR%\bin\Release\net10.0-windows\phoenix-win.exe"
) else if /I "%MODE%"=="debug" (
    echo [BUILD] Debug ^(with symbols^)...
    dotnet build "%CSPROJ%" -c Debug
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "OUT_EXE=%WIN_DIR%\bin\Debug\net10.0-windows\phoenix-win.exe"
) else if /I "%MODE%"=="publish" (
    echo [PUBLISH] Release win-x64 ^(framework-dependent, side-by-side DLLs^)...
    dotnet publish "%CSPROJ%" -c Release -r win-x64 --self-contained false
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "OUT_EXE=%WIN_DIR%\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe"
) else if /I "%MODE%"=="single" (
    echo [PUBLISH] Release win-x64 single-file ^(framework-dependent, ~12.6 MB^)...
    dotnet publish "%CSPROJ%" -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "OUT_EXE=%WIN_DIR%\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe"
) else if /I "%MODE%"=="standalone" (
    echo [PUBLISH] Release win-x64 single-file self-contained ^(bundles .NET runtime, ~150+ MB^)...
    dotnet publish "%CSPROJ%" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true
    if errorlevel 1 exit /b !ERRORLEVEL!
    set "OUT_EXE=%WIN_DIR%\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe"
)

echo.
echo [OK] Build succeeded ^(%MODE%^):
echo      !OUT_EXE!

if "%DO_RUN%"=="1" (
    if exist "!OUT_EXE!" (
        echo [RUN] Launching !OUT_EXE! -c "%REPO_ROOT%\.phoenix.js" ...
        start "" "!OUT_EXE!" -c "%REPO_ROOT%\.phoenix.js"
    ) else (
        echo [WARN] Expected binary not found: !OUT_EXE!
        exit /b 1
    )
)

exit /b 0

:: ----------------------------------------------------------------------------
:: Subroutines
:: ----------------------------------------------------------------------------

:run_npm_build
echo [JS] Building .phoenix.js via npm run build...
pushd "%REPO_ROOT%"
call npm run build
set "JS_ERR=!ERRORLEVEL!"
popd
if not "!JS_ERR!"=="0" (
    echo [ERROR] npm run build failed.
    exit /b !JS_ERR!
)
exit /b 0

:check_or_kill_running
tasklist /FI "IMAGENAME eq phoenix-win.exe" 2>nul | find /I "phoenix-win.exe" >nul
if errorlevel 1 exit /b 0

if "%DO_KILL%"=="1" (
    echo [STOP] Stopping running phoenix-win.exe...
    taskkill /F /IM phoenix-win.exe >nul 2>&1
    timeout /t 1 /nobreak >nul
    exit /b 0
)

echo [ERROR] phoenix-win.exe is currently running and locks win\bin\.
echo         Exit it from the tray icon, or re-run with --kill:
echo           build.cmd %MODE% --kill
exit /b 1

:clean_outputs
echo [CLEAN] Removing stale win\bin and win\obj...
if exist "%WIN_DIR%\bin" rd /s /q "%WIN_DIR%\bin"
if exist "%WIN_DIR%\obj" rd /s /q "%WIN_DIR%\obj"
if exist "%WIN_DIR%\tests\PhoenixWin.Tests\bin" rd /s /q "%WIN_DIR%\tests\PhoenixWin.Tests\bin"
if exist "%WIN_DIR%\tests\PhoenixWin.Tests\obj" rd /s /q "%WIN_DIR%\tests\PhoenixWin.Tests\obj"
if exist "%WIN_DIR%\bin" (
    echo [ERROR] Failed to remove win\bin ^(files may still be locked^).
    exit /b 1
)
exit /b 0

:show_help
echo Usage: build.cmd [mode] [flags]
echo.
echo Modes ^(default: release^):
echo   release      Clean + Release build ^(~162 KB exe + DLLs, fast local dev^)
echo                -^> win\bin\Release\net10.0-windows\phoenix-win.exe
echo   debug        Clean + Debug build ^(full symbols^)
echo                -^> win\bin\Debug\net10.0-windows\phoenix-win.exe
echo   publish      Clean + Release win-x64 publish ^(DLLs side-by-side^)
echo                -^> win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
echo   single       Clean + Release win-x64 single-file ^(~12.6 MB, needs .NET 10^)
echo                -^> win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
echo   standalone   Clean + Release win-x64 self-contained single-file ^(~150+ MB^)
echo                -^> win\bin\Release\net10.0-windows\win-x64\publish\phoenix-win.exe
echo   test         Run PhoenixWin.Tests unit tests
echo   clean        Delete win\bin, win\obj, and test bin\obj
echo   all          npm run build ^(.phoenix.js^) + test + Release build
echo   help         Show this help
echo.
echo Flags:
echo   --npm, -n    Run `npm run build` ^(.phoenix.js^) before building C# host
echo   --no-clean   Keep existing win\bin and win\obj ^(faster incremental build^)
echo   --kill       Stop running phoenix-win.exe before cleaning/building
echo   --run        Launch the built phoenix-win.exe after build succeeds
echo.
echo Examples:
echo   build.cmd                       Clean + Release build
echo   build.cmd -n --kill --run       Rebuild .phoenix.js, stop old exe, clean, Release, launch
echo   build.cmd single --kill --run   Stop old exe, clean, build single-file, launch
echo   build.cmd all --kill --run      Rebuild .phoenix.js + tests + Release + launch
exit /b 0
