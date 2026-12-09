using PhoenixWin.Host;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.Accessibility;

namespace PhoenixWin.Win32;

/// <summary>
/// Filtered SetWinEventHook bridge translating Win32 window & foreground events
/// into Phoenix event names (windowDidOpen/Close/Focus, appDidActivate/Launch).
/// </summary>
public sealed class WinEvents : IDisposable
{
    private const int ObjIdWindow = 0;
    private const int ChildIdSelf = 0;
    private static readonly uint SelfPid = (uint)Environment.ProcessId;

    private readonly UiDispatcher _dispatcher;
    private readonly ParkedLedger _ledger;
    private readonly WINEVENTPROC _proc;
    private readonly List<HWINEVENTHOOK> _hooks = [];
    private readonly HashSet<nint> _knownWindows = [];
    private readonly HashSet<uint> _knownPids = [];
    private uint _lastForegroundPid;
    private bool _disposed;

    public event Action<nint>? WindowOpened;
    public event Action<nint>? WindowClosed;
    public event Action<nint>? WindowFocused;
    public event Action<uint>? AppActivated;
    public event Action<uint>? AppLaunched;
    public event Action<nint>? ShellForeground;

    public WinEvents(UiDispatcher dispatcher, ParkedLedger ledger)
    {
        _dispatcher = dispatcher;
        _ledger = ledger;
        _proc = OnWinEvent;
    }

    public void Start()
    {
        // Seed initial known windows/PIDs so we only fire Open/Launch for newly appearing ones.
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            _knownWindows.Add(hwnd);
            _knownPids.Add(WindowInfo.GetEffectiveProcessId(hwnd));
        }

        uint flags = PInvoke.WINEVENT_OUTOFCONTEXT | PInvoke.WINEVENT_SKIPOWNPROCESS;
        AddHook(PInvoke.EVENT_SYSTEM_FOREGROUND, PInvoke.EVENT_SYSTEM_FOREGROUND, flags);
        AddHook(PInvoke.EVENT_OBJECT_SHOW, PInvoke.EVENT_OBJECT_HIDE, flags);
        AddHook(PInvoke.EVENT_OBJECT_DESTROY, PInvoke.EVENT_OBJECT_DESTROY, flags);
        AddHook(PInvoke.EVENT_OBJECT_CLOAKED, PInvoke.EVENT_OBJECT_UNCLOAKED, flags);
    }

    private void AddHook(uint evMin, uint evMax, uint flags)
    {
        var hook = PInvoke.SetWinEventHook(evMin, evMax, HMODULE.Null, _proc, 0, 0, flags);
        if (hook != HWINEVENTHOOK.Null) _hooks.Add(hook);
    }

    private void OnWinEvent(
        HWINEVENTHOOK hWinEventHook,
        uint eventType,
        HWND hwnd,
        int idObject,
        int idChild,
        uint idEventThread,
        uint dwmsEventTime)
    {
        if (_disposed || hwnd == HWND.Null) return;
        if (idObject != ObjIdWindow || idChild != ChildIdSelf) return;

        nint raw;
        unsafe { raw = (nint)hwnd.Value; }
        uint pid = WindowInfo.GetProcessId(raw);
        if (pid == SelfPid) return;

        _dispatcher.Post(() => HandleEventOnUiThread(eventType, raw));
    }

    private void HandleEventOnUiThread(uint eventType, nint hwnd)
    {
        switch (eventType)
        {
            case PInvoke.EVENT_SYSTEM_FOREGROUND:
                var fgClass = WindowInfo.GetClassName(hwnd);
                if (string.Equals(fgClass, "Progman", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fgClass, "WorkerW", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fgClass, "Shell_TrayWnd", StringComparison.OrdinalIgnoreCase))
                {
                    ShellForeground?.Invoke(hwnd);
                    return;
                }
                if (!WindowInfo.IsNormalManageableWindow(hwnd, allowParked: true)) return;
                uint effPid = WindowInfo.GetEffectiveProcessId(hwnd);
                if (effPid != 0 && effPid != _lastForegroundPid)
                {
                    _lastForegroundPid = effPid;
                    AppActivated?.Invoke(effPid);
                }
                WindowFocused?.Invoke(hwnd);
                break;

            case PInvoke.EVENT_OBJECT_SHOW:
            case PInvoke.EVENT_OBJECT_UNCLOAKED:
                if (!WindowInfo.IsNormalManageableWindow(hwnd, allowParked: false)) return;
                if (_knownWindows.Add(hwnd))
                {
                    uint p = WindowInfo.GetEffectiveProcessId(hwnd);
                    if (p != 0 && _knownPids.Add(p))
                    {
                        AppLaunched?.Invoke(p);
                    }
                    WindowOpened?.Invoke(hwnd);
                }
                break;

            case PInvoke.EVENT_OBJECT_DESTROY:
                _ledger.UnmarkParked(hwnd);
                if (_knownWindows.Remove(hwnd))
                {
                    WindowClosed?.Invoke(hwnd);
                }
                break;

            case PInvoke.EVENT_OBJECT_HIDE:
            case PInvoke.EVENT_OBJECT_CLOAKED:
                // Close-to-tray apps (Discord, Slack, Teams, Steam) hide/cloak instead of destroying.
                // Only fire windowDidClose if the host did not park this window itself.
                if (_ledger.IsParked(hwnd)) return;
                if (_knownWindows.Remove(hwnd))
                {
                    WindowClosed?.Invoke(hwnd);
                }
                break;
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        foreach (var h in _hooks)
        {
            PInvoke.UnhookWinEvent(h);
        }
        _hooks.Clear();
    }
}
