using System.Collections.Concurrent;

namespace PhoenixWin.Host;

/// <summary>
/// Single-threaded UI dispatcher that serializes all V8 JavaScript execution,
/// prevents Win32 event re-entrancy during JS turns, and flushes batched window
/// operations at the end of every JS turn.
/// </summary>
public sealed class UiDispatcher : IDisposable
{
    private readonly Control _marshaler;
    private readonly ConcurrentQueue<Action> _deferred = new();
    private readonly int _uiThreadId;
    private bool _inJsTurn;
    private bool _disposed;

    public event Action? TurnEnded;
    public event Action<Exception>? JsError;

    public bool IsInJsTurn => _inJsTurn;

    public UiDispatcher()
    {
        _uiThreadId = Environment.CurrentManagedThreadId;
        _marshaler = new Control();
        _ = _marshaler.Handle; // Force handle creation on UI thread
    }

    public bool IsOnUiThread => Environment.CurrentManagedThreadId == _uiThreadId;

    /// <summary>
    /// Posts work to execute on the UI thread in a JS turn. Safe to call from
    /// low-level hooks, WinEvent callbacks, or background tasks.
    /// </summary>
    public void Post(Action action)
    {
        if (_disposed) return;
        if (IsOnUiThread && !_inJsTurn)
        {
            // Still post asynchronously so callers (e.g. hooks) return immediately.
            try
            {
                _marshaler.BeginInvoke(() => RunJsTurn(action));
            }
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
            return;
        }

        if (IsOnUiThread && _inJsTurn)
        {
            _deferred.Enqueue(action);
            return;
        }

        try
        {
            _marshaler.BeginInvoke(() => RunJsTurn(action));
        }
        catch (ObjectDisposedException) { }
        catch (InvalidOperationException) { }
    }

    /// <summary>
    /// Runs an action synchronously on the UI thread if not currently in a JS turn;
    /// if already inside a JS turn, defers it until the current turn finishes.
    /// </summary>
    public void RunOrDefer(Action action)
    {
        if (_disposed) return;
        if (!IsOnUiThread)
        {
            Post(action);
            return;
        }
        if (_inJsTurn)
        {
            _deferred.Enqueue(action);
            return;
        }
        RunJsTurn(action);
    }

    private void RunJsTurn(Action action)
    {
        if (_disposed) return;
        if (_inJsTurn)
        {
            _deferred.Enqueue(action);
            return;
        }

        _inJsTurn = true;
        try
        {
            ExecuteSafe(action);
            FlushTurn();

            // Drain any events queued while JS was running, each in its own mini-turn.
            int guard = 0;
            while (_deferred.TryDequeue(out var next) && !_disposed && guard++ < 256)
            {
                ExecuteSafe(next);
                FlushTurn();
            }
        }
        finally
        {
            _inJsTurn = false;
        }
    }

    private void ExecuteSafe(Action action)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            JsError?.Invoke(ex);
        }
    }

    private void FlushTurn()
    {
        try
        {
            TurnEnded?.Invoke();
        }
        catch (Exception ex)
        {
            JsError?.Invoke(ex);
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _deferred.Clear();
        _marshaler.Dispose();
    }
}
