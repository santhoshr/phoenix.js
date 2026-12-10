use phoenix_river::host::coords::Rect;
use phoenix_river::host::desired::DesiredWindowState;
use phoenix_river::host::script_host::{HostState, ScriptHost};
use phoenix_river::host::storage::StorageService;
use phoenix_river::ui::desktop_bg::{LiveHudSnapshot, TopBarRenderer};
use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::rc::Rc;
use tempfile::tempdir;

const LINUX_API_SMOKE_JS: &str = r#"
(function () {
  function assert(cond, msg) {
    if (!cond) throw new Error('Smoke assertion failed: ' + msg);
  }

  assert(Phoenix.platform === 'linux', 'Phoenix.platform must be linux');
  assert(typeof Phoenix.log === 'function', 'Phoenix.log');
  assert(typeof Phoenix.copy === 'function', 'Phoenix.copy');
  assert(typeof Phoenix.sleepDisplays === 'function', 'Phoenix.sleepDisplays');

  Storage.set('__smoke_obj', { a: 1, b: ['x', 'y'], nested: { ok: true } });
  var loaded = Storage.get('__smoke_obj');
  assert(loaded && loaded.a === 1 && Array.isArray(loaded.b) && loaded.b[1] === 'y' && loaded.nested.ok === true, 'Storage native object round-trip');
  Storage.remove('__smoke_obj');
  assert(Storage.get('__smoke_obj') === undefined, 'Storage remove');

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

  var eid = Event.on('windowDidFocus', function () {});
  assert(eid > 0, 'Event.on returns positive id');
  Event.off(eid);

  var tid = Timer.after(60, function () {});
  assert(tid > 0, 'Timer.after returns positive id');
  Timer.off(tid);

  var screens = Screen.all();
  assert(Array.isArray(screens) && screens.length >= 1, 'Screen.all returns >=1 screen');
  var main = Screen.main();
  assert(Boolean(main), 'Screen.main exists');
  var f = main.frame();
  var ff = main.flippedFrame();
  assert(f.width > 0 && f.height > 0 && ff.width === f.width && ff.height === f.height, 'Screen frame dimensions match');
  var sp = main.currentSpace();
  assert(sp && sp.isNormal() === true && sp.isFullScreen() === false, 'Space synthetic normal');

  var m = new Modal();
  m.font = 'JetBrains Mono';
  m.weight = 11;
  m.text = 'Line 1\nLine 2';
  var mf = m.frame();
  assert(mf.width > 20 && mf.height > 20, 'Modal.frame() measurable before show()');
  m.origin = { x: -30000, y: -30000 };
  m.close();

  globalThis.__SMOKE_OK = true;
})();
"#;

#[test]
fn linux_api_smoke_passes() {
    let dir = tempdir().unwrap();
    let storage = StorageService::open(dir.path().join("storage.json"));
    let state = Rc::new(RefCell::new(HostState::new(storage, false)));
    state.borrow_mut().ensure_fallback_output();

    let host = ScriptHost::new(state).expect("ScriptHost init");
    host.eval_script("api-smoke.js", LINUX_API_SMOKE_JS)
        .expect("api-smoke.js should succeed");
    assert!(host.eval_bool("Boolean(globalThis.__SMOKE_OK)").unwrap());
}

#[test]
fn real_phoenix_bundle_loads_and_tiles_windows_in_rquickjs() {
    let bundle_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join(".phoenix.js");
    let code = fs::read_to_string(&bundle_path)
        .expect(".phoenix.js must exist at repo root (run npm run build)");

    let dir = tempdir().unwrap();
    let storage = StorageService::open(dir.path().join("storage.json"));
    let state = Rc::new(RefCell::new(HostState::new(storage, false)));
    {
        let mut st = state.borrow_mut();
        st.ensure_fallback_output();
        let mut w1 = DesiredWindowState::new(101, Rect::new(0.0, 0.0, 800.0, 600.0));
        w1.app_id = "org.codeberg.dnkl.foot".to_string();
        w1.title = "foot".to_string();
        let mut w2 = DesiredWindowState::new(102, Rect::new(100.0, 100.0, 800.0, 600.0));
        w2.app_id = "org.mozilla.firefox".to_string();
        w2.title = "Mozilla Firefox".to_string();
        st.desired.add_window(w1);
        st.desired.add_window(w2);
        st.desired.focus_window(101);
    }

    let host = ScriptHost::new(state.clone()).expect("ScriptHost init");
    host.eval_script(".phoenix.js", &code)
        .expect(".phoenix.js must evaluate cleanly in rquickjs");

    // Verify keybindings & events were registered by .phoenix.js
    let (key_count, event_count, timer_ids) = {
        let st = state.borrow();
        let tids: Vec<(u32, bool)> = st
            .timers
            .values()
            .map(|t| (t.id, t.repeating))
            .collect();
        (st.keys.bindings().len(), st.events.len(), tids)
    };
    assert!(
        key_count > 30,
        "expected >30 keybindings registered by .phoenix.js, got {key_count}"
    );
    assert!(
        event_count >= 5,
        "expected >=5 event handlers registered by .phoenix.js, got {event_count}"
    );

    // Fire the deferred startup sync timer so syncExistingWindows() tiles our 2 mock windows!
    for (tid, rep) in timer_ids {
        host.dispatch_timer(tid, rep)
            .expect("startup timer should execute without error");
    }

    // Both windows should now have been tiled by .phoenix.js onto the 1920x1080 screen!
    let st = state.borrow();
    let w1 = &st.desired.windows[&101];
    let w2 = &st.desired.windows[&102];
    assert!(w1.frame_assigned, "w1 should be tiled by .phoenix.js");
    assert!(w2.frame_assigned, "w2 should be tiled by .phoenix.js");
    assert!(w1.frame.width > 500.0 && w1.frame.height > 500.0);
    assert!(w2.frame.width > 500.0 && w2.frame.height > 500.0);
}

