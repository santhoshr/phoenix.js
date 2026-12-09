// Phoenix API conformance smoke script executed inside phoenix-win's V8 ScriptHost.
(function () {
  function assert(cond, msg) {
    if (!cond) throw new Error('Smoke assertion failed: ' + msg);
  }

  assert(Phoenix.platform === 'windows', 'Phoenix.platform must be windows');
  assert(typeof Phoenix.log === 'function', 'Phoenix.log');
  assert(typeof Phoenix.copy === 'function', 'Phoenix.copy');
  assert(typeof Phoenix.sleepDisplays === 'function', 'Phoenix.sleepDisplays');

  // Storage round-trip with native JS objects/arrays
  Storage.set('__smoke_obj', { a: 1, b: ['x', 'y'], nested: { ok: true } });
  var loaded = Storage.get('__smoke_obj');
  assert(loaded && loaded.a === 1 && Array.isArray(loaded.b) && loaded.b[1] === 'y' && loaded.nested.ok === true, 'Storage native object round-trip');
  Storage.remove('__smoke_obj');
  assert(Storage.get('__smoke_obj') === undefined, 'Storage remove');

  // Key instance + expando properties (used by src/modes.ts)
  var k = new Key('h', ['alt'], function () {});
  k.__spec = 'a-h';
  k.__label = 'focus left';
  assert(k.__spec === 'a-h', 'Key expando property');
  assert(k.isEnabled() === true, 'Key enabled by default');
  assert(k.disable() === true && k.isEnabled() === false, 'Key disable');
  assert(k.enable() === true && k.isEnabled() === true, 'Key enable');

  var kid = Key.on('escape', [], function () {});
  assert(kid > 0, 'Key.on returns positive id');
  Key.off(kid);

  // Event registration
  var eid = Event.on('windowDidFocus', function () {});
  assert(eid > 0, 'Event.on returns positive id');
  Event.off(eid);

  // Timer registration & cancellation
  var tid = Timer.after(60, function () {});
  assert(tid > 0, 'Timer.after returns positive id');
  Timer.off(tid);

  // Screen & Space API
  var screens = Screen.all();
  assert(Array.isArray(screens) && screens.length >= 1, 'Screen.all returns >=1 screen');
  var main = Screen.main();
  assert(Boolean(main), 'Screen.main exists');
  var f = main.frame();
  var ff = main.flippedFrame();
  assert(f.width > 0 && f.height > 0 && ff.width === f.width && ff.height === f.height, 'Screen frame dimensions match');
  var sp = main.currentSpace();
  assert(sp && sp.isNormal() === true && sp.isFullScreen() === false, 'Space synthetic normal');

  // Modal synchronous measurement before show() + offscreen sentinel hide
  var m = new Modal();
  m.font = 'Menlo';
  m.weight = 11;
  m.text = 'Line 1\nLine 2';
  var mf = m.frame();
  assert(mf.width > 20 && mf.height > 20, 'Modal.frame() measurable before show()');
  m.origin = { x: -30000, y: -30000 };
  m.close();

  globalThis.__SMOKE_OK = true;
})();
