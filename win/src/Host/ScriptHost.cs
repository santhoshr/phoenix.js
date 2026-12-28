using Microsoft.ClearScript.V8;
using PhoenixWin.Api;
using PhoenixWin.Win32;

namespace PhoenixWin.Host;

/// <summary>
/// Owns the ClearScript V8 engine, exposes the Phoenix-compatible global API
/// (backed by C# host services), and supports clean hot-reload and V8 inspector debugging.
/// </summary>
public sealed class ScriptHost : IDisposable
{
    private readonly UiDispatcher _dispatcher;
    private readonly PhoenixService _phoenix;
    private readonly StorageService _storage;
    private readonly TimerService _timers;
    private readonly KeyService _keys;
    private readonly EventService _events;
    private readonly TaskService _tasks;
    private readonly ModalService _modals;
    private readonly DesktopService _desktop;
    private readonly ParkedLedger _ledger;
    private readonly Displays _displays;
    private readonly int? _inspectPort;

    private V8ScriptEngine? _engine;
    private bool _disposed;

    public ScriptHost(
        UiDispatcher dispatcher,
        PhoenixService phoenix,
        StorageService storage,
        TimerService timers,
        KeyService keys,
        EventService events,
        TaskService tasks,
        ModalService modals,
        DesktopService desktop,
        ParkedLedger ledger,
        Displays displays,
        int? inspectPort = null)
    {
        _dispatcher = dispatcher;
        _phoenix = phoenix;
        _storage = storage;
        _timers = timers;
        _keys = keys;
        _events = events;
        _tasks = tasks;
        _modals = modals;
        _desktop = desktop;
        _ledger = ledger;
        _displays = displays;
        _inspectPort = inspectPort;
    }

    public void LoadFile(string scriptPath)
    {
        if (!File.Exists(scriptPath))
        {
            _phoenix.Log($"Config not found: {scriptPath}");
            _phoenix.Notify($"Config not found: {scriptPath}");
            return;
        }
        var code = File.ReadAllText(scriptPath);
        LoadCode(code, Path.GetFileName(scriptPath));
    }

    public void LoadCode(string jsCode, string documentName = ".phoenix.js")
    {
        ResetEngine();

        var flags = V8ScriptEngineFlags.None;
        int port = 0;
        if (_inspectPort is int p)
        {
            flags |= V8ScriptEngineFlags.EnableDebugging | V8ScriptEngineFlags.EnableRemoteDebugging;
            port = p;
        }

        _engine = port > 0
            ? new V8ScriptEngine("phoenix-win", flags, port)
            : new V8ScriptEngine("phoenix-win", flags);

        _engine.AddHostObject("__phoenix", _phoenix);
        _engine.AddHostObject("__storage", _storage);
        _engine.AddHostObject("__timers", _timers);
        _engine.AddHostObject("__keys", _keys);
        _engine.AddHostObject("__events", _events);
        _engine.AddHostObject("__tasks", _tasks);
        _engine.AddHostObject("__modals", _modals);
        _engine.AddHostObject("__desktop", _desktop);

        _dispatcher.RunOrDefer(() =>
        {
            _engine.Execute("phoenix-bootstrap.js", BootstrapJs);
            _engine.Execute(documentName, jsCode);
        });
    }

    public object? Evaluate(string expression) => _engine?.Evaluate(expression);

    private void ResetEngine()
    {
        if (_disposed)
        {
            _ledger.RestoreAll(_displays.AllWorkAreas(), _displays.PrimaryWorkArea);
        }
        else
        {
            _ledger.RestoreParkedOnly(_displays.PrimaryWorkArea, _displays.AllWorkAreas());
        }
        _keys.ClearAll();
        _events.ClearAll();
        _timers.ClearAll();
        _modals.ClearAll();
        _engine?.Dispose();
        _engine = null;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        ResetEngine();
    }

