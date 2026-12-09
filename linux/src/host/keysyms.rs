//! Phoenix key name & modifier string translation to `xkbcommon` keysyms
//! and `river_seat_v1.modifiers` bitmasks.

use xkeysym::Keysym;

/// Bitmask matching `river_seat_v1.modifiers` in `river-window-management-v1.xml`.
pub const MOD_NONE: u32 = 0;
pub const MOD_SHIFT: u32 = 1;
pub const MOD_CTRL: u32 = 4;
pub const MOD_ALT: u32 = 8; // Mod1
pub const MOD_SUPER: u32 = 64; // Mod4

/// Parse a comma-separated (or slice) list of Phoenix modifier names into
/// `river_seat_v1.modifiers` bitmask.
pub fn parse_modifiers_csv(mods_csv: &str) -> Result<u32, String> {
    let mut mask = MOD_NONE;
    for raw in mods_csv.split(',') {
        let m = raw.trim().to_ascii_lowercase();
        if m.is_empty() {
            continue;
        }
        match m.as_str() {
            "shift" => mask |= MOD_SHIFT,
            "ctrl" | "control" => mask |= MOD_CTRL,
            "alt" | "option" | "mod1" => mask |= MOD_ALT,
            "cmd" | "command" | "super" | "meta" | "mod4" => mask |= MOD_SUPER,
            other => return Err(format!("unknown modifier: {other}")),
        }
    }
    Ok(mask)
}

/// Translate a Phoenix key name (e.g. `"h"`, `"return"`, `"keypadEnter"`, `"delete"`,
/// `"f1"`, `"/"`, `"pageUp"`) into an `xkb_keysym_t` (`u32`).
///
/// Single ASCII letters `'a'..'z'` are always mapped to lowercase base keysyms
/// (`XKB_KEY_a..XKB_KEY_z`) even when `Shift` is in modifiers, because River's
/// `river_xkb_bindings_v1` matches base keysym + modifier bitmask.
pub fn parse_phoenix_key(name: &str) -> Option<u32> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Single ASCII character fast-path (always lowercase for letters).
    if trimmed.len() == 1 {
        let ch = trimmed.chars().next()?;
        let sym = match ch {
            'a'..='z' => Keysym::from_char(ch),
            'A'..='Z' => Keysym::from_char(ch.to_ascii_lowercase()),
            '0'..='9' => Keysym::from_char(ch),
            '/' => Keysym::slash,
            '\\' => Keysym::backslash,
            '-' => Keysym::minus,
            '=' => Keysym::equal,
            '[' => Keysym::bracketleft,
            ']' => Keysym::bracketright,
            ';' => Keysym::semicolon,
            '\'' => Keysym::apostrophe,
            ',' => Keysym::comma,
            '.' => Keysym::period,
            '`' => Keysym::grave,
            ' ' => Keysym::space,
            _ => Keysym::from_char(ch),
        };
        return if sym == Keysym::NoSymbol {
            None
        } else {
            Some(sym.raw())
        };
    }

    let lower = trimmed.to_ascii_lowercase();
    let sym = match lower.as_str() {
        "return" | "enter" => Keysym::Return,
        "keypadenter" | "kp_enter" => Keysym::KP_Enter,
        "escape" | "esc" => Keysym::Escape,
        "tab" => Keysym::Tab,
        "space" => Keysym::space,
        // On macOS Phoenix, `delete` is Backspace and `forwardDelete` is Delete.
        "delete" | "backspace" => Keysym::BackSpace,
        "forwarddelete" => Keysym::Delete,
        "left" => Keysym::Left,
        "right" => Keysym::Right,
        "up" => Keysym::Up,
        "down" => Keysym::Down,
        "home" => Keysym::Home,
        "end" => Keysym::End,
        "pageup" => Keysym::Page_Up,
        "pagedown" => Keysym::Page_Down,
        "insert" | "help" => Keysym::Insert,
        "slash" => Keysym::slash,
        "backslash" => Keysym::backslash,
        "minus" => Keysym::minus,
        "equal" | "equals" => Keysym::equal,
        "period" => Keysym::period,
        "comma" => Keysym::comma,
        "semicolon" => Keysym::semicolon,
        "quote" | "apostrophe" => Keysym::apostrophe,
        "grave" | "backtick" => Keysym::grave,
        "leftbracket" => Keysym::bracketleft,
        "rightbracket" => Keysym::bracketright,
        "f1" => Keysym::F1,
        "f2" => Keysym::F2,
        "f3" => Keysym::F3,
        "f4" => Keysym::F4,
        "f5" => Keysym::F5,
        "f6" => Keysym::F6,
        "f7" => Keysym::F7,
        "f8" => Keysym::F8,
        "f9" => Keysym::F9,
        "f10" => Keysym::F10,
        "f11" => Keysym::F11,
        "f12" => Keysym::F12,
        "f13" => Keysym::F13,
        "f14" => Keysym::F14,
        "f15" => Keysym::F15,
        "f16" => Keysym::F16,
        "f17" => Keysym::F17,
        "f18" => Keysym::F18,
        "f19" => Keysym::F19,
        "f20" => Keysym::F20,
        "f21" => Keysym::F21,
        "f22" => Keysym::F22,
        "f23" => Keysym::F23,
        "f24" => Keysym::F24,
        "keypad0" => Keysym::KP_0,
        "keypad1" => Keysym::KP_1,
        "keypad2" => Keysym::KP_2,
        "keypad3" => Keysym::KP_3,
        "keypad4" => Keysym::KP_4,
        "keypad5" => Keysym::KP_5,
        "keypad6" => Keysym::KP_6,
        "keypad7" => Keysym::KP_7,
        "keypad8" => Keysym::KP_8,
        "keypad9" => Keysym::KP_9,
        "keypadplus" => Keysym::KP_Add,
        "keypadminus" => Keysym::KP_Subtract,
        "keypadmultiply" => Keysym::KP_Multiply,
        "keypaddivide" => Keysym::KP_Divide,
        "keypaddecimal" => Keysym::KP_Decimal,
        "keypadequals" => Keysym::KP_Equal,
        "keypadclear" => Keysym::Clear,
        _ => Keysym::NoSymbol,
    };

    if sym == Keysym::NoSymbol {
        None
    } else {
        Some(sym.raw())
    }
}