#[test]
fn fakenotion_hud_snapshot_and_renderer_work_end_to_end() {
    let bundle_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join(".phoenix.js");
    let code = fs::read_to_string(&bundle_path)
        .expect(".phoenix.js must exist at repo root (run npm run build)");

    let dir = tempdir().unwrap();
    let mut storage = StorageService::open(dir.path().join("storage.json"));
    storage
        .set_json(
            "hlwm_user_prefs_v1",
            r#"{"fakeNotionWM":true,"desktopBg":true,"showFrameTabBars":false}"#,
        )
        .unwrap();
    let state = Rc::new(RefCell::new(HostState::new(storage, false)));
    {
        let mut st = state.borrow_mut();
        st.ensure_fallback_output();
        let mut w1 = DesiredWindowState::new(101, Rect::new(0.0, 0.0, 800.0, 600.0));
        w1.app_id = "org.codeberg.dnkl.foot".to_string();
        w1.title = "foot".to_string();
        let mut w2 = DesiredWindowState::new(102, Rect::new(0.0, 0.0, 800.0, 600.0));
        w2.app_id = "org.mozilla.firefox".to_string();
        w2.title = "Firefox".to_string();
        st.desired.add_window(w1);
        st.desired.add_window(w2);
        st.desired.focus_window(102);
    }

    let host = ScriptHost::new(state.clone()).expect("ScriptHost init");
    host.eval_script(".phoenix.js", &code)
        .expect(".phoenix.js must load cleanly with fakeNotionWM enabled");

    let timer_ids: Vec<(u32, bool)> = state
        .borrow()
        .timers
        .values()
        .map(|t| (t.id, t.repeating))
        .collect();
    for (tid, rep) in timer_ids {
        host.dispatch_timer(tid, rep)
            .expect("startup timer should execute without error");
    }

    let (raw_hud, w1_frame, w2_frame) = {
        let st = state.borrow();
        (
            st.live_hud_json.clone(),
            st.desired.windows[&101].frame,
            st.desired.windows[&102].frame,
        )
    };
    assert!(!raw_hud.is_empty(), "live_hud_json should be published");

    let snap: LiveHudSnapshot =
        serde_json::from_str(&raw_hud).expect("live_hud_json must deserialize");
    assert!(snap.is_notion(), "mode must be 'notion'");
    assert_eq!(snap.effective_tab_bar_height(), 20.0);
    assert_eq!(snap.frames.len(), 2);
    assert_eq!(snap.frames[0].tabs.len(), 2);
    assert_eq!(snap.frames[0].tagged_tabs, vec![false, false]);
    assert!(snap.frames[1].tabs.is_empty());

    // Verify tagging updates frames_render_key and renders without panic
    let key_before = snap.frames_render_key();
    let mut tagged_snap = snap.clone();
    tagged_snap.frames[0].tagged_tabs = vec![true, false];
    assert_ne!(key_before, tagged_snap.frames_render_key());

    // Active window should be inset below 20px Notion tab strip and above 18px bottom bar
    assert!(w1_frame.y >= 20.0 || w2_frame.y >= 20.0);
    let visible_frame = if w2_frame.x >= 0.0 { w2_frame } else { w1_frame };
    assert!(visible_frame.y >= 20.0);
    assert!(visible_frame.y + visible_frame.height <= 1080.0 - 18.0);

    let mut renderer = TopBarRenderer::new();
    let (bw, bh, bg_bytes) = renderer
        .render_bg_frames_argb8888(1920, 1080, 1.5, Some(&tagged_snap))
        .expect("Notion bg should render");
    assert_eq!(bw, 2880);
    assert_eq!(bh, 1620);
    assert_eq!(bg_bytes.len(), (bw * bh * 4) as usize);

    let (tw, th, bar_bytes) = renderer
        .render_argb8888(1920, 1.5, Some(&snap))
        .expect("Notion bottom bar should render");
    assert_eq!(tw, 2880);
    assert_eq!(th, 27);
    assert_eq!(bar_bytes.len(), (tw * th * 4) as usize);
}