    /// <summary>
    /// Native V8 class wrappers around C# host services so JS code gets real Arrays,
    /// plain Rect/Point/Size objects, native JSON Storage values, and expando properties
    /// on Key/Modal instances (matching macOS Phoenix 1-to-1).
    /// </summary>
    private const string BootstrapJs = """
(function (global) {
  'use strict';

  function toJsRect(r) {
    return { x: r.X, y: r.Y, width: r.Width, height: r.Height };
  }

  function toJsArray(hostArr) {
    if (!hostArr) return [];
    var out = [];
    for (var i = 0; i < hostArr.Length; i++) out.push(hostArr[i]);
    return out;
  }

  global.Phoenix = {
    platform: 'windows',
    set: function (prefs) {
      if (prefs && typeof prefs.openAtLogin === 'boolean') {
        __phoenix.SetOpenAtLogin(prefs.openAtLogin);
      }
    },
    log: function () {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        try {
          parts.push(typeof a === 'string' ? a : JSON.stringify(a));
        } catch (_) {
          parts.push(String(a));
        }
      }
      __phoenix.Log(parts.join(' '));
    },
    notify: function (msg) { __phoenix.Notify(String(msg)); },
    reload: function () { __phoenix.Reload(); },
    copy: function (text) { __phoenix.CopyToClipboard(String(text)); },
    sleepDisplays: function () { __phoenix.SleepDisplays(); },
    publishHud: function (payload) {
      if (payload === null || payload === undefined) {
        __phoenix.PublishHud(null);
        return;
      }
      __phoenix.PublishHud(typeof payload === 'string' ? payload : JSON.stringify(payload));
    }
  };

  global.Storage = {
    get: function (key) {
      var raw = __storage.GetJson(String(key));
      if (raw === null || raw === undefined) return undefined;
      try { return JSON.parse(raw); } catch (_) { return undefined; }
    },
    set: function (key, value) {
      if (value === undefined) {
        __storage.Remove(String(key));
        return;
      }
      __storage.SetJson(String(key), JSON.stringify(value));
    },
    remove: function (key) { __storage.Remove(String(key)); }
  };

  global.Timer = {
    after: function (interval, cb) { return __timers.Schedule(Number(interval), false, cb); },
    every: function (interval, cb) { return __timers.Schedule(Number(interval), true, cb); },
    off: function (id) { __timers.Cancel(Number(id)); }
  };

  global.Task = {
    run: function (path, args, cb) {
      var argsJson = JSON.stringify(Array.isArray(args) ? args.map(String) : []);
      var res = __tasks.Run(String(path), argsJson, cb ? function (r) {
        cb({ output: r.Output, error: r.Error, status: r.Status });
      } : null);
      return {
        get output() { return res.Output; },
        get error() { return res.Error; },
        get status() { return res.Status; }
      };
    }
  };

  function Key(key, modifiers, callback) {
    var self = this;
    var modsCsv = Array.isArray(modifiers) ? modifiers.map(String).join(',') : '';
    this._id = __keys.Register(String(key), modsCsv, function (repeated) {
      if (typeof callback === 'function') callback(self, Boolean(repeated));
    });
  }
  Key.prototype.enable = function () { return __keys.Enable(this._id); };
  Key.prototype.disable = function () { return __keys.Disable(this._id); };
  Key.prototype.isEnabled = function () { return __keys.IsEnabled(this._id); };
  Key.on = function (key, modifiers, callback) {
    var k = new Key(key, modifiers, callback);
    return k._id;
  };
  Key.off = function (id) { __keys.Unregister(Number(id)); };
  global.Key = Key;

  function Space(screenId) {
    this._screenId = screenId;
    this._hash = hashString(screenId);
  }
  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  Space.prototype.hash = function () { return this._hash; };
  Space.prototype.isEqual = function (other) { return Boolean(other && other._hash === this._hash); };
  Space.prototype.isNormal = function () { return true; };
  Space.prototype.isFullScreen = function () { return false; };
  Space.prototype.screens = function () {
    var all = Screen.all();
    for (var i = 0; i < all.length; i++) {
      if (all[i].identifier() === this._screenId) return [all[i]];
    }
    return [];
  };
  Space.prototype.windows = function (opts) {
    var vis = Boolean(opts && opts.visible);
    return toJsArray(__desktop.ScreenWindows(this._screenId, vis)).map(function (h) { return new Window(h); });
  };
  Space.active = function () {
    var m = Screen.main();
    return m ? m.currentSpace() : undefined;
  };
  Space.all = function () {
    return Screen.all().map(function (s) { return s.currentSpace(); });
  };
  global.Space = Space;

  function Screen(info) { this._info = info; }
  Screen.prototype.identifier = function () { return this._info.Id; };
  Screen.prototype.flippedFrame = function () {
    var b = this._info.Bounds;
    return { x: b.Left, y: b.Top, width: b.Width, height: b.Height };
  };
  Screen.prototype.flippedVisibleFrame = function () {
    var w = this._info.WorkArea;
    return { x: w.Left, y: w.Top, width: w.Width, height: w.Height };
  };
  Screen.prototype.frame = function () { return toJsRect(__desktop.ToCocoaRect(this._info.Bounds)); };
  Screen.prototype.visibleFrame = function () { return toJsRect(__desktop.ToCocoaRect(this._info.WorkArea)); };
  Screen.prototype.scale = function () { return Math.max(1, (this._info.Dpi || 96) / 96); };
  Screen.prototype.next = function () {
    var all = Screen.all();
    var idx = all.findIndex(function (s) { return s.identifier() === this._info.Id; }, this);
    return all[(idx + 1) % all.length] || this;
  };
  Screen.prototype.previous = function () {
    var all = Screen.all();
    var idx = all.findIndex(function (s) { return s.identifier() === this._info.Id; }, this);
    return all[(idx - 1 + all.length) % all.length] || this;
  };
  Screen.prototype.currentSpace = function () { return new Space(this._info.Id); };
  Screen.prototype.spaces = function () { return [new Space(this._info.Id)]; };
  Screen.prototype.windows = function (opts) {
    var vis = Boolean(opts && opts.visible);
    return toJsArray(__desktop.ScreenWindows(this._info.Id, vis)).map(function (h) { return new Window(h); });
  };
  Screen.main = function () {
    var m = __desktop.MainScreen();
    return m ? new Screen(m) : undefined;
  };
  Screen.all = function () {
    return toJsArray(__desktop.AllScreens()).map(function (info) { return new Screen(info); });
  };
  global.Screen = Screen;

  function App(pid) { this._pid = Number(pid); }
  App.prototype.processIdentifier = function () { return this._pid; };
  App.prototype.name = function () { return __desktop.AppName(this._pid); };
  App.prototype.bundleIdentifier = function () { return __desktop.AppBundleId(this._pid); };
  App.prototype.isActive = function () { return __desktop.AppIsActive(this._pid); };
  App.prototype.isHidden = function () { return false; };
  App.prototype.isTerminated = function () { return __desktop.AppIsTerminated(this._pid); };
  App.prototype.mainWindow = function () {
    var ws = this.windows({ visible: true });
    return ws.length > 0 ? ws[0] : this.windows()[0];
  };
  App.prototype.windows = function (opts) {
    var vis = Boolean(opts && opts.visible);
    return toJsArray(__desktop.AppWindows(this._pid, vis)).map(function (h) { return new Window(h); });
  };
  App.prototype.activate = function () { return __desktop.AppActivate(this._pid); };
  App.prototype.focus = function () { return __desktop.AppActivate(this._pid); };
  App.prototype.show = function () { return __desktop.AppShow(this._pid); };
  App.prototype.hide = function () { return __desktop.AppHide(this._pid); };
  App.prototype.terminate = function (opts) {
    var force = Boolean(opts && opts.force);
    if (this._pid === __desktop.FindAppPid('phoenix-win')) {
      __phoenix.Quit();
      return true;
    }
    return __desktop.AppTerminate(this._pid, force, null);
  };
  App.get = function (name) {
    var pid = __desktop.FindAppPid(String(name));
    return pid ? new App(pid) : undefined;
  };
  App.launch = function (name, opts, callback) {
    var focus = Boolean(opts && opts.focus);
    var pid = __desktop.LaunchApp(String(name), focus);
    var app = pid ? new App(pid) : undefined;
    if (typeof callback === 'function') callback(app);
  };
  App.focused = function () {
    var pid = __desktop.FocusedAppPid();
    return pid ? new App(pid) : undefined;
  };
  App.all = function () {
    return toJsArray(__desktop.AllAppPids()).map(function (p) { return new App(p); });
  };
  global.App = App;

  function Window(hwnd) { this._hwnd = Number(hwnd); }
  Window.prototype.hash = function () { return this._hwnd; };
  Window.prototype.isEqual = function (other) { return Boolean(other && other._hwnd === this._hwnd); };
  Window.prototype.title = function () { return __desktop.WindowTitle(this._hwnd); };
  Window.prototype.className = function () { return __desktop.WindowClassName(this._hwnd); };
  Window.prototype.app = function () { return new App(__desktop.WindowPid(this._hwnd)); };
  Window.prototype.screen = function () {
    var info = __desktop.WindowScreen(this._hwnd);
    return info ? new Screen(info) : undefined;
  };
  Window.prototype.spaces = function () {
    var s = this.screen();
    return s ? [s.currentSpace()] : [];
  };
  Window.prototype.frame = function () { return toJsRect(__desktop.WindowFrame(this._hwnd)); };
  Window.prototype.topLeft = function () {
    var f = this.frame();
    return { x: f.x, y: f.y };
  };
  Window.prototype.size = function () {
    var f = this.frame();
    return { width: f.width, height: f.height };
  };
  Window.prototype.setFrame = function (r) {
    return __desktop.SetWindowFrame(this._hwnd, Number(r.x), Number(r.y), Number(r.width), Number(r.height));
  };
  Window.prototype.setTopLeft = function (pt) {
    return __desktop.SetWindowTopLeft(this._hwnd, Number(pt.x), Number(pt.y));
  };
  Window.prototype.setSize = function (sz) {
    return __desktop.SetWindowSize(this._hwnd, Number(sz.width), Number(sz.height));
  };
  Window.prototype.isNormal = function () { return __desktop.WindowIsNormal(this._hwnd); };
  Window.prototype.isVisible = function () { return __desktop.WindowIsVisible(this._hwnd); };
  Window.prototype.isMinimized = function () { return __desktop.WindowIsMinimized(this._hwnd); };
  Window.prototype.isFullScreen = function () { return __desktop.WindowIsFullScreen(this._hwnd); };
  Window.prototype.setFullScreen = function (val) { return __desktop.SetWindowFullScreen(this._hwnd, Boolean(val)); };
  Window.prototype.minimize = function () { return __desktop.MinimizeWindow(this._hwnd); };
  Window.prototype.unminimize = function () { return __desktop.UnminimizeWindow(this._hwnd); };
  Window.prototype.focus = function () { return __desktop.FocusWindow(this._hwnd); };
  Window.prototype.raise = function () { return __desktop.RaiseWindow(this._hwnd); };
  Window.prototype.close = function () { return __desktop.CloseWindow(this._hwnd); };
  Window.focused = function () {
    var h = __desktop.FocusedWindow();
    return h ? new Window(h) : undefined;
  };
  Window.all = function (opts) {
    var vis = Boolean(opts && opts.visible);
    return toJsArray(__desktop.AllWindows(vis)).map(function (h) { return new Window(h); });
  };
  Window.recent = function () { return Window.all({ visible: true }); };
  global.Window = Window;

  global.Event = {
    on: function (name, cb) {
      return __events.On(String(name), function (arg) {
        if (name === 'windowDidOpen' || name === 'windowDidClose' || name === 'windowDidFocus') {
          cb(new Window(arg));
        } else if (name === 'appDidActivate' || name === 'appDidLaunch' || name === 'appDidTerminate') {
          cb(new App(arg));
        } else if (name === 'hudClick') {
          try { cb(typeof arg === 'string' ? JSON.parse(arg) : arg); } catch (e) {}
        } else {
          cb();
        }
      });
    },
    off: function (id) { __events.Off(Number(id)); }
  };

  function Modal() {
    this._id = __modals.Create();
    this._origin = { x: 0, y: 0 };
    this._appearance = 'dark';
    this._hasShadow = true;
    this._animationDuration = 0;
    this._textDidChange = null;
    this._textDidCommit = null;
  }
  Object.defineProperties(Modal.prototype, {
    origin: {
      get: function () { return this._origin; },
      set: function (pt) {
        if (!pt) return;
        this._origin = { x: Number(pt.x), y: Number(pt.y) };
        __modals.SetOrigin(this._id, this._origin.x, this._origin.y);
      }
    },
    text: {
      get: function () { return __modals.GetText(this._id); },
      set: function (v) { __modals.SetText(this._id, v === undefined || v === null ? '' : String(v)); }
    },
    font: {
      get: function () { return this._font || 'Cascadia Mono'; },
      set: function (v) { this._font = String(v); __modals.SetFont(this._id, this._font); }
    },
    weight: {
      get: function () { return this._weight || 11; },
      set: function (v) { this._weight = Number(v); __modals.SetWeight(this._id, this._weight); }
    },
    textAlignment: {
      get: function () { return this._align || 'left'; },
      set: function (v) { this._align = String(v); __modals.SetAlignment(this._id, this._align); }
    },
    duration: {
      get: function () { return this._duration || 0; },
      set: function (v) { this._duration = Number(v); __modals.SetDuration(this._id, this._duration); }
    },
    animationDuration: {
      get: function () { return this._animationDuration; },
      set: function (v) { this._animationDuration = Number(v); }
    },
    appearance: {
      get: function () { return this._appearance; },
      set: function (v) { this._appearance = String(v || 'dark'); __modals.SetAppearance(this._id, this._appearance); }
    },
    hasShadow: {
      get: function () { return this._hasShadow; },
      set: function (v) { this._hasShadow = Boolean(v); }
    },
    isInput: {
      get: function () { return Boolean(this._isInput); },
      set: function (v) { this._isInput = Boolean(v); __modals.SetIsInput(this._id, this._isInput); }
    },
    inputPlaceholder: {
      get: function () { return this._ph || ''; },
      set: function (v) { this._ph = String(v || ''); __modals.SetPlaceholder(this._id, this._ph); }
    },
    textDidChange: {
      get: function () { return this._textDidChange; },
      set: function (fn) {
        this._textDidChange = typeof fn === 'function' ? fn : null;
        __modals.SetCallbacks(this._id, this._textDidChange, this._textDidCommit);
      }
    },
    textDidCommit: {
      get: function () { return this._textDidCommit; },
      set: function (fn) {
        this._textDidCommit = typeof fn === 'function' ? fn : null;
        __modals.SetCallbacks(this._id, this._textDidChange, this._textDidCommit);
      }
    }
  });
  Modal.prototype.frame = function () { return toJsRect(__modals.GetFrame(this._id)); };
  Modal.prototype.show = function () { __modals.Show(this._id); };
  Modal.prototype.close = function () { __modals.Close(this._id); };
  Modal.prototype.focus = function () { __modals.Focus(this._id); };
  global.Modal = Modal;
})(globalThis);
""";
}
