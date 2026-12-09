//! Application identity (`app_id` grouping), freedesktop `.desktop` discovery,
//! and detached process spawning (`setsid`).

use std::fs;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Debug, Clone)]
pub struct DesktopEntry {
    pub file_stem: String,
    pub name: String,
    pub exec: String,
    pub startup_wm_class: Option<String>,
}

/// Derive a short display name from a Wayland `app_id` (e.g. `org.mozilla.firefox` -> `firefox`).
pub fn short_app_name(app_id: &str) -> String {
    let trimmed = app_id.trim();
    if trimmed.is_empty() {
        return "unknown".to_string();
    }
    trimmed
        .rsplit('.')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(trimmed)
        .to_string()
}

/// Strip freedesktop `%f %u %F %U %i %c %k` field codes from a `.desktop` `Exec=` line.
pub fn parse_desktop_exec(exec_line: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut cur = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut chars = exec_line.chars().peekable();

    while let Some(ch) = chars.next() {
        match ch {
            '\\' if !in_single => {
                if let Some(next) = chars.next() {
                    cur.push(next);
                }
            }
            '\'' if !in_double => in_single = !in_single,
            '"' if !in_single => in_double = !in_double,
            c if c.is_whitespace() && !in_single && !in_double => {
                if !cur.is_empty() {
                    args.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        args.push(cur);
    }

    args.into_iter()
        .filter(|tok| {
            !matches!(
                tok.as_str(),
                "%f" | "%F" | "%u" | "%U" | "%d" | "%D" | "%n" | "%N" | "%i" | "%c" | "%k" | "%v" | "%m"
            )
        })
        .collect()
}

/// Search `$XDG_DATA_HOME/applications` and `$XDG_DATA_DIRS/*/applications` for a
/// matching `.desktop` file.
pub fn find_desktop_entry(query: &str) -> Option<DesktopEntry> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return None;
    }

    let mut dirs = Vec::new();
    if let Ok(xdg_home) = std::env::var("XDG_DATA_HOME")
        && !xdg_home.trim().is_empty()
    {
        dirs.push(PathBuf::from(xdg_home).join("applications"));
    } else if let Ok(home) = std::env::var("HOME")
        && !home.trim().is_empty()
    {
        dirs.push(PathBuf::from(home).join(".local/share/applications"));
    }

    let data_dirs = std::env::var("XDG_DATA_DIRS")
        .unwrap_or_else(|_| "/usr/local/share:/usr/share".to_string());
    for d in data_dirs.split(':').filter(|s| !s.is_empty()) {
        dirs.push(PathBuf::from(d).join("applications"));
    }

    for dir in dirs {
        let Ok(rd) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in rd.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("desktop") {
                continue;
            }
            if let Some(de) = parse_desktop_file(&path) {
                let stem_match = de.file_stem.to_ascii_lowercase() == q;
                let name_match = de.name.to_ascii_lowercase() == q;
                let wm_match = de
                    .startup_wm_class
                    .as_deref()
                    .map(|s| s.to_ascii_lowercase() == q)
                    .unwrap_or(false);
                let exec_match = parse_desktop_exec(&de.exec)
                    .first()
                    .and_then(|p| Path::new(p).file_name())
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_ascii_lowercase() == q)
                    .unwrap_or(false);
                if stem_match || name_match || wm_match || exec_match {
                    return Some(de);
                }
            }
        }
    }
    None
}

fn parse_desktop_file(path: &Path) -> Option<DesktopEntry> {
    let raw = fs::read_to_string(path).ok()?;
    let mut in_main = false;
    let mut name = None;
    let mut exec = None;
    let mut wm_class = None;
    let mut hidden = false;
    let mut no_display = false;

    for line in raw.lines() {
        let l = line.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        if l.starts_with('[') && l.ends_with(']') {
            in_main = l == "[Desktop Entry]";
            continue;
        }
        if !in_main {
            continue;
        }
        if let Some((k, v)) = l.split_once('=') {
            match k.trim() {
                "Name" if name.is_none() => name = Some(v.trim().to_string()),
                "Exec" if exec.is_none() => exec = Some(v.trim().to_string()),
                "StartupWMClass" => wm_class = Some(v.trim().to_string()),
                "Hidden" => hidden = v.trim().eq_ignore_ascii_case("true"),
                "NoDisplay" => no_display = v.trim().eq_ignore_ascii_case("true"),
                _ => {}
            }
        }
    }

    if hidden || no_display {
        return None;
    }

    let file_stem = path.file_stem()?.to_string_lossy().to_string();
    Some(DesktopEntry {
        file_stem,
        name: name?,
        exec: exec?,
        startup_wm_class: wm_class,
    })
}

/// Launch an application by `.desktop` entry or `$PATH` executable in a detached session (`setsid`).
/// Returns the expected `app_id` string if spawn succeeded.
pub fn launch_app(query: &str) -> Option<(String, u32)> {
    let (argv, expected_id) = if let Some(de) = find_desktop_entry(query) {
        let argv = parse_desktop_exec(&de.exec);
        if argv.is_empty() {
            return None;
        }
        let id = de.startup_wm_class.unwrap_or(de.file_stem);
        (argv, id)
    } else {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return None;
        }
        (vec![trimmed.to_string()], trimmed.to_string())
    };

    let mut cmd = Command::new(&argv[0]);
    if argv.len() > 1 {
        cmd.args(&argv[1..]);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    // SAFETY: setsid() is async-signal-safe.
    unsafe {
        cmd.pre_exec(|| {
            if libc_setsid() < 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }

    match cmd.spawn() {
        Ok(child) => Some((expected_id, child.id())),
        Err(_) => None,
    }
}

unsafe extern "C" {
    #[link_name = "setsid"]
    fn libc_setsid() -> i32;
}
