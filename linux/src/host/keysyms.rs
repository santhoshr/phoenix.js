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

/// Convert XKB `mods_depressed` bitmask from `wl_keyboard::Event::Modifiers`
/// into `river_seat_v1.modifiers` (`MOD_SHIFT | MOD_CTRL | MOD_ALT | MOD_SUPER`).
/// Standard XKB modifier indices: Shift=0 (1), Lock=1 (2), Ctrl=2 (4), Mod1/Alt=3 (8), Mod4/Super=6 (64).
pub fn xkb_mods_to_river_mods(mods_depressed: u32) -> u32 {
    let mut out = MOD_NONE;
    if mods_depressed & 1 != 0 {
        out |= MOD_SHIFT;
    }
    if mods_depressed & 4 != 0 {
        out |= MOD_CTRL;
    }
    if mods_depressed & 8 != 0 {
        out |= MOD_ALT;
    }
    if mods_depressed & 64 != 0 {
        out |= MOD_SUPER;
    }
    out
}

/// Translate a Linux evdev keycode (from `wl_keyboard::Event::Key`) + Shift state
/// into `(base_keysym, optional_text_char)` for input modal keybinding matching
/// and single-line text entry.
pub fn evdev_keycode_to_keysym_and_char(keycode: u32, shift: bool) -> (u32, Option<char>) {
    // Non-printable / navigation / function keys
    let special = match keycode {
        1 => Some(Keysym::Escape),
        14 => Some(Keysym::BackSpace),
        15 => Some(Keysym::Tab),
        28 => Some(Keysym::Return),
        96 => Some(Keysym::KP_Enter),
        102 => Some(Keysym::Home),
        103 => Some(Keysym::Up),
        104 => Some(Keysym::Page_Up),
        105 => Some(Keysym::Left),
        106 => Some(Keysym::Right),
        107 => Some(Keysym::End),
        108 => Some(Keysym::Down),
        109 => Some(Keysym::Page_Down),
        110 => Some(Keysym::Insert),
        111 => Some(Keysym::Delete),
        59 => Some(Keysym::F1),
        60 => Some(Keysym::F2),
        61 => Some(Keysym::F3),
        62 => Some(Keysym::F4),
        63 => Some(Keysym::F5),
        64 => Some(Keysym::F6),
        65 => Some(Keysym::F7),
        66 => Some(Keysym::F8),
        67 => Some(Keysym::F9),
        68 => Some(Keysym::F10),
        87 => Some(Keysym::F11),
        88 => Some(Keysym::F12),
        _ => None,
    };
    if let Some(sym) = special {
        return (sym.raw(), None);
    }

    // Printable US-QWERTY keys: (unshifted_char, shifted_char)
    let pair: Option<(char, char)> = match keycode {
        2 => Some(('1', '!')),
        3 => Some(('2', '@')),
        4 => Some(('3', '#')),
        5 => Some(('4', '$')),
        6 => Some(('5', '%')),
        7 => Some(('6', '^')),
        8 => Some(('7', '&')),
        9 => Some(('8', '*')),
        10 => Some(('9', '(')),
        11 => Some(('0', ')')),
        12 => Some(('-', '_')),
        13 => Some(('=', '+')),
        16 => Some(('q', 'Q')),
        17 => Some(('w', 'W')),
        18 => Some(('e', 'E')),
        19 => Some(('r', 'R')),
        20 => Some(('t', 'T')),
        21 => Some(('y', 'Y')),
        22 => Some(('u', 'U')),
        23 => Some(('i', 'I')),
        24 => Some(('o', 'O')),
        25 => Some(('p', 'P')),
        26 => Some(('[', '{')),
        27 => Some((']', '}')),
        30 => Some(('a', 'A')),
        31 => Some(('s', 'S')),
        32 => Some(('d', 'D')),
        33 => Some(('f', 'F')),
        34 => Some(('g', 'G')),
        35 => Some(('h', 'H')),
        36 => Some(('j', 'J')),
        37 => Some(('k', 'K')),
        38 => Some(('l', 'L')),
        39 => Some((';', ':')),
        40 => Some(('\'', '"')),
        41 => Some(('`', '~')),
        43 => Some(('\\', '|')),
        44 => Some(('z', 'Z')),
        45 => Some(('x', 'X')),
        46 => Some(('c', 'C')),
        47 => Some(('v', 'V')),
        48 => Some(('b', 'B')),
        49 => Some(('n', 'N')),
        50 => Some(('m', 'M')),
        51 => Some((',', '<')),
        52 => Some(('.', '>')),
        53 => Some(('/', '?')),
        57 => Some((' ', ' ')),
        _ => None,
    };

    if let Some((base, shifted)) = pair {
        // Base keysym matches River's xkb binding convention (lowercase base + Shift bit)
        let base_sym = parse_phoenix_key(&base.to_string()).unwrap_or(0);
        let ch = if shift { shifted } else { base };
        return (base_sym, Some(ch));
    }

    (0, None)
}
