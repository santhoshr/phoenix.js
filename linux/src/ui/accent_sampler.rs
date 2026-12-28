//! Native Linux accent, wallpaper, and window color sampler for dynamic themes.
//!
//! Uses the same deterministic 24-hue-bucket weighted histogram + 3-bucket circular
//! smoothing + 8-step quantization algorithm as `mac/phoenix-hlwm-bg/AccentSampler.swift`.

use image::imageops::FilterType;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub fn run_cli(args: &[String]) -> i32 {
    let mode = args
        .first()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_else(|| "auto".to_string());
    let rect_str = args.get(1).map(|s| s.as_str()).unwrap_or("");

    let is_dark = detect_is_dark();
    let pol = if is_dark { "dark" } else { "light" };
    let sys = detect_system_accent();

    let sampled = match mode.as_str() {
        "accent" => Some(sys.clone()),
        "wallpaper" | "auto" => sample_wallpaper_hex().or_else(|| Some(sys.clone())),
        "window" => sample_window_hex(rect_str).or_else(|| Some(sys.clone())),
        _ => sample_wallpaper_hex().or_else(|| Some(sys.clone())),
    };

    println!("{} {}", sampled.unwrap_or(sys), pol);
    0
}

fn format_hex(r: f64, g: f64, b: f64) -> String {
    let ri = (r * 255.0).round().clamp(0.0, 255.0) as u8;
    let gi = (g * 255.0).round().clamp(0.0, 255.0) as u8;
    let bi = (b * 255.0).round().clamp(0.0, 255.0) as u8;
    format!("#{ri:02x}{gi:02x}{bi:02x}")
}

fn quantize_channel(v: f64) -> f64 {
    let q = ((v.clamp(0.0, 1.0) * 255.0) / 8.0).round() * 8.0;
    q.min(255.0) / 255.0
}

/// Deterministic 24-hue-bucket dominant accent extractor matching macOS `AccentSampler.swift`.
pub fn analyze_rgb_bytes(rgb: &[u8]) -> Option<String> {
    let pixel_count = rgb.len() / 3;
    if pixel_count == 0 {
        return None;
    }

    const BUCKETS: usize = 24;
    let mut b_weight = [0.0f64; BUCKETS];
    let mut b_r = [0.0f64; BUCKETS];
    let mut b_g = [0.0f64; BUCKETS];
    let mut b_b = [0.0f64; BUCKETS];

    let mut sum_r = 0.0f64;
    let mut sum_g = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut count = 0usize;
    let mut non_black = 0usize;

    for chunk in rgb.chunks_exact(3) {
        let r = chunk[0] as f64 / 255.0;
        let g = chunk[1] as f64 / 255.0;
        let b = chunk[2] as f64 / 255.0;

        if r > 0.02 || g > 0.02 || b > 0.02 {
            non_black += 1;
        }

        let mx = r.max(g).max(b);
        let mn = r.min(g).min(b);
        let d = mx - mn;
        let l = (mx + mn) * 0.5;
        let sat = if d == 0.0 {
            0.0
        } else if l > 0.5 {
            d / (2.0 - mx - mn)
        } else {
            d / (mx + mn)
        };

        sum_r += r;
        sum_g += g;
        sum_b += b;
        count += 1;

        if sat >= 0.14 && (0.10..=0.90).contains(&l) {
            let mut hue = 0.0;
            if d > 0.0 {
                if (mx - r).abs() < f64::EPSILON {
                    hue = ((g - b) / d) + if g < b { 6.0 } else { 0.0 };
                } else if (mx - g).abs() < f64::EPSILON {
                    hue = ((b - r) / d) + 2.0;
                } else {
                    hue = ((r - g) / d) + 4.0;
                }
                hue /= 6.0;
            }
            let idx = ((hue * BUCKETS as f64).floor() as isize).rem_euclid(BUCKETS as isize) as usize;
            let lum_weight = (1.0 - (l - 0.5).abs() * 1.6).max(0.05);
            let w = sat * sat * lum_weight;
            b_weight[idx] += w;
            b_r[idx] += r * w;
            b_g[idx] += g * w;
            b_b[idx] += b * w;
        }
    }

    if count == 0 || non_black == 0 {
        return None;
    }

    let mut best_idx: Option<usize> = None;
    let mut best_smooth_w = 0.0f64;
    for i in 0..BUCKETS {
        let prev = (i + BUCKETS - 1) % BUCKETS;
        let next = (i + 1) % BUCKETS;
        let sw = b_weight[i] + 0.35 * (b_weight[prev] + b_weight[next]);
        if sw > best_smooth_w {
            best_smooth_w = sw;
            best_idx = Some(i);
        }
    }

    let min_chromatic_mass = (count as f64 * 0.008).max(0.25);
    if let Some(bi) = best_idx
        && b_weight[bi] >= min_chromatic_mass
    {
        let prev = (bi + BUCKETS - 1) % BUCKETS;
        let next = (bi + 1) % BUCKETS;
        let tw = b_weight[bi] + 0.35 * (b_weight[prev] + b_weight[next]);
        let tr = (b_r[bi] + 0.35 * (b_r[prev] + b_r[next])) / tw;
        let tg = (b_g[bi] + 0.35 * (b_g[prev] + b_g[next])) / tw;
        let tb = (b_b[bi] + 0.35 * (b_b[prev] + b_b[next])) / tw;
        return Some(format_hex(
            quantize_channel(tr),
            quantize_channel(tg),
            quantize_channel(tb),
        ));
    }

    let avg_r = sum_r / count as f64;
    let avg_g = sum_g / count as f64;
    let avg_b = sum_b / count as f64;
    Some(format_hex(
        quantize_channel(avg_r),
        quantize_channel(avg_g),
        quantize_channel(avg_b),
    ))
}

