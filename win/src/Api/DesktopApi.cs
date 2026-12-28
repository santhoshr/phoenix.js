using System.Diagnostics;
using PhoenixWin.Host;
using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Api;

/// <summary>
/// Backing host operations for Window, Screen, Space, and App Phoenix globals.
/// </summary>
public sealed class DesktopService
{
    private readonly Displays _displays;
    private readonly WindowOpBatcher _batcher;
    private readonly ParkedLedger _ledger;

    public DesktopService(Displays displays, WindowOpBatcher batcher, ParkedLedger ledger)
    {
        _displays = displays;
        _batcher = batcher;
        _ledger = ledger;
    }

    // --- Screens & Spaces ---

    public DisplayInfo[] AllScreens() => [.. _displays.All()];

    public DisplayInfo? MainScreen()
    {
        var fg = PInvoke.GetForegroundWindow();
        if (fg != HWND.Null)
        {
            nint fgRaw;
            unsafe { fgRaw = (nint)fg.Value; }
            var fromWin = _displays.FromWindow(fgRaw);
            if (fromWin is not null) return fromWin;
        }
        return _displays.Primary();
    }

    public int PrimaryHeight() => _displays.PrimaryHeight;

    public RectD ToCocoaRect(Rectangle r) => Coordinates.Win32ToCocoa(r, _displays.PrimaryHeight);

