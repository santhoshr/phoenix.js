@echo off
setlocal EnableExtensions EnableDelayedExpansion

:: ============================================================================
:: restore.cmd -- Restore all window sizes and positions on Windows
:: Works even when phoenix-win.exe is not running (e.g. after crash/taskkill).
:: ============================================================================

set "PHOENIX_RESTORE_SELF=%~f0"
set "PHOENIX_RESTORE_NAME=%~nx0"
set "DO_STOP=0"
set "DRY_RUN=0"
set "VERBOSE=0"
set "DATA_DIR="

:parse_args
if "%~1"=="" goto :args_done
set "ARG=%~1"
if /I "%ARG%"=="help"        goto :show_help
if /I "%ARG%"=="-h"          goto :show_help
if /I "%ARG%"=="--help"      goto :show_help
if /I "%ARG%"=="/?"          goto :show_help
if /I "%ARG%"=="--stop"      (set "DO_STOP=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="--kill"      (set "DO_STOP=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="--dry-run"   (set "DRY_RUN=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="-n"          (set "DRY_RUN=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="--verbose"   (set "VERBOSE=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="-v"          (set "VERBOSE=1" & shift /1 & goto :parse_args)
if /I "%ARG%"=="--data-dir" (
    if "%~2"=="" (
        echo [ERROR] --data-dir requires a directory path.
        exit /b 1
    )
    set "DATA_DIR=%~2"
    shift /1
    shift /1
    goto :parse_args
)

echo [ERROR] Unknown argument: %ARG%
echo Run "%PHOENIX_RESTORE_NAME% --help" for usage.
exit /b 1

:args_done
set "PHOENIX_RESTORE_STOP=%DO_STOP%"
set "PHOENIX_RESTORE_DRY=%DRY_RUN%"
set "PHOENIX_RESTORE_VERBOSE=%VERBOSE%"
set "PHOENIX_RESTORE_DATADIR=%DATA_DIR%"

powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command ^
  "$raw = [IO.File]::ReadAllText($env:PHOENIX_RESTORE_SELF); $m = ':: === ' + 'POWERSHELL_PAYLOAD ==='; $i = $raw.LastIndexOf($m); if ($i -lt 0) { exit 2 }; $code = $raw.Substring($i + $m.Length); & ([ScriptBlock]::Create($code))"
exit /b %ERRORLEVEL%

:show_help
echo Usage: restore.cmd [options]
echo.
echo Restores all windows to their pre-WM size and position using the persisted
echo phoenix-win ledgers, and rescues any off-screen parked or shaded windows
echo onto visible monitor work areas. Works even if phoenix-win is not running.
echo.
echo Options:
echo   --stop, --kill       Stop running phoenix-win.exe before restoring
echo   --dry-run, -n        Print planned window restorations without moving windows
echo   --data-dir ^<dir^>     Override %%APPDATA%%\phoenix-win directory
echo   --verbose, -v        Print per-window restore details
echo   help, -h, --help     Show this help
exit /b 0

:: === POWERSHELL_PAYLOAD ===
$ErrorActionPreference = 'Stop'

$doStop  = $env:PHOENIX_RESTORE_STOP -eq '1'
$dryRun  = $env:PHOENIX_RESTORE_DRY -eq '1'
$verbose = $env:PHOENIX_RESTORE_VERBOSE -eq '1'
$dataDir = $env:PHOENIX_RESTORE_DATADIR
if ([string]::IsNullOrWhiteSpace($dataDir)) {
    $dataDir = Join-Path $env:APPDATA 'phoenix-win'
}

$running = Get-Process -Name 'phoenix-win' -ErrorAction SilentlyContinue
if ($running) {
    if ($doStop) {
        if ($dryRun) {
            Write-Host '[DRY-RUN] Would stop running phoenix-win.exe'
        } else {
            Write-Host '[STOP] Stopping running phoenix-win.exe...'
            foreach ($p in $running) {
                try { $null = $p.CloseMainWindow() } catch {}
            }
            Start-Sleep -Milliseconds 500
            $still = Get-Process -Name 'phoenix-win' -ErrorAction SilentlyContinue
            if ($still) {
                Stop-Process -Name 'phoenix-win' -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 200
            }
        }
    } else {
        Write-Host '[WARN] phoenix-win.exe is currently running. Pass --stop to stop it first so it does not re-tile windows.'
    }
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class PhoenixWinRestoreNative
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
        public int Width { get { return Right - Left; } }
        public int Height { get { return Bottom - Top; } }
    }

    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

    public static long GetWindowLongVal(IntPtr hWnd, int nIndex)
    {
        return IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, nIndex).ToInt64() : GetWindowLong32(hWnd, nIndex);
    }

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    public static void EnablePerMonitorV2Dpi()
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    }

    public static string ReadTitle(IntPtr hWnd)
    {
        int len = GetWindowTextLength(hWnd);
        if (len <= 0) return string.Empty;
        var sb = new StringBuilder(len + 2);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static string ReadClass(IntPtr hWnd)
    {
        var sb = new StringBuilder(256);
        int n = GetClassName(hWnd, sb, sb.Capacity);
        return n > 0 ? sb.ToString() : string.Empty;
    }

    public static bool IsCloaked(IntPtr hWnd)
    {
        int cloaked = 0;
        if (DwmGetWindowAttribute(hWnd, 14, out cloaked, sizeof(int)) == 0)
        {
            return cloaked != 0;
        }
        return false;
    }

    public static RECT GetExtendedBounds(IntPtr hWnd, RECT fallback)
    {
        RECT ext;
        if (DwmGetWindowAttribute(hWnd, 9, out ext, Marshal.SizeOf(typeof(RECT))) == 0 && ext.Width > 0 && ext.Height > 0)
        {
            return ext;
        }
        return fallback;
    }

    public static List<IntPtr> EnumTopLevelWindows()
    {
        var list = new List<IntPtr>();
        EnumWindows((h, _) => { list.Add(h); return true; }, IntPtr.Zero);
        return list;
    }
}
"@

[PhoenixWinRestoreNative]::EnablePerMonitorV2Dpi()

$allScreens = [System.Windows.Forms.Screen]::AllScreens
if (-not $allScreens -or $allScreens.Count -eq 0) {
    $workAreas = @([System.Drawing.Rectangle]::new(0, 0, 1920, 1040))
    $monBounds = @([System.Drawing.Rectangle]::new(0, 0, 1920, 1080))
    $primaryWork = $workAreas[0]
} else {
    $primaryScreen = [System.Windows.Forms.Screen]::PrimaryScreen
    if (-not $primaryScreen) { $primaryScreen = $allScreens[0] }
    $primaryWork = $primaryScreen.WorkingArea
    $workAreas = @($allScreens | ForEach-Object { $_.WorkingArea })
    $monBounds = @($allScreens | ForEach-Object { $_.Bounds })
}

function Test-OutsideAllMonitors([int]$x, [int]$y, [int]$w, [int]$h) {
    if ($x -le -10000 -or $y -le -10000) { return $true }
    foreach ($b in $monBounds) {
        $ix1 = [Math]::Max($x, $b.Left)
        $iy1 = [Math]::Max($y, $b.Top)
        $ix2 = [Math]::Min($x + $w, $b.Right)
        $iy2 = [Math]::Min($y + $h, $b.Bottom)
        if (($ix2 - $ix1) -ge 24 -and ($iy2 - $iy1) -ge 24) { return $false }
    }
    return $true
}

function ConvertTo-ClampedRect([int]$x, [int]$y, [int]$w, [int]$h) {
    foreach ($wa in $workAreas) {
        $ix1 = [Math]::Max($x, $wa.Left)
        $iy1 = [Math]::Max($y, $wa.Top)
        $ix2 = [Math]::Min($x + $w, $wa.Right)
        $iy2 = [Math]::Min($y + $h, $wa.Bottom)
        $topOk = ($y -ge ($wa.Top - 16)) -and ($y -le ($wa.Bottom - 28))
        if (($ix2 - $ix1) -ge 60 -and ($iy2 - $iy1) -ge 32 -and $topOk) {
            return @{ X = $x; Y = $y; Width = $w; Height = $h }
        }
    }
    $cw = [Math]::Min([Math]::Max(200, $w), [Math]::Max(200, $primaryWork.Width))
    $ch = [Math]::Min([Math]::Max(150, $h), [Math]::Max(150, $primaryWork.Height))
    $cx = [Math]::Max($primaryWork.Left, [Math]::Min($primaryWork.Right - $cw, $x))
    $cy = [Math]::Max($primaryWork.Top, [Math]::Min($primaryWork.Bottom - $ch, $y))
    return @{ X = [int]$cx; Y = [int]$cy; Width = [int]$cw; Height = [int]$ch }
}

$winLedgerPath = Join-Path $dataDir 'window_restore_ledger.json'
$parkLedgerPath = Join-Path $dataDir 'parked_ledger.json'
$storagePath = Join-Path $dataDir 'storage.json'

$nativeEntries = @()
$winLedgerObj = $null
if (Test-Path -LiteralPath $winLedgerPath) {
    try {
        $winLedgerObj = Get-Content -LiteralPath $winLedgerPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($winLedgerObj -and $winLedgerObj.Entries) {
            $nativeEntries = @($winLedgerObj.Entries)
        }
    } catch {}
}

$jsEntries = @()
$storageObj = $null
if (Test-Path -LiteralPath $storagePath) {
    try {
        $storageObj = Get-Content -LiteralPath $storagePath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($storageObj -and $storageObj.hlwm_window_restore_ledger_v1 -and $storageObj.hlwm_window_restore_ledger_v1.entries) {
            $jsEntries = @($storageObj.hlwm_window_restore_ledger_v1.entries)
        }
    } catch {}
}

$parkedSet = [System.Collections.Generic.HashSet[long]]::new()
if (Test-Path -LiteralPath $parkLedgerPath) {
    try {
        $arr = Get-Content -LiteralPath $parkLedgerPath -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($v in $arr) {
            if ($v) { $null = $parkedSet.Add([long]$v) }
        }
    } catch {}
}

$explicitHwnds = [System.Collections.Generic.HashSet[long]]::new($parkedSet)
foreach ($ne in $nativeEntries) { if ($ne.Hwnd) { $null = $explicitHwnds.Add([long]$ne.Hwnd) } }
foreach ($je in $jsEntries) { if ($je.hash) { $null = $explicitHwnds.Add([long]$je.hash) } }

$ignoredClasses = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($cn in @('Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'MultitaskingViewFrame', 'XamlExplorerHostIslandWindow')) {
    $null = $ignoredClasses.Add($cn)
}

$GWL_STYLE = -16
$GWL_EXSTYLE = -20
$WS_CHILD = 0x40000000L
$WS_THICKFRAME = 0x00040000L
$WS_EX_TOOLWINDOW = 0x00000080L
$WS_EX_NOACTIVATE = 0x08000000L
$GW_OWNER = 4

$selfPid = [uint32]$PID
$procNameCache = @{}
function Get-ProcStem([uint32]$p) {
    if ($p -eq 0) { return '' }
    if ($procNameCache.ContainsKey($p)) { return $procNameCache[$p] }
    $n = ''
    try { $n = (Get-Process -Id ([int]$p) -ErrorAction Stop).ProcessName } catch {}
    $procNameCache[$p] = $n
    return $n
}

$candidates = New-Object System.Collections.Generic.List[object]
foreach ($hwnd in [PhoenixWinRestoreNative]::EnumTopLevelWindows()) {
    $raw = $hwnd.ToInt64()
    if (-not [PhoenixWinRestoreNative]::IsWindow($hwnd)) { continue }
    [uint32]$wpid = 0
    $null = [PhoenixWinRestoreNative]::GetWindowThreadProcessId($hwnd, [ref]$wpid)
    if ($wpid -eq $selfPid) { continue }
    $pName = Get-ProcStem $wpid
    if ($pName -ieq 'phoenix-win') { continue }

    $isExplicit = $explicitHwnds.Contains($raw)
    $cls = [PhoenixWinRestoreNative]::ReadClass($hwnd)
    if ($ignoredClasses.Contains($cls)) { continue }

    $style = [PhoenixWinRestoreNative]::GetWindowLongVal($hwnd, $GWL_STYLE)
    $exStyle = [PhoenixWinRestoreNative]::GetWindowLongVal($hwnd, $GWL_EXSTYLE)
    if (($style -band $WS_CHILD) -ne 0) { continue }

    if (-not $isExplicit) {
        if (-not [PhoenixWinRestoreNative]::IsWindowVisible($hwnd)) { continue }
        if ([PhoenixWinRestoreNative]::IsCloaked($hwnd)) { continue }
        if (($exStyle -band $WS_EX_TOOLWINDOW) -ne 0) { continue }
        if (($exStyle -band $WS_EX_NOACTIVATE) -ne 0) { continue }
        if ([PhoenixWinRestoreNative]::GetWindow($hwnd, $GW_OWNER) -ne [IntPtr]::Zero) { continue }
    }

    $rc = New-Object PhoenixWinRestoreNative+RECT
    if (-not [PhoenixWinRestoreNative]::GetWindowRect($hwnd, [ref]$rc)) { continue }
    $title = [PhoenixWinRestoreNative]::ReadTitle($hwnd)
    if (-not $isExplicit -and [string]::IsNullOrWhiteSpace($title) -and $rc.Width -lt 120) { continue }

    $candidates.Add([PSCustomObject]@{
        Hwnd = $hwnd
        Raw = $raw
        Pid = $wpid
        ProcName = $pName
        Title = $title
        Rect = $rc
        Resizable = (($style -band $WS_THICKFRAME) -ne 0)
        Explicit = $isExplicit
    })
}

$claimedNative = [System.Collections.Generic.HashSet[int]]::new()
$claimedJs = [System.Collections.Generic.HashSet[int]]::new()
$restoredCount = 0
$rescuedCount = 0
$unchangedCount = 0
$rescueIdx = 0

$SW_RESTORE = 9
$SW_MAXIMIZE = 3
$SW_SHOWNOACTIVATE = 4
$SWP_NOZORDER = 0x0004
$SWP_NOACTIVATE = 0x0010
$SWP_ASYNCWINDOWPOS = 0x4000

foreach ($c in $candidates) {
    $target = $null
    $wasZoomed = $false
    $wasMinimized = $false
    $fromLedger = $false
    $compensateDwm = $false

    # 1. Exact HWND match in native window_restore_ledger.json
    for ($i = 0; $i -lt $nativeEntries.Count; $i++) {
        if ($claimedNative.Contains($i)) { continue }
        $ne = $nativeEntries[$i]
        if ([long]$ne.Hwnd -eq $c.Raw -and (-not $ne.Pid -or [uint32]$ne.Pid -eq $c.Pid)) {
            $null = $claimedNative.Add($i)
            $wasZoomed = [bool]$ne.WasZoomed
            $wasMinimized = [bool]$ne.WasMinimized
            if ($ne.HasOriginalRect -and $ne.Width -ge 80 -and $ne.Height -gt 44) {
                $target = ConvertTo-ClampedRect ([int]$ne.Left) ([int]$ne.Top) ([int]$ne.Width) ([int]$ne.Height)
                $fromLedger = $true
            }
            break
        }
    }

    # 2. Exact HWND match in JS storage.json (hlwm_window_restore_ledger_v1)
    if (-not $target) {
        for ($j = 0; $j -lt $jsEntries.Count; $j++) {
            if ($claimedJs.Contains($j)) { continue }
            $je = $jsEntries[$j]
            if ([long]$je.hash -eq $c.Raw -and (-not $je.pid -or [uint32]$je.pid -eq $c.Pid) -and $je.rect) {
                $r = $je.rect
                if ($r.width -ge 80 -and $r.height -gt 44 -and $r.x -gt -10000 -and $r.y -gt -10000) {
                    $null = $claimedJs.Add($j)
                    $target = ConvertTo-ClampedRect ([int][Math]::Round($r.x)) ([int][Math]::Round($r.y)) ([int][Math]::Round($r.width)) ([int][Math]::Round($r.height))
                    $fromLedger = $true
                    $compensateDwm = $true
                    break
                }
            }
        }
    }

    # 3. PID/ProcessName + Title fallback in native or JS ledger
    if (-not $target -and -not [string]::IsNullOrWhiteSpace($c.Title)) {
        for ($i = 0; $i -lt $nativeEntries.Count; $i++) {
            if ($claimedNative.Contains($i)) { continue }
            $ne = $nativeEntries[$i]
            $sameApp = ($ne.Pid -and [uint32]$ne.Pid -eq $c.Pid) -or ($ne.ProcessName -and $ne.ProcessName -ieq $c.ProcName)
            if ($sameApp -and $ne.Title -eq $c.Title -and $ne.HasOriginalRect -and $ne.Width -ge 80 -and $ne.Height -gt 44) {
                $null = $claimedNative.Add($i)
                $wasZoomed = [bool]$ne.WasZoomed
                $wasMinimized = [bool]$ne.WasMinimized
                $target = ConvertTo-ClampedRect ([int]$ne.Left) ([int]$ne.Top) ([int]$ne.Width) ([int]$ne.Height)
                $fromLedger = $true
                break
            }
        }
    }
    if (-not $target -and -not [string]::IsNullOrWhiteSpace($c.Title)) {
        for ($j = 0; $j -lt $jsEntries.Count; $j++) {
            if ($claimedJs.Contains($j)) { continue }
            $je = $jsEntries[$j]
            $sameApp = ($je.pid -and [uint32]$je.pid -eq $c.Pid) -or ($je.appName -and $je.appName -ieq $c.ProcName)
            if ($sameApp -and ($je.rawTitle -eq $c.Title -or $je.title -eq $c.Title) -and $je.rect) {
                $r = $je.rect
                if ($r.width -ge 80 -and $r.height -gt 44 -and $r.x -gt -10000 -and $r.y -gt -10000) {
                    $null = $claimedJs.Add($j)
                    $target = ConvertTo-ClampedRect ([int][Math]::Round($r.x)) ([int][Math]::Round($r.y)) ([int][Math]::Round($r.width)) ([int][Math]::Round($r.height))
                    $fromLedger = $true
                    $compensateDwm = $true
                    break
                }
            }
        }
    }

    # 4. Universal rescue fallback for parked off-screen or WM-shaded windows
    $isIconicNow = [PhoenixWinRestoreNative]::IsIconic($c.Hwnd)
    $curW = $c.Rect.Width
    $curH = $c.Rect.Height
    $isOffscreen = (-not $isIconicNow) -and (Test-OutsideAllMonitors $c.Rect.Left $c.Rect.Top $curW $curH)
    $isShaded = (-not $isIconicNow) -and $c.Resizable -and ($curH -le 44) -and ($curW -ge 160)

    if (-not $target -and ($parkedSet.Contains($c.Raw) -or $isOffscreen -or $isShaded)) {
        $rw = if ($curW -ge 200) { [Math]::Min($curW, $primaryWork.Width) } else { [Math]::Max(240, [int]($primaryWork.Width * 0.7)) }
        $rh = if ($curH -gt 48) { [Math]::Min($curH, $primaryWork.Height) } else { [Math]::Max(180, [int]($primaryWork.Height * 0.72)) }
        $off = ($rescueIdx % 6) * 24
        $rescueIdx++
        $rx = [Math]::Min($primaryWork.Right - $rw, $primaryWork.Left + [Math]::Max(0, [int](($primaryWork.Width - $rw) / 2)) + $off)
        $ry = [Math]::Min($primaryWork.Bottom - $rh, $primaryWork.Top + [Math]::Max(0, [int](($primaryWork.Height - $rh) / 2)) + $off)
        $target = @{ X = [int][Math]::Max($primaryWork.Left, $rx); Y = [int][Math]::Max($primaryWork.Top, $ry); Width = [int]$rw; Height = [int]$rh }
        $fromLedger = $false
    }

    if (-not $target) { continue }

    $tx = [int]$target.X
    $ty = [int]$target.Y
    $tw = [int]$target.Width
    $th = [int]$target.Height

    if ($compensateDwm -and -not $isIconicNow -and -not $isOffscreen) {
        $ext = [PhoenixWinRestoreNative]::GetExtendedBounds($c.Hwnd, $c.Rect)
        $padL = $ext.Left - $c.Rect.Left
        $padT = $ext.Top - $c.Rect.Top
        $padR = $c.Rect.Right - $ext.Right
        $padB = $c.Rect.Bottom - $ext.Bottom
        $tx -= $padL
        $ty -= $padT
        $tw += ($padL + $padR)
        $th += ($padT + $padB)
    }

    $alreadyThere = (-not $isIconicNow) -and
        ([Math]::Abs($c.Rect.Left - $tx) -le 2) -and
        ([Math]::Abs($c.Rect.Top - $ty) -le 2) -and
        ([Math]::Abs($c.Rect.Width - $tw) -le 2) -and
        ([Math]::Abs($c.Rect.Height - $th) -le 2)

    if ($alreadyThere) {
        $unchangedCount++
        continue
    }

    if ($verbose -or $dryRun) {
        $tag = if ($dryRun) { '[DRY-RUN]' } elseif ($fromLedger) { '[LEDGER]' } else { '[RESCUE]' }
        Write-Host ("{0} {1} (hwnd=0x{2:X}, '{3}'): ({4},{5} {6}x{7}) -> ({8},{9} {10}x{11})" -f $tag, $c.ProcName, $c.Raw, $c.Title, $c.Rect.Left, $c.Rect.Top, $curW, $curH, $tx, $ty, $tw, $th)
    }

    if (-not $dryRun) {
        if ($isIconicNow -and -not $wasMinimized) {
            $null = [PhoenixWinRestoreNative]::ShowWindow($c.Hwnd, $SW_SHOWNOACTIVATE)
        }
        if ([PhoenixWinRestoreNative]::IsZoomed($c.Hwnd) -and -not $wasZoomed) {
            $null = [PhoenixWinRestoreNative]::ShowWindow($c.Hwnd, $SW_RESTORE)
        }
        $null = [PhoenixWinRestoreNative]::SetWindowPos($c.Hwnd, [IntPtr]::Zero, $tx, $ty, $tw, $th, ($SWP_NOZORDER -bor $SWP_NOACTIVATE -bor $SWP_ASYNCWINDOWPOS))
        if ($wasZoomed) {
            $null = [PhoenixWinRestoreNative]::ShowWindow($c.Hwnd, $SW_MAXIMIZE)
        }
    }

    if ($fromLedger) { $restoredCount++ } else { $rescuedCount++ }
}

function Write-FileAtomic([string]$path, [string]$content) {
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $content, [System.Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $tmp -Destination $path -Force
}

if (-not $dryRun) {
    if (Test-Path -LiteralPath $parkLedgerPath) {
        try { Write-FileAtomic $parkLedgerPath '[]' } catch {}
    }
    if ($winLedgerObj -and $winLedgerObj.Active) {
        try {
            $winLedgerObj.Active = $false
            Write-FileAtomic $winLedgerPath ($winLedgerObj | ConvertTo-Json -Depth 6)
        } catch {}
    }
    if ($storageObj -and $storageObj.hlwm_window_restore_ledger_v1 -and $storageObj.hlwm_window_restore_ledger_v1.active) {
        try {
            $storageObj.hlwm_window_restore_ledger_v1.active = $false
            Write-FileAtomic $storagePath ($storageObj | ConvertTo-Json -Depth 16)
        } catch {}
    }
}

if ($dryRun) {
    Write-Host ("[DRY-RUN] Would restore {0} window(s) from ledger and rescue {1} parked/shaded window(s) (dataDir: {2})." -f $restoredCount, $rescuedCount, $dataDir)
} else {
    Write-Host ("[RESTORE] Restored {0} window(s) from ledger, rescued {1} parked/shaded window(s), {2} already in place (dataDir: {3})." -f $restoredCount, $rescuedCount, $unchangedCount, $dataDir)
}
