(function (global) {
  'use strict';

  function parseJson(raw, fallback) {
    if (raw === null || raw === undefined || raw === '') return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  global.Phoenix = {
    platform: 'linux',
    set: function (prefs) {
      if (prefs && typeof prefs.openAtLogin === 'boolean') {
        __phoenix_set_open_at_login(Boolean(prefs.openAtLogin));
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
      __phoenix_log(parts.join(' '));
    },
    notify: function (msg) {
      __phoenix_notify(String(msg));
    },
    reload: function () {
      __phoenix_reload();
    },
    copy: function (text) {
      __phoenix_copy(String(text));
    },
    sleepDisplays: function () {
      __phoenix_sleep_displays();
    },
    publishHud: function (payload) {
      __phoenix_publish_hud(payload === null || payload === undefined ? '' : JSON.stringify(payload));
    }
  };

  global.Storage = {
    get: function (key) {
      var raw = __storage_get(String(key));
      if (raw === null || raw === undefined) return undefined;
      try {
        return JSON.parse(raw);
      } catch (_) {
        return undefined;
      }
    },
    set: function (key, value) {
      if (value === undefined) {
        __storage_remove(String(key));
        return;
      }
      __storage_set(String(key), JSON.stringify(value));
    },
    remove: function (key) {
      __storage_remove(String(key));
    }
  };

  // JS callback registries invoked from Rust by numeric ID.
  var timerCallbacks = Object.create(null);
  var keyCallbacks = Object.create(null);
  var eventCallbacks = Object.create(null);
  var taskCallbacks = Object.create(null);
  var modalChangeCallbacks = Object.create(null);
  var modalCommitCallbacks = Object.create(null);

  global.__phoenix_dispatch_timer = function (id, repeating) {
    var cb = timerCallbacks[id];
    if (!repeating) delete timerCallbacks[id];
    if (typeof cb === 'function') cb();
  };

  global.__phoenix_dispatch_key = function (id, repeated) {
    var entry = keyCallbacks[id];
    if (entry && typeof entry.cb === 'function') {
      entry.cb(entry.handle, Boolean(repeated));
    }
  };

  global.__phoenix_dispatch_event = function (name, arg) {
    var ids = Object.keys(eventCallbacks);
    for (var i = 0; i < ids.length; i++) {
      var entry = eventCallbacks[ids[i]];
      if (!entry || entry.name !== name) continue;
      if (name === 'windowDidOpen' || name === 'windowDidClose' || name === 'windowDidFocus') {
        entry.cb(new Window(Number(arg)));
      } else if (name === 'appDidActivate' || name === 'appDidLaunch' || name === 'appDidTerminate') {
        entry.cb(new App(String(arg)));
      } else if (name === 'hudClick') {
        try {
          entry.cb(typeof arg === 'string' ? JSON.parse(arg) : arg);
        } catch (e) {}
      } else {
        entry.cb();
      }
    }
  };

  global.__phoenix_dispatch_task = function (id, output, error, status) {
    var entry = taskCallbacks[id];
    delete taskCallbacks[id];
    if (entry) {
      entry.state.output = output;
      entry.state.error = error;
      entry.state.status = status;
      if (typeof entry.cb === 'function') entry.cb(entry.state);
    }
  };

  global.__phoenix_dispatch_modal_change = function (id, value) {
    var cb = modalChangeCallbacks[id];
    if (typeof cb === 'function') cb(String(value));
  };

  global.__phoenix_dispatch_modal_commit = function (id, value, action) {
    var cb = modalCommitCallbacks[id];
    if (typeof cb === 'function') cb(String(value), action === undefined ? undefined : String(action));
  };

  global.Timer = {
    after: function (interval, cb) {
      var id = __timer_schedule(Number(interval), false);
      if (typeof cb === 'function') timerCallbacks[id] = cb;
      return id;
    },
    every: function (interval, cb) {
      var id = __timer_schedule(Number(interval), true);
      if (typeof cb === 'function') timerCallbacks[id] = cb;
      return id;
    },
    off: function (id) {
      var n = Number(id);
      delete timerCallbacks[n];
      __timer_cancel(n);
    }
  };

  global.Task = {
    run: function (path, args, cb) {
      var argsJson = JSON.stringify(Array.isArray(args) ? args.map(String) : []);
      var state = { output: '', error: '', status: 0 };
      var id = __task_run(String(path), argsJson);
      if (id > 0) {
        taskCallbacks[id] = { cb: typeof cb === 'function' ? cb : null, state: state };
      }
      return state;
    }
  };

  function Key(key, modifiers, callback) {
    var modsCsv = Array.isArray(modifiers) ? modifiers.map(String).join(',') : '';
    this._id = __key_register(String(key), modsCsv);
    if (this._id > 0 && typeof callback === 'function') {
      keyCallbacks[this._id] = { handle: this, cb: callback };
    }
  }
  Key.prototype.enable = function () {
    return this._id > 0 ? Boolean(__key_enable(this._id)) : false;
  };
  Key.prototype.disable = function () {
    return this._id > 0 ? Boolean(__key_disable(this._id)) : false;
  };
  Key.prototype.isEnabled = function () {
    return this._id > 0 ? Boolean(__key_is_enabled(this._id)) : false;
  };
  Key.on = function (key, modifiers, callback) {
    var k = new Key(key, modifiers, callback);
    return k._id;
  };
  Key.off = function (id) {
    var n = Number(id);
    delete keyCallbacks[n];
    __key_unregister(n);
  };
  global.Key = Key;

  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function Space(screenId) {
    this._screenId = String(screenId);
    this._hash = hashString(this._screenId);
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
    var ids = parseJson(__desktop_screen_windows(this._screenId, vis), []);
    return ids.map(function (h) { return new Window(h); });
  };
  Space.active = function () {
    var m = Screen.main();
    return m ? m.currentSpace() : undefined;
  };
  Space.all = function () {
    return Screen.all().map(function (s) { return s.currentSpace(); });
  };
  global.Space = Space;

  function Screen(info) {
    this._info = info;
  }
  Screen.prototype.identifier = function () { return this._info.name; };
  Screen.prototype.flippedFrame = function () {
    var b = this._info.bounds;
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  };
  Screen.prototype.flippedVisibleFrame = function () {
    var w = this._info.work_area;
    return { x: w.x, y: w.y, width: w.width, height: w.height };
  };
  Screen.prototype.frame = function () {
    var b = this._info.bounds;
    return parseJson(__desktop_to_cocoa_rect(b.x, b.y, b.width, b.height), b);
  };
  Screen.prototype.visibleFrame = function () {
    var w = this._info.work_area;
    return parseJson(__desktop_to_cocoa_rect(w.x, w.y, w.width, w.height), w);
  };
  Screen.prototype.next = function () {
    var all = Screen.all();
    if (all.length === 0) return this;
    var idx = all.findIndex(function (s) { return s.identifier() === this._info.name; }, this);
    return all[(idx + 1) % all.length] || this;
  };
  Screen.prototype.previous = function () {
    var all = Screen.all();
    if (all.length === 0) return this;
    var idx = all.findIndex(function (s) { return s.identifier() === this._info.name; }, this);
    return all[(idx - 1 + all.length) % all.length] || this;
  };
  Screen.prototype.currentSpace = function () { return new Space(this._info.name); };
  Screen.prototype.spaces = function () { return [new Space(this._info.name)]; };
  Screen.prototype.windows = function (opts) {
    var vis = Boolean(opts && opts.visible);
    var ids = parseJson(__desktop_screen_windows(this._info.name, vis), []);
    return ids.map(function (h) { return new Window(h); });
  };
  Screen.main = function () {
    var info = parseJson(__desktop_main_screen(), null);
    return info ? new Screen(info) : undefined;
  };
  Screen.all = function () {
    var arr = parseJson(__desktop_all_screens(), []);
    return arr.map(function (info) { return new Screen(info); });
  };
  global.Screen = Screen;

  function App(appId) {
    this._appId = String(appId);
  }
  App.prototype.processIdentifier = function () { return Number(__desktop_app_pid(this._appId)); };
  App.prototype.name = function () { return String(__desktop_app_name(this._appId)); };
  App.prototype.bundleIdentifier = function () { return String(__desktop_app_bundle_id(this._appId)); };
  App.prototype.isActive = function () { return Boolean(__desktop_app_is_active(this._appId)); };
  App.prototype.isHidden = function () { return Boolean(__desktop_app_is_hidden(this._appId)); };
  App.prototype.isTerminated = function () { return Boolean(__desktop_app_is_terminated(this._appId)); };
  App.prototype.mainWindow = function () {
    var ws = this.windows({ visible: true });
    return ws.length > 0 ? ws[0] : this.windows()[0];
  };
  App.prototype.windows = function (opts) {
    var vis = Boolean(opts && opts.visible);
    var ids = parseJson(__desktop_app_windows(this._appId, vis), []);
    return ids.map(function (h) { return new Window(h); });
  };
  App.prototype.activate = function () { return Boolean(__desktop_app_activate(this._appId)); };
  App.prototype.focus = function () { return Boolean(__desktop_app_activate(this._appId)); };
  App.prototype.show = function () { return Boolean(__desktop_app_show(this._appId)); };
  App.prototype.hide = function () { return Boolean(__desktop_app_hide(this._appId)); };
  App.prototype.terminate = function (opts) {
    var force = Boolean(opts && opts.force);
    if (this._appId === 'phoenix-river') {
      __phoenix_quit();
      return true;
    }
    return Boolean(__desktop_app_terminate(this._appId, force));
  };
  App.get = function (name) {
    var id = __desktop_find_app(String(name));
    return id ? new App(id) : undefined;
  };
  App.launch = function (name, opts, callback) {
    var focus = Boolean(opts && opts.focus);
    var id = __desktop_launch_app(String(name), focus);
    var app = id ? new App(id) : undefined;
    if (typeof callback === 'function') callback(app);
  };
  App.focused = function () {
    var id = __desktop_focused_app();
    return id ? new App(id) : undefined;
  };
  App.all = function () {
    var arr = parseJson(__desktop_all_apps(), []);
    return arr.map(function (id) { return new App(id); });
  };
  global.App = App;

  function Window(id) {
    this._id = Number(id);
  }
  Window.prototype.hash = function () { return this._id; };
  Window.prototype.isEqual = function (other) { return Boolean(other && other._id === this._id); };
  Window.prototype.title = function () { return String(__desktop_window_title(this._id)); };
  Window.prototype.className = function () { return String(__desktop_window_class(this._id)); };
  Window.prototype.app = function () { return new App(__desktop_window_app(this._id)); };
  Window.prototype.screen = function () {
    var info = parseJson(__desktop_window_screen(this._id), null);
    return info ? new Screen(info) : undefined;
  };
  Window.prototype.spaces = function () {
    var s = this.screen();
    return s ? [s.currentSpace()] : [];
  };
  Window.prototype.frame = function () {
    return parseJson(__desktop_window_frame(this._id), { x: 0, y: 0, width: 0, height: 0 });
  };
  Window.prototype.topLeft = function () {
    var f = this.frame();
    return { x: f.x, y: f.y };
  };
  Window.prototype.size = function () {
    var f = this.frame();
    return { width: f.width, height: f.height };
  };
  Window.prototype.setFrame = function (r) {
    return Boolean(__desktop_set_window_frame(this._id, Number(r.x), Number(r.y), Number(r.width), Number(r.height)));
  };
  Window.prototype.setTopLeft = function (pt) {
    return Boolean(__desktop_set_window_top_left(this._id, Number(pt.x), Number(pt.y)));
  };
  Window.prototype.setSize = function (sz) {
    return Boolean(__desktop_set_window_size(this._id, Number(sz.width), Number(sz.height)));
  };
  Window.prototype.isNormal = function () { return Boolean(__desktop_window_is_normal(this._id)); };
  Window.prototype.isVisible = function () { return Boolean(__desktop_window_is_visible(this._id)); };
  Window.prototype.isMinimized = function () { return Boolean(__desktop_window_is_minimized(this._id)); };
  Window.prototype.isFullScreen = function () { return Boolean(__desktop_window_is_fullscreen(this._id)); };
  Window.prototype.setFullScreen = function (val) { return Boolean(__desktop_set_window_fullscreen(this._id, Boolean(val))); };
  Window.prototype.minimize = function () { return Boolean(__desktop_minimize_window(this._id)); };
  Window.prototype.unminimize = function () { return Boolean(__desktop_unminimize_window(this._id)); };
  Window.prototype.focus = function () { return Boolean(__desktop_focus_window(this._id)); };
  Window.prototype.raise = function () { return Boolean(__desktop_raise_window(this._id)); };
  Window.prototype.close = function () { return Boolean(__desktop_close_window(this._id)); };
  Window.focused = function () {
    var h = Number(__desktop_focused_window());
    return h > 0 ? new Window(h) : undefined;
  };
  Window.all = function (opts) {
    var vis = Boolean(opts && opts.visible);
    var ids = parseJson(__desktop_all_windows(vis), []);
    return ids.map(function (h) { return new Window(h); });
  };
  Window.recent = function () {
    var ids = parseJson(__desktop_recent_windows(), []);
    return ids.map(function (h) { return new Window(h); });
  };
  global.Window = Window;

  global.Event = {
    on: function (name, cb) {
      var id = __event_on(String(name));
      if (typeof cb === 'function') {
        eventCallbacks[id] = { name: String(name), cb: cb };
      }
      return id;
    },
    off: function (id) {
      var n = Number(id);
      delete eventCallbacks[n];
      __event_off(n);
    }
  };

  function Modal() {
    this._id = __modal_create();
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
        __modal_set_origin(this._id, this._origin.x, this._origin.y);
      }
    },
    text: {
      get: function () { return String(__modal_get_text(this._id)); },
      set: function (v) { __modal_set_text(this._id, v === undefined || v === null ? '' : String(v)); }
    },
    font: {
      get: function () { return this._font || 'JetBrains Mono'; },
      set: function (v) { this._font = String(v); __modal_set_font(this._id, this._font); }
    },
    weight: {
      get: function () { return this._weight || 11; },
      set: function (v) { this._weight = Number(v); __modal_set_weight(this._id, this._weight); }
    },
    textAlignment: {
      get: function () { return this._align || 'left'; },
      set: function (v) { this._align = String(v); __modal_set_alignment(this._id, this._align); }
    },
    duration: {
      get: function () { return this._duration || 0; },
      set: function (v) { this._duration = Number(v); __modal_set_duration(this._id, this._duration); }
    },
    animationDuration: {
      get: function () { return this._animationDuration; },
      set: function (v) { this._animationDuration = Number(v); }
    },
    appearance: {
      get: function () { return this._appearance; },
      set: function (v) { this._appearance = String(v); __modal_set_appearance(this._id, this._appearance); }
    },
    hasShadow: {
      get: function () { return this._hasShadow; },
      set: function (v) { this._hasShadow = Boolean(v); }
    },
    isInput: {
      get: function () { return Boolean(this._isInput); },
      set: function (v) { this._isInput = Boolean(v); __modal_set_is_input(this._id, this._isInput); }
    },
    inputPlaceholder: {
      get: function () { return this._ph || ''; },
      set: function (v) { this._ph = String(v || ''); __modal_set_placeholder(this._id, this._ph); }
    },
    textDidChange: {
      get: function () { return this._textDidChange; },
      set: function (fn) {
        this._textDidChange = typeof fn === 'function' ? fn : null;
        if (this._textDidChange) modalChangeCallbacks[this._id] = this._textDidChange;
        else delete modalChangeCallbacks[this._id];
      }
    },
    textDidCommit: {
      get: function () { return this._textDidCommit; },
      set: function (fn) {
        this._textDidCommit = typeof fn === 'function' ? fn : null;
        if (this._textDidCommit) modalCommitCallbacks[this._id] = this._textDidCommit;
        else delete modalCommitCallbacks[this._id];
      }
    }
  });
  Modal.prototype.frame = function () {
    return parseJson(__modal_get_frame(this._id), { x: 0, y: 0, width: 0, height: 0 });
  };
  Modal.prototype.show = function () { __modal_show(this._id); };
  Modal.prototype.close = function () {
    delete modalChangeCallbacks[this._id];
    delete modalCommitCallbacks[this._id];
    __modal_close(this._id);
  };
  Modal.prototype.focus = function () { __modal_focus(this._id); };
  global.Modal = Modal;
})(globalThis);