    public double[] ScreenWindows(string screenId, bool visibleOnly)
    {
        var list = new List<double>();
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            if (visibleOnly && _ledger.IsParked(hwnd)) continue;
            var disp = _displays.FromWindow(hwnd);
            if (disp is not null && string.Equals(disp.Id, screenId, StringComparison.Ordinal))
            {
                list.Add((double)hwnd);
            }
        }
        return [.. list];
    }

    // --- Windows ---

    public double FocusedWindow()
    {
        var fg = PInvoke.GetForegroundWindow();
        if (fg == HWND.Null) return 0;
        nint fgRaw;
        unsafe { fgRaw = (nint)fg.Value; }
        return WindowInfo.IsNormalManageableWindow(fgRaw, allowParked: true) ? (double)fgRaw : 0;
    }

    public double[] AllWindows(bool visibleOnly)
    {
        var list = new List<double>();
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            if (visibleOnly && (_ledger.IsParked(hwnd) || WindowInfo.IsIconic(hwnd))) continue;
            list.Add((double)hwnd);
        }
        return [.. list];
    }

    public string WindowTitle(double hwndD) => WindowInfo.GetTitle((nint)(long)hwndD);

    public string WindowClassName(double hwndD) => WindowInfo.GetClassName((nint)(long)hwndD);

    public double WindowPid(double hwndD) => WindowInfo.GetEffectiveProcessId((nint)(long)hwndD);

    public DisplayInfo? WindowScreen(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (_batcher.HasPending(hwnd)) _batcher.Flush();
        if (_ledger.IsParked(hwnd)) return null;
        return _displays.FromWindow(hwnd);
    }

    public RectD WindowFrame(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (_batcher.HasPending(hwnd)) _batcher.Flush();
        var r = WindowInfo.GetExtendedFrameBounds(hwnd);
        return new RectD(r.Left, r.Top, r.Width, r.Height);
    }

    public bool SetWindowFrame(double hwndD, double x, double y, double w, double h)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _batcher.EnqueueFrame(hwnd, (int)Math.Round(x), (int)Math.Round(y), (int)Math.Round(w), (int)Math.Round(h));
        return true;
    }

    public bool SetWindowTopLeft(double hwndD, double x, double y)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _batcher.EnqueueTopLeft(hwnd, (int)Math.Round(x), (int)Math.Round(y));
        return true;
    }

    public bool SetWindowSize(double hwndD, double w, double h)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _batcher.EnqueueSize(hwnd, (int)Math.Round(w), (int)Math.Round(h));
        return true;
    }

    public bool WindowIsNormal(double hwndD) =>
        WindowInfo.IsNormalManageableWindow((nint)(long)hwndD, allowParked: true);

    public bool WindowIsVisible(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        return WindowInfo.IsValid(hwnd)
               && WindowInfo.IsVisibleRaw(hwnd)
               && !WindowInfo.IsCloaked(hwnd)
               && !_ledger.IsParked(hwnd);
    }

    public bool WindowIsMinimized(double hwndD) => WindowInfo.IsIconic((nint)(long)hwndD);

    public bool WindowIsFullScreen(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd) || _ledger.IsParked(hwnd)) return false;
        if (WindowInfo.IsZoomed(hwnd)) return true;
        var disp = _displays.FromWindow(hwnd);
        if (disp is null) return false;
        var r = WindowInfo.GetWindowRect(hwnd);
        return r.Left <= disp.Bounds.Left && r.Top <= disp.Bounds.Top
               && r.Right >= disp.Bounds.Right && r.Bottom >= disp.Bounds.Bottom;
    }

    public bool SetWindowFullScreen(double hwndD, bool value)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _ledger.RecordOriginalIfUntracked(hwnd, _displays.AllMonitorBounds());
        _batcher.Flush();
        return PInvoke.ShowWindow(
            new HWND(hwnd),
            value ? SHOW_WINDOW_CMD.SW_MAXIMIZE : SHOW_WINDOW_CMD.SW_RESTORE);
    }

    public bool MinimizeWindow(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _ledger.RecordOriginalIfUntracked(hwnd, _displays.AllMonitorBounds());
        return PInvoke.ShowWindow(new HWND(hwnd), SHOW_WINDOW_CMD.SW_MINIMIZE);
    }

    public bool UnminimizeWindow(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        return PInvoke.ShowWindow(new HWND(hwnd), SHOW_WINDOW_CMD.SW_SHOWNOACTIVATE);
    }

    public bool FocusWindow(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (_batcher.HasPending(hwnd)) _batcher.Flush();
        return Focus.FocusWindow(hwnd);
    }

    public bool RaiseWindow(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        _batcher.EnqueueRaise(hwnd);
        return true;
    }

    public bool CloseWindow(double hwndD)
    {
        nint hwnd = (nint)(long)hwndD;
        if (!WindowInfo.IsValid(hwnd)) return false;
        return PInvoke.PostMessage(new HWND(hwnd), PInvoke.WM_CLOSE, 0, 0);
    }

    // --- Apps ---

    public double[] AllAppPids()
    {
        var pids = new HashSet<uint>();
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            uint pid = WindowInfo.GetEffectiveProcessId(hwnd);
            if (pid != 0) pids.Add(pid);
        }
        return pids.Select(static p => (double)p).ToArray();
    }

    public double FocusedAppPid()
    {
        var fg = PInvoke.GetForegroundWindow();
        if (fg == HWND.Null) return 0;
        nint fgRaw;
        unsafe { fgRaw = (nint)fg.Value; }
        return WindowInfo.GetEffectiveProcessId(fgRaw);
    }

    public double FindAppPid(string name) => Processes.FindPidByName(name) ?? 0;

    public double LaunchApp(string name, bool focus)
    {
        uint? pid = Processes.LaunchApp(name);
        if (pid is null) return 0;
        if (focus)
        {
            var wins = AppWindows(pid.Value, false);
            if (wins.Length > 0) FocusWindow(wins[0]);
        }
        return pid.Value;
    }

    public string AppName(double pidD) => Processes.GetIdentity((uint)pidD)?.Name ?? string.Empty;

    public string AppBundleId(double pidD) => Processes.GetIdentity((uint)pidD)?.ExeFileName ?? string.Empty;

    public bool AppIsTerminated(double pidD) => !Processes.IsProcessAlive((uint)pidD);

    public bool AppIsActive(double pidD) => (uint)pidD != 0 && (uint)pidD == (uint)FocusedAppPid();

    public double[] AppWindows(double pidD, bool visibleOnly)
    {
        uint targetPid = (uint)pidD;
        if (targetPid == 0) return [];
        var list = new List<double>();
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            if (WindowInfo.GetEffectiveProcessId(hwnd) != targetPid) continue;
            if (visibleOnly && (_ledger.IsParked(hwnd) || WindowInfo.IsIconic(hwnd))) continue;
            list.Add((double)hwnd);
        }
        return [.. list];
    }

    public bool AppActivate(double pidD)
    {
        var wins = AppWindows(pidD, false);
        return wins.Length > 0 && FocusWindow(wins[0]);
    }

    public bool AppHide(double pidD)
    {
        var wins = AppWindows(pidD, false);
        foreach (var w in wins) MinimizeWindow(w);
        return wins.Length > 0;
    }

    public bool AppShow(double pidD)
    {
        var wins = AppWindows(pidD, false);
        foreach (var w in wins) UnminimizeWindow(w);
        return wins.Length > 0;
    }

    public bool AppTerminate(double pidD, bool force, Action? onQuitSelf = null)
    {
        uint pid = (uint)pidD;
        if (pid == 0) return false;
        if (pid == (uint)Environment.ProcessId)
        {
            onQuitSelf?.Invoke();
            return true;
        }
        if (force)
        {
            try
            {
                using var p = Process.GetProcessById((int)pid);
                p.Kill(entireProcessTree: true);
                return true;
            }
            catch { return false; }
        }
        var wins = AppWindows(pidD, false);
        foreach (var w in wins) CloseWindow(w);
        return wins.Length > 0;
    }
}
