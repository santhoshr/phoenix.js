using PhoenixWin.Win32;

namespace PhoenixWin.Api;

/// <summary>
/// Bridges Phoenix Event.on / Event.off to WinEvents and display-change notifications.
/// </summary>
public sealed class EventService
{
    private readonly Dictionary<int, (string Name, dynamic Callback)> _handlers = [];
    private int _nextId = 1;

    public EventService(WinEvents winEvents)
    {
        winEvents.WindowOpened += hwnd => Emit("windowDidOpen", (double)hwnd);
        winEvents.WindowClosed += hwnd => Emit("windowDidClose", (double)hwnd);
        winEvents.WindowFocused += hwnd => Emit("windowDidFocus", (double)hwnd);
        winEvents.AppActivated += pid => Emit("appDidActivate", (double)pid);
        winEvents.AppLaunched += pid => Emit("appDidLaunch", (double)pid);
    }

    public int On(string eventName, dynamic callback)
    {
        int id = _nextId++;
        _handlers[id] = (eventName, callback);
        return id;
    }

    public void Off(int id) => _handlers.Remove(id);

    public void ClearAll() => _handlers.Clear();

    public void EmitScreensChanged() => Emit("screensDidChange", null);

    public void EmitAppTerminated(uint pid) => Emit("appDidTerminate", (double)pid);

    public void EmitHudClick(string json) => Emit("hudClick", json);

    public void EmitWillTerminate() => Emit("willTerminate", null);

    private void Emit(string eventName, object? arg)
    {
        var snapshot = _handlers.Values
            .Where(h => string.Equals(h.Name, eventName, StringComparison.Ordinal))
            .Select(h => h.Callback)
            .ToList();

        foreach (var cb in snapshot)
        {
            if (arg is null) cb();
            else cb(arg);
        }
    }
}
