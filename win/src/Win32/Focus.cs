using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Win32;

/// <summary>
/// Reliable Win32 foreground activation that works around Windows' foreground-lock
/// rules using a dummy mask-key tap and AttachThreadInput fallback.
/// </summary>
public static class Focus
{
    public static bool FocusWindow(nint hwndRaw)
    {
        var hwnd = new HWND(hwndRaw);
        if (hwndRaw == 0 || !PInvoke.IsWindow(hwnd)) return false;

        if (PInvoke.IsIconic(hwnd))
        {
            PInvoke.ShowWindow(hwnd, SHOW_WINDOW_CMD.SW_RESTORE);
        }

        if (PInvoke.GetForegroundWindow() == hwnd) return true;

        // 1. Direct attempt
        if (PInvoke.SetForegroundWindow(hwnd)) return true;

        // 2. Inject dummy mask key to satisfy Windows foreground lock, then retry
        KeyboardHook.InjectMaskKey();
        if (PInvoke.SetForegroundWindow(hwnd)) return true;

        // 3. AttachThreadInput fallback between current foreground thread and target thread
        var fg = PInvoke.GetForegroundWindow();
        uint curTid = PInvoke.GetCurrentThreadId();
        uint fgTid;
        uint targetTid;
        unsafe
        {
            fgTid = fg != HWND.Null ? PInvoke.GetWindowThreadProcessId(fg, null) : 0;
            targetTid = PInvoke.GetWindowThreadProcessId(hwnd, null);
        }

        bool attachedFg = false;
        bool attachedTarget = false;
        try
        {
            if (fgTid != 0 && fgTid != curTid)
                attachedFg = PInvoke.AttachThreadInput(curTid, fgTid, true);
            if (targetTid != 0 && targetTid != curTid)
                attachedTarget = PInvoke.AttachThreadInput(curTid, targetTid, true);

            PInvoke.BringWindowToTop(hwnd);
            return PInvoke.SetForegroundWindow(hwnd);
        }
        finally
        {
            if (attachedTarget) PInvoke.AttachThreadInput(curTid, targetTid, false);
            if (attachedFg) PInvoke.AttachThreadInput(curTid, fgTid, false);
        }
    }
}
