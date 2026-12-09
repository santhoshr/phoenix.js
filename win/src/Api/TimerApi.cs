using PhoenixWin.Host;
using WinFormsTimer = System.Windows.Forms.Timer;

namespace PhoenixWin.Api;

/// <summary>
/// UI-thread timer service backing Phoenix Timer.after / Timer.every / Timer.off.
/// </summary>
public sealed class TimerService : IDisposable
{
    private readonly UiDispatcher _dispatcher;
    private readonly Dictionary<int, WinFormsTimer> _timers = [];
    private int _nextId = 1;

    public TimerService(UiDispatcher dispatcher)
    {
        _dispatcher = dispatcher;
    }

    public int Schedule(double intervalSeconds, bool repeats, dynamic callback)
    {
        int id = _nextId++;
        int ms = Math.Max(1, (int)Math.Round(intervalSeconds * 1000.0));
        var timer = new WinFormsTimer { Interval = ms };
        timer.Tick += (_, _) =>
        {
            if (!repeats)
            {
                Cancel(id);
            }
            _dispatcher.RunOrDefer(() => callback());
        };
        _timers[id] = timer;
        timer.Start();
        return id;
    }

    public void Cancel(int id)
    {
        if (_timers.Remove(id, out var timer))
        {
            timer.Stop();
            timer.Dispose();
        }
    }

    public void ClearAll()
    {
        foreach (var t in _timers.Values)
        {
            t.Stop();
            t.Dispose();
        }
        _timers.Clear();
    }

    public void Dispose() => ClearAll();
}