fn cmd_stdout(prog: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(prog)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).to_string())
}

fn detect_is_dark() -> bool {
    if let Some(cs) = cmd_stdout("gsettings", &["get", "org.gnome.desktop.interface", "color-scheme"]) {
        let low = cs.to_ascii_lowercase();
        if low.contains("dark") {
            return true;
        }
        if low.contains("light") || low.contains("default") {
            return false;
        }
    }
    if let Some(cs) = cmd_stdout("dconf", &["read", "/org/gnome/desktop/interface/color-scheme"]) {
        let low = cs.to_ascii_lowercase();
        if low.contains("dark") {
            return true;
        }
        if low.contains("light") {
            return false;
        }
    }
    if let Some(out) = cmd_stdout(
        "dbus-send",
        &[
            "--session",
            "--print-reply",
            "--dest=org.freedesktop.portal.Desktop",
            "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.Settings.Read",
            "string:org.freedesktop.appearance",
            "string:color-scheme",
        ],
    ) {
        if out.contains("uint32 1") {
            return true;
        }
        if out.contains("uint32 2") {
            return false;
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        for rel in [".config/gtk-4.0/settings.ini", ".config/gtk-3.0/settings.ini"] {
            if let Ok(text) = fs::read_to_string(Path::new(&home).join(rel)) {
                let low = text.to_ascii_lowercase();
                if low.contains("gtk-application-prefer-dark-theme=1")
                    || low.contains("gtk-application-prefer-dark-theme=true")
                {
                    return true;
                }
                for line in low.lines() {
                    if let Some(val) = line.trim().strip_prefix("gtk-theme-name=") {
                        if val.contains("dark") {
                            return true;
                        }
                    }
                }
            }
        }
    }
    true
}

fn normalize_hex_str(raw: &str) -> Option<String> {
    let s = raw.trim().trim_start_matches('#');
    if s.len() != 6 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(format!("#{}", s.to_ascii_lowercase()))
}

fn gnome_named_accent(name: &str) -> Option<&'static str> {
    match name.trim().trim_matches('\'').trim_matches('"').to_ascii_lowercase().as_str() {
        "blue" => Some("#3584e4"),
        "teal" => Some("#2190a4"),
        "green" => Some("#3a944a"),
        "yellow" => Some("#c88800"),
        "orange" => Some("#ed5b00"),
        "red" => Some("#e62d42"),
        "pink" => Some("#d56199"),
        "purple" => Some("#9141ac"),
        "slate" => Some("#6f8396"),
        _ => None,
    }
}

