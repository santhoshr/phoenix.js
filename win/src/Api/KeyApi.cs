using PhoenixWin.Win32;

namespace PhoenixWin.Api;

/// <summary>
/// Bridges Phoenix Key / Key.on / Key.off to the Win32 KeyboardHook.
/// </summary>
public sealed class KeyService
{
    private readonly KeyboardHook _hook;
    private readonly Dictionary<int, KeyBindingEntry> _entries = [];

    public int Count => _entries.Count;

    public KeyService(KeyboardHook hook)
    {
        _hook = hook;
    }

    public int Register(string key, string modifiersCsv, dynamic callback)
    {
        if (!KeyNames.TryParseKey(key, out uint vk)) return 0;
        var parts = string.IsNullOrWhiteSpace(modifiersCsv)
            ? []
            : modifiersCsv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var mods = KeyNames.ParseModifiers(parts);
        var entry = _hook.Register(vk, mods, repeated => callback(repeated));
        _entries[entry.Id] = entry;
        return entry.Id;
    }

    public bool Enable(int id)
    {
        if (!_entries.TryGetValue(id, out var e)) return false;
        e.Enabled = true;
        return true;
    }

    public bool Disable(int id)
    {
        if (!_entries.TryGetValue(id, out var e)) return false;
        e.Enabled = false;
        return true;
    }

    public bool IsEnabled(int id) =>
        _entries.TryGetValue(id, out var e) && e.Enabled;

    public void Unregister(int id)
    {
        _entries.Remove(id);
        _hook.Unregister(id);
    }

    public void ClearAll()
    {
        _entries.Clear();
        _hook.ClearAll();
    }
}
