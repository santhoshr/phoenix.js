use phoenix_river::host::coords::{Rect, cocoa_to_flipped, flipped_to_cocoa};
use phoenix_river::host::desired::{DesiredState, DesiredWindowState};
use phoenix_river::host::keysyms::{
    MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_SUPER, parse_modifiers_csv, parse_phoenix_key,
};
use phoenix_river::host::storage::StorageService;
use phoenix_river::ui::input_box::InputBox;
use phoenix_river::wayland::apps::{parse_desktop_exec, short_app_name};
use phoenix_river::wayland::bindings::KeyService;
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
    ib.insert_str("hello");
    ib.move_left();
    ib.insert_char('!');
    assert_eq!(ib.text(), "hell!o");
    ib.backspace();
    assert_eq!(ib.text(), "hello");
}
