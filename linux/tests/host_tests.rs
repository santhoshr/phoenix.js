use phoenix_river::host::coords::{Rect, cocoa_to_flipped, flipped_to_cocoa};
use phoenix_river::host::desired::{DesiredState, DesiredWindowState};
use phoenix_river::host::keysyms::{
    MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_SUPER, evdev_keycode_to_keysym_and_char, parse_modifiers_csv,
    parse_phoenix_key, xkb_mods_to_river_mods,
};
use phoenix_river::host::storage::StorageService;
use phoenix_river::ui::input_box::InputBox;
use phoenix_river::ui::modal::ModalService;
use phoenix_river::ui::shm::create_shm_file_with_bytes;
use phoenix_river::wayland::apps::{parse_desktop_exec, short_app_name};
use phoenix_river::wayland::bindings::KeyService;
use std::io::{Read, Seek, SeekFrom};
use std::time::{Duration, Instant};
use tempfile::tempdir;

#[test]
fn coords_roundtrip_cocoa_and_flipped() {
    let primary_h = 1080.0;
    let r = Rect::new(100.0, 40.0, 800.0, 600.0);
    let cocoa = flipped_to_cocoa(r, primary_h);
    assert_eq!(cocoa, Rect::new(100.0, 440.0, 800.0, 600.0));
    let back = cocoa_to_flipped(cocoa, primary_h);
    assert_eq!(back, r);
}

#[test]
fn keysym_mapping_and_modifiers() {
    // Lowercase base keysym even for uppercase input
    assert_eq!(parse_phoenix_key("h"), parse_phoenix_key("H"));
    assert_eq!(parse_phoenix_key("return"), Some(xkeysym::Keysym::Return.raw()));
    assert_eq!(
        parse_phoenix_key("keypadEnter"),
        Some(xkeysym::Keysym::KP_Enter.raw())
    );
    assert_eq!(
        parse_phoenix_key("delete"),
        Some(xkeysym::Keysym::BackSpace.raw())
    );
    assert_eq!(
        parse_phoenix_key("forwardDelete"),
        Some(xkeysym::Keysym::Delete.raw())
    );
    assert_eq!(parse_phoenix_key("/"), Some(xkeysym::Keysym::slash.raw()));
    assert_eq!(parse_phoenix_key("nonexistent_key_xyz"), None);

    let mask = parse_modifiers_csv("ctrl, alt, shift, cmd").unwrap();
    assert_eq!(mask, MOD_CTRL | MOD_ALT | MOD_SHIFT | MOD_SUPER);
}