fn detect_system_accent() -> String {
    // 1. Explicit user override (useful on minimal Wayland compositors like River/Sway)
    if let Ok(env_ac) = std::env::var("PHOENIX_ACCENT") {
        if let Some(h) = normalize_hex_str(&env_ac) {
            return h;
        }
        if let Some(h) = gnome_named_accent(&env_ac) {
            return h.to_string();
        }
    }

    // 2. XDG Desktop Portal (org.freedesktop.appearance accent-color -> (ddd))
    if let Some(out) = cmd_stdout(
        "dbus-send",
        &[
            "--session",
            "--print-reply",
            "--dest=org.freedesktop.portal.Desktop",
            "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.Settings.Read",
            "string:org.freedesktop.appearance",
            "string:accent-color",
        ],
    ) {
        let mut vals = Vec::new();
        for line in out.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("double ") {
                if let Ok(v) = rest.trim().parse::<f64>() {
                    if (0.0..=1.0).contains(&v) {
                        vals.push(v);
                    }
                }
            }
        }
        if vals.len() >= 3 {
            return format_hex(vals[0], vals[1], vals[2]);
        }
    }

    // 3. GNOME 47+ / GTK accent-color via gsettings or dconf
    if let Some(ac) = cmd_stdout("gsettings", &["get", "org.gnome.desktop.interface", "accent-color"]) {
        if let Some(h) = gnome_named_accent(&ac) {
            return h.to_string();
        }
    }
    if let Some(ac) = cmd_stdout("dconf", &["read", "/org/gnome/desktop/interface/accent-color"]) {
        if let Some(h) = gnome_named_accent(&ac) {
            return h.to_string();
        }
    }

    if let Ok(home) = std::env::var("HOME") {
        // 4. KDE Plasma kdeglobals (AccentColor=R,G,B)
        if let Ok(text) = fs::read_to_string(Path::new(&home).join(".config/kdeglobals")) {
            for line in text.lines() {
                if let Some(val) = line.trim().strip_prefix("AccentColor=") {
                    let nums: Vec<u8> = val
                        .split(',')
                        .filter_map(|p| p.trim().parse::<u8>().ok())
                        .collect();
                    if nums.len() == 3 {
                        return format!("#{:02x}{:02x}{:02x}", nums[0], nums[1], nums[2]);
                    }
                }
            }
        }

        // 5. GTK4 / GTK3 custom gtk.css (@define-color accent_bg_color #rrggbb;)
        for rel in [".config/gtk-4.0/gtk.css", ".config/gtk-3.0/gtk.css"] {
            if let Ok(text) = fs::read_to_string(Path::new(&home).join(rel)) {
                for key in ["accent_bg_color", "accent_color"] {
                    for line in text.lines() {
                        let t = line.trim();
                        if t.starts_with("@define-color") && t.contains(key) {
                            if let Some(hash_pos) = t.find('#') {
                                let cand = &t[hash_pos..];
                                let hex_part: String = cand
                                    .chars()
                                    .take(7)
                                    .collect();
                                if let Some(h) = normalize_hex_str(&hex_part) {
                                    return h;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Adwaita blue fallback
    "#3584e4".to_string()
}

fn percent_decode_path(raw: &str) -> String {
    let s = raw.trim().trim_matches('\'').trim_matches('"');
    let s = s.strip_prefix("file://").unwrap_or(s);
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn existing_file(p: &str) -> Option<PathBuf> {
    let decoded = percent_decode_path(p);
    if decoded.is_empty() {
        return None;
    }
    let pb = PathBuf::from(decoded);
    if pb.is_file() { Some(pb) } else { None }
}

fn find_proc_wallpaper() -> Option<PathBuf> {
    let entries = fs::read_dir("/proc").ok()?;
    // Prefer newest matching PID so restarting swaybg/wbg picks the active one
    let mut matches: Vec<(u32, PathBuf)> = Vec::new();

    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(pid_str) = name.to_str() else {
            continue;
        };
        let Ok(pid) = pid_str.parse::<u32>() else {
            continue;
        };
        let Ok(raw) = fs::read(entry.path().join("cmdline")) else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        let args: Vec<String> = raw
            .split(|&b| b == 0)
            .filter(|s| !s.is_empty())
            .map(|s| String::from_utf8_lossy(s).to_string())
            .collect();
        let Some(exe) = args.first() else {
            continue;
        };
        let base = Path::new(exe)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(exe.as_str());

        if base == "swaybg" || base.contains("swaybg") {
            let mut i = 1;
            while i < args.len() {
                if (args[i] == "-i" || args[i] == "--image") && i + 1 < args.len() {
                    if let Some(pb) = existing_file(&args[i + 1]) {
                        matches.push((pid, pb));
                        break;
                    }
                    i += 2;
                    continue;
                }
                if let Some(val) = args[i].strip_prefix("--image=") {
                    if let Some(pb) = existing_file(val) {
                        matches.push((pid, pb));
                        break;
                    }
                }
                i += 1;
            }
        } else if base == "wbg" {
            for arg in args.iter().skip(1) {
                if !arg.starts_with('-') {
                    if let Some(pb) = existing_file(arg) {
                        matches.push((pid, pb));
                        break;
                    }
                }
            }
        }
    }

    matches.sort_by_key(|(pid, _)| *pid);
    matches.pop().map(|(_, p)| p)
}

fn find_wallpaper_path() -> Option<PathBuf> {
    // 1. Explicit env var
    if let Ok(wp) = std::env::var("PHOENIX_WALLPAPER") {
        if let Some(pb) = existing_file(&wp) {
            return Some(pb);
        }
    }

    // 2. Running swaybg / wbg processes
    if let Some(pb) = find_proc_wallpaper() {
        return Some(pb);
    }

    // 3. swww / awww daemon
    for prog in ["swww", "awww"] {
        if let Some(out) = cmd_stdout(prog, &["query"]) {
            for line in out.lines() {
                if let Some(idx) = line.find("image: ") {
                    let cand = line[idx + 7..].trim();
                    if let Some(pb) = existing_file(cand) {
                        return Some(pb);
                    }
                }
            }
        }
    }

    // 4. hyprpaper
    if let Some(out) = cmd_stdout("hyprctl", &["hyprpaper", "listactive"]) {
        for line in out.lines() {
            if let Some((_, rhs)) = line.split_once('=') {
                if let Some(pb) = existing_file(rhs) {
                    return Some(pb);
                }
            }
        }
    }

    // 5. GNOME gsettings / dconf
    let is_dark = detect_is_dark();
    let keys = if is_dark {
        ["picture-uri-dark", "picture-uri"]
    } else {
        ["picture-uri", "picture-uri-dark"]
    };
    for key in keys {
        if let Some(out) = cmd_stdout("gsettings", &["get", "org.gnome.desktop.background", key]) {
            if let Some(pb) = existing_file(&out) {
                return Some(pb);
            }
        }
        let dconf_key = format!("/org/gnome/desktop/background/{key}");
        if let Some(out) = cmd_stdout("dconf", &["read", &dconf_key]) {
            if let Some(pb) = existing_file(&out) {
                return Some(pb);
            }
        }
    }

    if let Ok(home) = std::env::var("HOME") {
        // 6. ~/.fehbg
        if let Ok(text) = fs::read_to_string(Path::new(&home).join(".fehbg")) {
            for part in text.split('\'') {
                if part.starts_with('/') {
                    if let Some(pb) = existing_file(part) {
                        return Some(pb);
                    }
                }
            }
        }

        // 7. nitrogen
        if let Ok(text) = fs::read_to_string(Path::new(&home).join(".config/nitrogen/bg-saved.cfg")) {
            for line in text.lines() {
                if let Some(val) = line.trim().strip_prefix("file=") {
                    if let Some(pb) = existing_file(val) {
                        return Some(pb);
                    }
                }
            }
        }

        // 8. KDE Plasma
        if let Ok(text) = fs::read_to_string(
            Path::new(&home).join(".config/plasma-org.kde.plasma.desktop-appletsrc"),
        ) {
            for line in text.lines() {
                if let Some(val) = line.trim().strip_prefix("Image=") {
                    if let Some(pb) = existing_file(val) {
                        return Some(pb);
                    }
                }
            }
        }
    }

    None
}

fn sample_wallpaper_hex() -> Option<String> {
    let path = find_wallpaper_path()?;
    let img = image::open(&path).ok()?;
    let small = img.resize_exact(24, 24, FilterType::Triangle).to_rgb8();
    analyze_rgb_bytes(small.as_raw())
}

fn parse_ppm_p6(data: &[u8]) -> Option<(usize, usize, &[u8])> {
    if data.len() < 9 || &data[0..2] != b"P6" {
        return None;
    }
    let mut i = 2usize;
    let mut tokens: Vec<usize> = Vec::with_capacity(3);

    while tokens.len() < 3 && i < data.len() {
        while i < data.len() && data[i].is_ascii_whitespace() {
            i += 1;
        }
        if i < data.len() && data[i] == b'#' {
            while i < data.len() && data[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        let start = i;
        while i < data.len() && !data[i].is_ascii_whitespace() && data[i] != b'#' {
            i += 1;
        }
        if i == start {
            return None;
        }
        let val = std::str::from_utf8(&data[start..i]).ok()?.parse::<usize>().ok()?;
        tokens.push(val);
    }

    if tokens.len() != 3 || tokens[0] == 0 || tokens[1] == 0 || tokens[2] != 255 {
        return None;
    }
    // Exactly one single whitespace byte separates maxval from raw pixel bytes in PPM P6
    if i >= data.len() || !data[i].is_ascii_whitespace() {
        return None;
    }
    i += 1;
    let w = tokens[0];
    let h = tokens[1];
    let need = w.checked_mul(h)?.checked_mul(3)?;
    if data.len() < i + need {
        return None;
    }
    Some((w, h, &data[i..i + need]))
}

/// Box-downsamples an RGB buffer to `tw x th` for noise-resistant deterministic analysis.
fn downsample_rgb_box(w: usize, h: usize, raw: &[u8], tw: usize, th: usize) -> Vec<u8> {
    let mut out = vec![0u8; tw * th * 3];
    for ty in 0..th {
        let y0 = (ty * h) / th;
        let y1 = (((ty + 1) * h) / th).max(y0 + 1).min(h);
        for tx in 0..tw {
            let x0 = (tx * w) / tw;
            let x1 = (((tx + 1) * w) / tw).max(x0 + 1).min(w);
            let mut sr = 0u64;
            let mut sg = 0u64;
            let mut sb = 0u64;
            let mut cnt = 0u64;
            let sy = ((y1 - y0) / 8).max(1);
            let sx = ((x1 - x0) / 8).max(1);
            let mut y = y0;
            while y < y1 {
                let row = y * w * 3;
                let mut x = x0;
                while x < x1 {
                    let idx = row + x * 3;
                    sr += raw[idx] as u64;
                    sg += raw[idx + 1] as u64;
                    sb += raw[idx + 2] as u64;
                    cnt += 1;
                    x += sx;
                }
                y += sy;
            }
            let dst = (ty * tw + tx) * 3;
            if cnt > 0 {
                out[dst] = (sr / cnt) as u8;
                out[dst + 1] = (sg / cnt) as u8;
                out[dst + 2] = (sb / cnt) as u8;
            }
        }
    }
    out
}

fn sample_window_hex(rect_str: &str) -> Option<String> {
    let nums: Vec<f64> = rect_str
        .split(',')
        .filter_map(|p| p.trim().parse::<f64>().ok())
        .collect();
    if nums.len() != 4 || nums[2] < 16.0 || nums[3] < 16.0 {
        return None;
    }
    let (rx, ry, rw, rh) = (nums[0], nums[1], nums[2], nums[3]);

    // Inset crop matching macOS AccentSampler (skips titlebar/borders/edges)
    let cx = (rx + (rw * 0.10).min(12.0)).max(0.0).round() as i32;
    let cy = (ry + (rh * 0.20).min(28.0)).max(0.0).round() as i32;
    let cw = (rw - (rw * 0.20).min(24.0)).max(16.0).round() as i32;
    let ch = (rh - (rh * 0.25).min(40.0)).clamp(24.0, 180.0).round() as i32;

    let geom = format!("{cx},{cy} {cw}x{ch}");
    let ppm = Command::new("grim")
        .args(["-g", &geom, "-t", "ppm", "-"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success() && !o.stdout.is_empty())
        .map(|o| o.stdout)
        .or_else(|| {
            let crop = format!("{cw}x{ch}+{cx}+{cy}");
            Command::new("import")
                .args(["-window", "root", "-crop", &crop, "ppm:-"])
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output()
                .ok()
                .filter(|o| o.status.success() && !o.stdout.is_empty())
                .map(|o| o.stdout)
        })?;

    let (w, h, raw) = parse_ppm_p6(&ppm)?;
    let small = downsample_rgb_box(w, h, raw, 24, 16);
    analyze_rgb_bytes(&small)
}
