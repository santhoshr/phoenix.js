using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Dwm;
using Windows.Win32.Security;
using Windows.Win32.System.Threading;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Win32;

/// <summary>
/// Win32 window inspection: manageability filtering, DWM cloaking, DWM extended
/// frame bounds, UWP ApplicationFrameHost child CoreWindow PID resolution, and
/// UIPI elevation detection.
/// </summary>
public static class WindowInfo
{
    private static readonly uint SelfPid = (uint)Environment.ProcessId;
    private static readonly bool HostIsElevated = CheckProcessElevated(SelfPid);

    private static readonly HashSet<string> IgnoredClasses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "NotifyIconOverflowWindow",
        "Windows.UI.Core.CoreWindow",
        "XamlExplorerHostIslandWindow",
        "MultitaskingViewFrame",
        "ForegroundStaging",
        "ApplicationManager_DesktopShellWindow",
        "EdgeUiInputTopWndClass",
        "DV2ControlHost",
        "MsgrIMEWindowClass",
        "SysShadow",
        "tooltips_class32",
    };

    public static uint GetProcessId(nint hwnd)
    {
        uint pid = 0;
        unsafe
        {
            PInvoke.GetWindowThreadProcessId(new HWND(hwnd), &pid);
        }
        return pid;
    }

    /// <summary>
    /// Resolves the effective application PID. For UWP apps hosted inside
    /// ApplicationFrameWindow (ApplicationFrameHost.exe), returns the child CoreWindow PID.
    /// </summary>
    public static uint GetEffectiveProcessId(nint hwnd)
    {
        uint rootPid = GetProcessId(hwnd);
        if (rootPid == 0) return 0;

        if (!string.Equals(GetClassName(hwnd), "ApplicationFrameWindow", StringComparison.OrdinalIgnoreCase))
        {
            return rootPid;
        }

        uint childPid = 0;
        PInvoke.EnumChildWindows(new HWND(hwnd), (child, _) =>
        {
            nint childRaw;
            unsafe { childRaw = (nint)child.Value; }
            uint pid = GetProcessId(childRaw);
            if (pid != 0 && pid != rootPid)
            {
                var cls = GetClassName(childRaw);
                if (string.Equals(cls, "Windows.UI.Core.CoreWindow", StringComparison.OrdinalIgnoreCase))
                {
                    childPid = pid;
                    return false;
                }
                if (childPid == 0) childPid = pid;
            }
            return true;
        }, 0);

        return childPid != 0 ? childPid : rootPid;
    }

    public static string GetTitle(nint hwnd)
    {
        var h = new HWND(hwnd);
        int len = PInvoke.GetWindowTextLength(h);
        if (len <= 0) return string.Empty;
        unsafe
        {
            var buf = new char[len + 1];
            fixed (char* p = buf)
            {
                int copied = PInvoke.GetWindowText(h, p, buf.Length);
                return copied > 0 ? new string(buf, 0, copied) : string.Empty;
            }
        }
    }

    public static string GetClassName(nint hwnd)
    {
        var h = new HWND(hwnd);
        unsafe
        {
            var buf = stackalloc char[256];
            int len = PInvoke.GetClassName(h, buf, 256);
            return len > 0 ? new string(buf, 0, len) : string.Empty;
        }
    }

    public static bool IsCloaked(nint hwnd)
    {
        unsafe
        {
            uint cloaked = 0;
            var hr = PInvoke.DwmGetWindowAttribute(
                new HWND(hwnd),
                DWMWINDOWATTRIBUTE.DWMWA_CLOAKED,
                &cloaked,
                (uint)sizeof(uint));
            return hr.Succeeded && cloaked != 0;
        }
    }

    public static Rectangle GetWindowRect(nint hwnd)
    {
        if (!PInvoke.GetWindowRect(new HWND(hwnd), out var r)) return Rectangle.Empty;
        return Rectangle.FromLTRB(r.left, r.top, r.right, r.bottom);
    }

    public static Rectangle GetExtendedFrameBounds(nint hwnd)
    {
        unsafe
        {
            RECT r = default;
            var hr = PInvoke.DwmGetWindowAttribute(
                new HWND(hwnd),
                DWMWINDOWATTRIBUTE.DWMWA_EXTENDED_FRAME_BOUNDS,
                &r,
                (uint)sizeof(RECT));
            if (hr.Succeeded)
            {
                return Rectangle.FromLTRB(r.left, r.top, r.right, r.bottom);
            }
        }
        return GetWindowRect(hwnd);
    }

    public static bool IsHung(nint hwnd) => PInvoke.IsHungAppWindow(new HWND(hwnd));
    public static bool IsZoomed(nint hwnd) => PInvoke.IsZoomed(new HWND(hwnd));
    public static bool IsIconic(nint hwnd) => PInvoke.IsIconic(new HWND(hwnd));
    public static bool IsValid(nint hwnd) => hwnd != 0 && PInvoke.IsWindow(new HWND(hwnd));
    public static bool IsVisibleRaw(nint hwnd) => PInvoke.IsWindowVisible(new HWND(hwnd));

    public static bool IsNormalManageableWindow(nint hwnd, bool allowParked = false)
    {
        var h = new HWND(hwnd);
        if (hwnd == 0 || !PInvoke.IsWindow(h)) return false;

        uint pid = GetProcessId(hwnd);
        if (pid == 0 || pid == SelfPid) return false;

        if (!PInvoke.IsWindowVisible(h)) return false;
        if (IsCloaked(hwnd)) return false;

        // Must be a top-level root window.
        if (PInvoke.GetAncestor(h, GET_ANCESTOR_FLAGS.GA_ROOT) != h) return false;

        int style = PInvoke.GetWindowLong(h, WINDOW_LONG_PTR_INDEX.GWL_STYLE);
        int exStyle = PInvoke.GetWindowLong(h, WINDOW_LONG_PTR_INDEX.GWL_EXSTYLE);

        if ((style & (int)WINDOW_STYLE.WS_CHILD) != 0) return false;
        if ((exStyle & (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW) != 0) return false;
        if ((exStyle & (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE) != 0) return false;

        // Skip owned popups/dialogs unless they explicitly ask for a taskbar button (WS_EX_APPWINDOW).
        var owner = PInvoke.GetWindow(h, GET_WINDOW_CMD.GW_OWNER);
        if (owner != HWND.Null && (exStyle & (int)WINDOW_EX_STYLE.WS_EX_APPWINDOW) == 0)
        {
            return false;
        }

        var cls = GetClassName(hwnd);
        if (string.IsNullOrEmpty(cls) || IgnoredClasses.Contains(cls)) return false;

        // Skip zero-area invisible helper windows (unless minimized, which has iconic rect).
        if (!PInvoke.IsIconic(h))
        {
            var rect = GetWindowRect(hwnd);
            if (rect.Width <= 1 || rect.Height <= 1) return false;
            if (!allowParked && rect.Left <= -20000 && rect.Top <= -20000)
            {
                // Still manageable if tracked as parked; allowParked controls caller intent.
                return true;
            }
        }

        // If host is not elevated, skip elevated (Admin) windows so they don't become dead tiles.
        if (!HostIsElevated && IsProcessElevated(pid))
        {
            return false;
        }

        return true;
    }

    public static List<nint> EnumerateManageableWindows()
    {
        var result = new List<nint>();
        PInvoke.EnumWindows((h, _) =>
        {
            nint raw;
            unsafe { raw = (nint)h.Value; }
            if (IsNormalManageableWindow(raw, allowParked: true))
            {
                result.Add(raw);
            }
            return true;
        }, 0);
        return result;
    }

    public static bool IsProcessElevated(uint pid)
    {
        if (pid == SelfPid) return HostIsElevated;
        return CheckProcessElevated(pid);
    }

    private static unsafe bool CheckProcessElevated(uint pid)
    {
        var hProc = PInvoke.OpenProcess(PROCESS_ACCESS_RIGHTS.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (hProc == HANDLE.Null)
        {
            // Access denied on OpenProcess(QUERY_LIMITED_INFORMATION) typically means protected/elevated process.
            return Marshal.GetLastWin32Error() == 5; // ERROR_ACCESS_DENIED
        }

        try
        {
            HANDLE hToken = HANDLE.Null;
            if (!PInvoke.OpenProcessToken(hProc, TOKEN_ACCESS_MASK.TOKEN_QUERY, &hToken))
            {
                return false;
            }
            try
            {
                TOKEN_ELEVATION elevation = default;
                uint retLen = 0;
                if (PInvoke.GetTokenInformation(
                    hToken,
                    TOKEN_INFORMATION_CLASS.TokenElevation,
                    &elevation,
                    (uint)sizeof(TOKEN_ELEVATION),
                    &retLen))
                {
                    return elevation.TokenIsElevated != 0;
                }
                return false;
            }
            finally
            {
                PInvoke.CloseHandle(hToken);
            }
        }
        finally
        {
            PInvoke.CloseHandle(hProc);
        }
    }
}
