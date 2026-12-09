using PhoenixWin.Host;
using PhoenixWin.UI;
using PhoenixWin.Win32;

namespace PhoenixWin.Api;

/// <summary>
/// Manages ModalForm instances exposed to V8 as Phoenix Modal objects.
/// </summary>
public sealed class ModalService : IDisposable
{
    private readonly Displays _displays;
    private readonly UiDispatcher _dispatcher;
    private readonly Dictionary<int, ModalForm> _modals = [];
    private int _nextId = 1;

    public ModalService(Displays displays, UiDispatcher dispatcher)
    {
        _displays = displays;
        _dispatcher = dispatcher;
    }

    public int Create()
    {
        int id = _nextId++;
        _modals[id] = new ModalForm(_displays, _dispatcher);
        return id;
    }

    public void SetText(int id, string text) { if (_modals.TryGetValue(id, out var m)) m.ModalText = text; }
    public string GetText(int id) => _modals.TryGetValue(id, out var m) ? m.ModalText : string.Empty;
    public void SetFont(int id, string font) { if (_modals.TryGetValue(id, out var m)) m.FontName = font; }
    public void SetWeight(int id, double weight) { if (_modals.TryGetValue(id, out var m)) m.Weight = weight; }
    public void SetAlignment(int id, string align) { if (_modals.TryGetValue(id, out var m)) m.TextAlignment = align; }
    public void SetAppearance(int id, string appearance) { if (_modals.TryGetValue(id, out var m)) m.Appearance = appearance; }
    public void SetDuration(int id, double duration) { if (_modals.TryGetValue(id, out var m)) m.Duration = duration; }
    public void SetIsInput(int id, bool isInput) { if (_modals.TryGetValue(id, out var m)) m.IsInput = isInput; }
    public void SetPlaceholder(int id, string ph) { if (_modals.TryGetValue(id, out var m)) m.InputPlaceholder = ph; }
    public void SetOrigin(int id, double x, double y) { if (_modals.TryGetValue(id, out var m)) m.SetOrigin(x, y); }

    public void SetCallbacks(int id, dynamic? onChange, dynamic? onCommit)
    {
        if (!_modals.TryGetValue(id, out var m)) return;
        m.OnTextDidChange = onChange is null ? null : val => onChange(val);
        m.OnTextDidCommit = onCommit is null ? null : (val, action) => onCommit(val, action);
    }

    public RectD GetFrame(int id) =>
        _modals.TryGetValue(id, out var m) ? m.GetFrameCocoa() : default;

    public event Action<string>? DiagnosticLog;

    public void Show(int id)
    {
        if (_modals.TryGetValue(id, out var m))
        {
            m.ShowModal();
            DiagnosticLog?.Invoke($"Modal.Show(id={id}, isInput={m.IsInput}, vis={m.Visible}, bounds={m.Bounds}, textLen={m.ModalText.Length})");
        }
    }
    public void Close(int id) { if (_modals.TryGetValue(id, out var m)) m.CloseModal(); }
    public void Focus(int id) { if (_modals.TryGetValue(id, out var m)) m.FocusModal(); }

    public void ClearAll()
    {
        foreach (var m in _modals.Values)
        {
            m.CloseModal();
            m.Dispose();
        }
        _modals.Clear();
    }

    public void Dispose() => ClearAll();
}