#[test]
fn storage_atomic_roundtrip() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("storage.json");
    {
        let mut st = StorageService::open(path.clone());
        st.set_json("prefs", r#"{"gap":8,"hud":true}"#).unwrap();
        assert_eq!(st.get_json("prefs").unwrap(), r#"{"gap":8,"hud":true}"#);
    }
    let mut reopened = StorageService::open(path);
    assert_eq!(
        reopened.get_json("prefs").unwrap(),
        r#"{"gap":8,"hud":true}"#
    );
    reopened.remove("prefs").unwrap();
    assert!(reopened.get_json("prefs").is_none());
}

#[test]
fn desired_state_parking_is_not_minimization() {
    let mut ds = DesiredState::new();
    ds.add_window(DesiredWindowState::new(
        1,
        Rect::new(0.0, 0.0, 960.0, 1080.0),
    ));

    // Park off-screen (like workspace switch)
    ds.set_window_top_left(1, -25000.0, -25000.0);
    let w = &ds.windows[&1];
    assert!(w.parked);
    assert!(!w.minimized);
    assert!(w.should_hide_in_river());
    assert!(w.is_visible_phoenix());
    assert_eq!(w.frame.x, -25000.0);

    // Unpark back on-screen
    ds.set_window_frame(1, Rect::new(10.0, 20.0, 900.0, 1000.0));
    let w = &ds.windows[&1];
    assert!(!w.parked);
    assert!(!w.should_hide_in_river());
    assert_eq!(w.frame, Rect::new(10.0, 20.0, 900.0, 1000.0));

    // Minimize hides AND marks is_visible_phoenix() == false
    ds.minimize_window(1);
    let w = &ds.windows[&1];
    assert!(w.minimized);
    assert!(w.should_hide_in_river());
    assert!(!w.is_visible_phoenix());
}

#[test]
fn key_service_dedupes_serial_and_tracks_removed() {
    let mut ks = KeyService::new();
    let id = ks.register("escape", "");
    assert!(id > 0);
    assert_eq!(
        ks.match_modal_key(xkeysym::Keysym::Escape.raw(), 0, 42),
        Some(id)
    );
    // Same serial must not fire twice
    assert_eq!(
        ks.match_modal_key(xkeysym::Keysym::Escape.raw(), 0, 42),
        None
    );
    // Next serial fires cleanly
    assert_eq!(
        ks.match_modal_key(xkeysym::Keysym::Escape.raw(), 0, 43),
        Some(id)
    );
    ks.unregister(id);
    assert_eq!(ks.take_removed(), vec![id]);
}

#[test]
fn desktop_exec_and_input_box() {
    assert_eq!(short_app_name("org.mozilla.firefox"), "firefox");
    assert_eq!(
        parse_desktop_exec("firefox --new-window %u"),
        vec!["firefox", "--new-window"]
    );

    let mut ib = InputBox::new();
    ib.insert_str("hello world");
    ib.move_left(false);
    ib.insert_char('!');
    assert_eq!(ib.text(), "hello worl!d");
    ib.backspace();
    assert_eq!(ib.text(), "hello world");

    // Selection + replace-on-type + Home/End + word jump
    ib.move_home(true);
    assert_eq!(ib.selected_text(), Some("hello worl"));
    ib.select_all();
    assert_eq!(ib.selected_text(), Some("hello world"));
    ib.insert_str("pad 24");
    assert_eq!(ib.text(), "pad 24");
    ib.move_word_left(true);
    assert_eq!(ib.selected_text(), Some("24"));
    ib.delete_selection();
    assert_eq!(ib.text(), "pad ");
}

#[test]
fn evdev_translation_and_xkb_mods() {
    assert_eq!(
        evdev_keycode_to_keysym_and_char(1, false),
        (xkeysym::Keysym::Escape.raw(), None)
    );
    assert_eq!(
        evdev_keycode_to_keysym_and_char(28, false),
        (xkeysym::Keysym::Return.raw(), None)
    );
    assert_eq!(
        evdev_keycode_to_keysym_and_char(96, false),
        (xkeysym::Keysym::KP_Enter.raw(), None)
    );
    // Shift+A keeps base lowercase keysym for River binding match, emits 'A' text char
    assert_eq!(
        evdev_keycode_to_keysym_and_char(30, true),
        (xkeysym::Keysym::a.raw(), Some('A'))
    );
    assert_eq!(
        evdev_keycode_to_keysym_and_char(53, true),
        (xkeysym::Keysym::slash.raw(), Some('?'))
    );
    assert_eq!(
        xkb_mods_to_river_mods(1 | 4 | 8 | 64),
        MOD_SHIFT | MOD_CTRL | MOD_ALT | MOD_SUPER
    );
}

#[test]
fn modal_argb8888_render_expiry_and_shm() {
    let mut ms = ModalService::new();
    let id = ms.create();
    {
        let m = ms.get_mut(id).unwrap();
        m.text = "herbstluftwm loaded".to_string();
        m.duration = 0.05;
        m.mark_shown();
    }
    let (w, h, bytes) = ms.render_argb8888(id, 1.0).expect("render_argb8888");
    assert!(w >= 48 && h >= 20);
    assert_eq!(bytes.len(), (w * h * 4) as usize);
    // Verify opaque/translucent background rendered (non-zero alpha)
    assert!(bytes.iter().skip(3).step_by(4).any(|&a| a > 0));

    // Verify anonymous shm file helper writes & reads back exact bytes
    let mut f = create_shm_file_with_bytes(&bytes[..64]).expect("shm file");
    f.seek(SeekFrom::Start(0)).unwrap();
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).unwrap();
    assert_eq!(buf, &bytes[..64]);

    // Verify timed toast expiry
    let expired = ms.expire_due(Instant::now() + Duration::from_secs(1));
    assert_eq!(expired, vec![id]);
    assert!(ms.get(id).is_none());
}

