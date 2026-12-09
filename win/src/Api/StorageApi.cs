using System.Text.Json;

namespace PhoenixWin.Api;

/// <summary>
/// Backing JSON key-value store for Phoenix Storage API (%APPDATA%\phoenix-win\storage.json).
/// Stores raw JSON strings so V8 parses/stringifies native JS values with zero proxy friction.
/// </summary>
public sealed class StorageService
{
    private readonly string _path;
    private readonly Dictionary<string, string> _entries = [];

    public StorageService(string? dataDir = null)
    {
        var dir = dataDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "phoenix-win");
        Directory.CreateDirectory(dir);
        _path = Path.Combine(dir, "storage.json");
        Load();
    }

    public string? GetJson(string key) =>
        _entries.TryGetValue(key, out var json) ? json : null;

    public void SetJson(string key, string json)
    {
        _entries[key] = json;
        Save();
    }

    public void Remove(string key)
    {
        if (_entries.Remove(key)) Save();
    }

    private void Load()
    {
        try
        {
            if (!File.Exists(_path)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(_path));
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return;
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                _entries[prop.Name] = prop.Value.GetRawText();
            }
        }
        catch { }
    }

    private void Save()
    {
        try
        {
            using var ms = new MemoryStream();
            using (var writer = new Utf8JsonWriter(ms, new JsonWriterOptions { Indented = true }))
            {
                writer.WriteStartObject();
                foreach (var (k, rawJson) in _entries)
                {
                    writer.WritePropertyName(k);
                    using var valDoc = JsonDocument.Parse(rawJson);
                    valDoc.RootElement.WriteTo(writer);
                }
                writer.WriteEndObject();
            }
            var tmp = _path + ".tmp";
            File.WriteAllBytes(tmp, ms.ToArray());
            File.Move(tmp, _path, overwrite: true);
        }
        catch { }
    }
}