#[test]
fn hlwm_title_bars_render_and_hit_test() {
    use phoenix_river::ui::desktop_bg::{HudHitSurface, HudHitTarget, LiveHudSnapshot, TopBarRenderer};

    let json = r#"{
        "screen": "DP-1",
        "mode": "hlwm",
        "tabBarHeight": 20,
        "titleWhen": "always",
        "gap": 8,
        "frames": [
            {
                "id": "F0", "x": 0.0, "y": 0.0, "w": 0.5, "h": 1.0,
                "active": true, "count": 2, "activeTab": 0, "tabs": ["top-term", "bot-term"]
            },
            {
                "id": "F1", "x": 0.5, "y": 0.0, "w": 0.5, "h": 1.0,
                "active": false, "count": 2, "activeTab": 0, "tabs": ["docs", "chat"]
            }
        ],
        "titleBars": [
            {
                "frameId": "F0", "x": 0.0, "y": 0.0, "w": 0.5, "h": 0.05,
                "tileX": 0.0, "tileY": 0.0, "tileW": 0.5, "tileH": 0.49,
                "active": true, "activeTab": 0, "tabIndices": [0], "tabs": ["top-term"]
            },
            {
                "frameId": "F0", "x": 0.0, "y": 0.51, "w": 0.5, "h": 0.05,
                "tileX": 0.0, "tileY": 0.51, "tileW": 0.5, "tileH": 0.49,
                "active": false, "activeTab": 0, "tabIndices": [1], "tabs": ["bot-term"]
            },
            {
                "frameId": "F1", "x": 0.5, "y": 0.0, "w": 0.5, "h": 0.05,
                "tileX": 0.5, "tileY": 0.0, "tileW": 0.5, "tileH": 1.0,
                "active": false, "activeTab": 0, "tabIndices": [0, 1], "tabs": ["docs", "chat"]
            }
        ]
    }"#;

    let snap: LiveHudSnapshot = serde_json::from_str(json).expect("deserialize LiveHudSnapshot");
    assert!(!snap.is_notion());
    assert_eq!(snap.title_bars.len(), 3);
    assert!(snap.frames_render_key().contains("tb:F0:"));

    let mut renderer = TopBarRenderer::new();
    let (w, h, bytes) = renderer
        .render_bg_frames_argb8888(800, 400, 1.0, Some(&snap))
        .expect("render hlwm bg with title bars");
    assert_eq!((w, h), (800, 400));
    assert_eq!(bytes.len(), (800 * 400 * 4) as usize);

    // Hit-test top vs bottom stacked tile title bars in F0
    let hit_top = renderer.hit_test(HudHitSurface::Bg, 100.0, 10.0).expect("hit F0 top");
    assert_eq!(
        hit_top.target,
        HudHitTarget::Tab {
            layer: "tile",
            frame_id: Some("F0".to_string()),
            window_hash: None,
            tab_index: 0,
        }
    );
    let hit_bot = renderer.hit_test(HudHitSurface::Bg, 100.0, 210.0).expect("hit F0 bot");
    assert_eq!(
        hit_bot.target,
        HudHitTarget::Tab {
            layer: "tile",
            frame_id: Some("F0".to_string()),
            window_hash: None,
            tab_index: 1,
        }
    );

    // Hit-test left vs right tab in F1 tabbed_max bar
    let hit_tab0 = renderer.hit_test(HudHitSurface::Bg, 500.0, 10.0).expect("hit F1 tab 0");
    assert_eq!(
        hit_tab0.target,
        HudHitTarget::Tab {
            layer: "tile",
            frame_id: Some("F1".to_string()),
            window_hash: None,
            tab_index: 0,
        }
    );
    let hit_tab1 = renderer.hit_test(HudHitSurface::Bg, 700.0, 10.0).expect("hit F1 tab 1");
    assert_eq!(
        hit_tab1.target,
        HudHitTarget::Tab {
            layer: "tile",
            frame_id: Some("F1".to_string()),
            window_hash: None,
            tab_index: 1,
        }
    );
}
