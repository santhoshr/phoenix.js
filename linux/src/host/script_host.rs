//! QuickJS (`rquickjs`) script host implementing the Phoenix JS global API.

use crate::host::coords::{Rect, flipped_to_cocoa};
use crate::host::desired::{DesiredState, OutputState};
use crate::host::storage::StorageService;
use crate::ui::modal::ModalService;
use crate::wayland::apps::{launch_app, short_app_name};
use crate::wayland::bindings::KeyService;
use rquickjs::{Context, Function, Runtime};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::process::{Command, Stdio};
use std::rc::Rc;
use std::sync::mpsc;

const BOOTSTRAP_JS: &str = include_str!("phoenix_bootstrap.js");

#[derive(Debug, Clone)]
pub struct TimerSpec {
    pub id: u32,
    pub interval_secs: f64,
    pub repeating: bool,
}

#[derive(Debug, Clone)]
pub struct TaskCompletion {
    pub id: u32,
    pub output: String,
    pub error: String,
    pub status: i32,
}

pub struct HostState {
    pub desired: DesiredState,
    pub storage: StorageService,
    pub keys: KeyService,
    pub modals: ModalService,
    pub timers: BTreeMap<u32, TimerSpec>,
    pub new_timers: Vec<TimerSpec>,
    pub cancelled_timers: Vec<u32>,
    pub events: BTreeMap<u32, String>,
    pub spawned_pids: BTreeMap<String, u32>,
    pub reload_requested: bool,
    pub quit_requested: bool,
    pub debug: bool,
    pub live_hud_json: String,
    pub logs: Vec<String>,
    pub notifications: Vec<String>,
    next_timer_id: u32,
    next_event_id: u32,
    next_task_id: u32,
    task_tx: mpsc::Sender<TaskCompletion>,
    pub task_rx: mpsc::Receiver<TaskCompletion>,
}

impl HostState {
    pub fn new(storage: StorageService, debug: bool) -> Self {
        let (task_tx, task_rx) = mpsc::channel();
        Self {
            desired: DesiredState::new(),
            storage,
            keys: KeyService::new(),
            modals: ModalService::new(),
            timers: BTreeMap::new(),
            new_timers: Vec::new(),
            cancelled_timers: Vec::new(),
            events: BTreeMap::new(),
            spawned_pids: BTreeMap::new(),
            reload_requested: false,
            quit_requested: false,
            debug,
            live_hud_json: String::new(),
            logs: Vec::new(),
            notifications: Vec::new(),
            next_timer_id: 1,
            next_event_id: 1,
            next_task_id: 1,
            task_tx,
            task_rx,
        }
    }

    /// Ensure at least one synthetic screen exists (used in headless tests / before outputs arrive).
    pub fn ensure_fallback_output(&mut self) {
        if self.desired.outputs.is_empty() {
            let r = Rect::new(0.0, 0.0, 1920.0, 1080.0);
            self.desired.outputs.push(OutputState {
                id: 1,
                name: "VIRTUAL-1".to_string(),
                bounds: r,
                work_area: r,
            });
        }
    }

    pub fn reset_for_reload(&mut self) {
        self.keys.clear_all();
        self.modals.clear_all();
        self.cancelled_timers.extend(self.timers.keys().copied());
        self.timers.clear();
        self.new_timers.clear();
        self.events.clear();
        self.live_hud_json.clear();
        self.reload_requested = false;
    }

    fn all_app_ids(&self) -> Vec<String> {
        let mut set = BTreeSet::new();
        for w in self.desired.windows.values() {
            if !w.app_id.is_empty() {
                set.insert(w.app_id.clone());
            }
        }
        set.into_iter().collect()
    }

    fn find_app_id(&self, query: &str) -> Option<String> {
        let q = query.trim();
        if q.eq_ignore_ascii_case("phoenix-river") {
            return Some("phoenix-river".to_string());
        }
        let q_lower = q.to_ascii_lowercase();
        for w in self.desired.windows.values() {
            if w.app_id.to_ascii_lowercase() == q_lower
                || short_app_name(&w.app_id).to_ascii_lowercase() == q_lower
            {
                return Some(w.app_id.clone());
            }
        }
        None
    }

    fn spawn_task(&mut self, path: String, args: Vec<String>) -> u32 {
        let id = self.next_task_id;
        self.next_task_id += 1;
        let tx = self.task_tx.clone();
        std::thread::spawn(move || {
            let result = Command::new(&path)
                .args(&args)
                .stdin(Stdio::null())
                .output();
            let completion = match result {
                Ok(out) => TaskCompletion {
                    id,
                    output: String::from_utf8_lossy(&out.stdout).to_string(),
                    error: String::from_utf8_lossy(&out.stderr).to_string(),
                    status: out.status.code().unwrap_or(-1),
                },
                Err(e) => TaskCompletion {
                    id,
                    output: String::new(),
                    error: e.to_string(),
                    status: 127,
                },
            };
            let _ = tx.send(completion);
        });
        id
    }
}

pub struct ScriptHost {
    _runtime: Runtime,
    context: Context,
    pub state: Rc<RefCell<HostState>>,
}

impl ScriptHost {
    pub fn new(state: Rc<RefCell<HostState>>) -> Result<Self, String> {
        let runtime = Runtime::new().map_err(|e| format!("rquickjs runtime init failed: {e}"))?;
        let context =
            Context::full(&runtime).map_err(|e| format!("rquickjs context init failed: {e}"))?;

        let host = Self {
            _runtime: runtime,
            context,
            state,
        };
        host.install_bindings()?;
        host.eval_script("phoenix-bootstrap.js", BOOTSTRAP_JS)?;
        Ok(host)
    }

    pub fn eval_script(&self, name: &str, code: &str) -> Result<(), String> {
        self.context.with(|ctx| {
            ctx.eval::<(), _>(code).map_err(|e| {
                let detail = ctx
                    .catch()
                    .into_exception()
                    .map(|ex| {
                        format!(
                            "{}: {} \n{}",
                            name,
                            ex.message().unwrap_or_default(),
                            ex.stack().unwrap_or_default()
                        )
                    })
                    .unwrap_or_else(|| format!("{name}: {e}"));
                detail
            })
        })
    }

    pub fn eval_bool(&self, expr: &str) -> Result<bool, String> {
        self.context
            .with(|ctx| ctx.eval::<bool, _>(expr).map_err(|e| e.to_string()))
    }

    pub fn dispatch_timer(&self, id: u32, repeating: bool) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_timer")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((id, repeating)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_key(&self, id: u32, repeated: bool) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_key")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((id, repeated)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_window_event(&self, name: &str, win_id: u32) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_event")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((name, win_id)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_app_event(&self, name: &str, app_id: &str) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_event")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((name, app_id)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_unit_event(&self, name: &str) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_event")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((name, 0u32)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_task(&self, c: &TaskCompletion) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_task")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((c.id, c.output.as_str(), c.error.as_str(), c.status))
                .map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_modal_change(&self, id: u32, value: &str) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_modal_change")
                .map_err(|e| e.to_string())?;
            f.call::<_, ()>((id, value)).map_err(|e| e.to_string())
        })
    }

    pub fn dispatch_modal_commit(
        &self,
        id: u32,
        value: &str,
        action: Option<&str>,
    ) -> Result<(), String> {
        self.context.with(|ctx| {
            let f: Function = ctx
                .globals()
                .get("__phoenix_dispatch_modal_commit")
                .map_err(|e| e.to_string())?;
            match action {
                Some(a) => f.call::<_, ()>((id, value, a)).map_err(|e| e.to_string()),
                None => f.call::<_, ()>((id, value)).map_err(|e| e.to_string()),
            }
        })
    }

    fn install_bindings(&self) -> Result<(), String> {
        self.context.with(|ctx| {
            let g = ctx.globals();

            macro_rules! bind {
                ($name:expr, $closure:expr) => {{
                    let func = Function::new(ctx.clone(), $closure)
                        .map_err(|e| format!("bind {} failed: {e}", $name))?;
                    g.set($name, func)
                        .map_err(|e| format!("set {} failed: {e}", $name))?;
                }};
            }

            // --- Phoenix.* ---
            let s = self.state.clone();
            bind!("__phoenix_log", move |msg: String| {
                let mut st = s.borrow_mut();
                if st.debug {
                    eprintln!("[phoenix-river] {msg}");
                }
                st.logs.push(msg);
            });

            let s = self.state.clone();
            bind!("__phoenix_notify", move |msg: String| {
                s.borrow_mut().notifications.push(msg.clone());
                let _ = Command::new("notify-send")
                    .args(["phoenix-river", &msg])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn();
            });

            let s = self.state.clone();
            bind!("__phoenix_reload", move || {
                s.borrow_mut().reload_requested = true;
            });

            let s = self.state.clone();
            bind!("__phoenix_quit", move || {
                s.borrow_mut().quit_requested = true;
            });

            bind!("__phoenix_set_open_at_login", move |_enabled: bool| {});

            bind!("__phoenix_copy", move |text: String| {
                if let Ok(mut child) = Command::new("wl-copy")
                    .stdin(Stdio::piped())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    && let Some(mut stdin) = child.stdin.take()
                {
                    use std::io::Write;
                    let _ = stdin.write_all(text.as_bytes());
                }
            });

            bind!("__phoenix_sleep_displays", move || {
                let _ = Command::new("wlopm")
                    .args(["--off", "*"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn();
            });

            let s = self.state.clone();
            bind!("__phoenix_publish_hud", move |raw: String| {
                {
                    let mut st = s.borrow_mut();
                    if st.live_hud_json != raw {
                        st.live_hud_json = raw.clone();
                        st.desired.dirty = true;
                    }
                }
                // Mirror to RAM-backed $XDG_RUNTIME_DIR tmpfs (zero SSD writes) for external CLI tools
                if let Ok(rt) = std::env::var("XDG_RUNTIME_DIR")
                    && !rt.trim().is_empty()
                {
                    let p = std::path::PathBuf::from(rt).join("phoenix-river-hud.json");
                    if raw.is_empty() {
                        let _ = std::fs::remove_file(&p);
                    } else {
                        let tmp = p.with_extension("json.tmp");
                        if std::fs::write(&tmp, &raw).is_ok() {
                            let _ = std::fs::rename(&tmp, &p);
                        }
                    }
                }
            });

            // --- Storage.* ---
            let s = self.state.clone();
            bind!("__storage_get", move |key: String| -> Option<String> {
                s.borrow().storage.get_json(&key)
            });

            let s = self.state.clone();
            bind!("__storage_set", move |key: String, raw: String| {
                let _ = s.borrow_mut().storage.set_json(&key, &raw);
            });

            let s = self.state.clone();
            bind!("__storage_remove", move |key: String| {
                let _ = s.borrow_mut().storage.remove(&key);
            });

            // --- Timer.* ---
            let s = self.state.clone();
            bind!(
                "__timer_schedule",
                move |interval: f64, repeating: bool| -> u32 {
                    let mut st = s.borrow_mut();
                    let id = st.next_timer_id;
                    st.next_timer_id += 1;
                    let spec = TimerSpec {
                        id,
                        interval_secs: interval.max(0.001),
                        repeating,
                    };
                    st.timers.insert(id, spec.clone());
                    st.new_timers.push(spec);
                    id
                }
            );

            let s = self.state.clone();
            bind!("__timer_cancel", move |id: u32| {
                let mut st = s.borrow_mut();
                if st.timers.remove(&id).is_some() {
                    st.cancelled_timers.push(id);
                }
            });

            // --- Task.* ---
            let s = self.state.clone();
            bind!("__task_run", move |path: String, args_json: String| -> u32 {
                let args: Vec<String> = serde_json::from_str(&args_json).unwrap_or_default();
                s.borrow_mut().spawn_task(path, args)
            });

            // --- Key.* ---
            let s = self.state.clone();
            bind!("__key_register", move |key: String, mods: String| -> u32 {
                let mut st = s.borrow_mut();
                let id = st.keys.register(&key, &mods);
                if id > 0 {
                    st.desired.dirty = true;
                }
                id
            });

            let s = self.state.clone();
            bind!("__key_enable", move |id: u32| -> bool {
                let mut st = s.borrow_mut();
                let ok = st.keys.enable(id);
                if ok {
                    st.desired.dirty = true;
                }
                ok
            });

            let s = self.state.clone();
            bind!("__key_disable", move |id: u32| -> bool {
                let mut st = s.borrow_mut();
                let ok = st.keys.disable(id);
                if ok {
                    st.desired.dirty = true;
                }
                ok
            });

            let s = self.state.clone();
            bind!("__key_is_enabled", move |id: u32| -> bool {
                s.borrow().keys.is_enabled(id)
            });

            let s = self.state.clone();
            bind!("__key_unregister", move |id: u32| {
                let mut st = s.borrow_mut();
                st.keys.unregister(id);
                st.desired.dirty = true;
            });

            // --- Event.* ---
            let s = self.state.clone();
            bind!("__event_on", move |name: String| -> u32 {
                let mut st = s.borrow_mut();
                let id = st.next_event_id;
                st.next_event_id += 1;
                st.events.insert(id, name);
                id
            });

            let s = self.state.clone();
            bind!("__event_off", move |id: u32| {
                s.borrow_mut().events.remove(&id);
            });

            // --- Screen.* / Coords ---
            let s = self.state.clone();
            bind!("__desktop_all_screens", move || -> String {
                let st = s.borrow();
                let list: Vec<serde_json::Value> = st
                    .desired
                    .outputs
                    .iter()
                    .map(|o| {
                        serde_json::json!({
                            "name": o.name,
                            "bounds": o.bounds,
                            "work_area": o.work_area,
                        })
                    })
                    .collect();
                serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string())
            });

            let s = self.state.clone();
            bind!("__desktop_main_screen", move || -> String {
                let st = s.borrow();
                match st.desired.main_output() {
                    Some(o) => serde_json::json!({
                        "name": o.name,
                        "bounds": o.bounds,
                        "work_area": o.work_area,
                    })
                    .to_string(),
                    None => String::new(),
                }
            });

            let s = self.state.clone();
            bind!(
                "__desktop_to_cocoa_rect",
                move |x: f64, y: f64, w: f64, h: f64| -> String {
                    let ph = s.borrow().desired.primary_height();
                    let r = flipped_to_cocoa(Rect::new(x, y, w, h), ph);
                    serde_json::to_string(&r).unwrap_or_default()
                }
            );

            let s = self.state.clone();
            bind!(
                "__desktop_screen_windows",
                move |screen_name: String, visible_only: bool| -> String {
                    let st = s.borrow();
                    let ids: Vec<u32> = st
                        .desired
                        .windows
                        .values()
                        .filter(|w| {
                            if visible_only && !w.is_visible_phoenix() {
                                return false;
                            }
                            st.desired
                                .output_for_window(w.id)
                                .map(|o| o.name == screen_name)
                                .unwrap_or(false)
                        })
                        .map(|w| w.id)
                        .collect();
                    serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_string())
                }
            );

            // --- App.* ---
            let s = self.state.clone();
            bind!("__desktop_all_apps", move || -> String {
                let ids = s.borrow().all_app_ids();
                serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_string())
            });

            let s = self.state.clone();
            bind!("__desktop_find_app", move |name: String| -> String {
                s.borrow().find_app_id(&name).unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__desktop_focused_app", move || -> String {
                let st = s.borrow();
                st.desired
                    .focused_window
                    .and_then(|id| st.desired.windows.get(&id))
                    .map(|w| w.app_id.clone())
                    .unwrap_or_default()
            });

            let s = self.state.clone();
            bind!(
                "__desktop_launch_app",
                move |name: String, _focus: bool| -> String {
                    if let Some((expected_id, pid)) = launch_app(&name) {
                        s.borrow_mut().spawned_pids.insert(expected_id.clone(), pid);
                        expected_id
                    } else {
                        String::new()
                    }
                }
            );

            let s = self.state.clone();
            bind!("__desktop_app_pid", move |app_id: String| -> u32 {
                let st = s.borrow();
                if let Some(pid) = st.spawned_pids.get(&app_id) {
                    return *pid;
                }
                st.desired
                    .windows
                    .values()
                    .find(|w| w.app_id == app_id && w.unreliable_pid > 0)
                    .map(|w| w.unreliable_pid)
                    .unwrap_or(0)
            });

            bind!("__desktop_app_name", move |app_id: String| -> String {
                short_app_name(&app_id)
            });

            bind!("__desktop_app_bundle_id", move |app_id: String| -> String {
                app_id
            });

            let s = self.state.clone();
            bind!("__desktop_app_is_active", move |app_id: String| -> bool {
                let st = s.borrow();
                st.desired
                    .focused_window
                    .and_then(|id| st.desired.windows.get(&id))
                    .map(|w| w.app_id == app_id)
                    .unwrap_or(false)
            });

            let s = self.state.clone();
            bind!("__desktop_app_is_hidden", move |app_id: String| -> bool {
                let st = s.borrow();
                let mut any = false;
                for w in st.desired.windows.values().filter(|w| w.app_id == app_id) {
                    any = true;
                    if !w.minimized {
                        return false;
                    }
                }
                any
            });

            let s = self.state.clone();
            bind!(
                "__desktop_app_is_terminated",
                move |app_id: String| -> bool {
                    if app_id == "phoenix-river" {
                        return false;
                    }
                    let st = s.borrow();
                    !st.desired.windows.values().any(|w| w.app_id == app_id)
                }
            );

            let s = self.state.clone();
            bind!(
                "__desktop_app_windows",
                move |app_id: String, visible_only: bool| -> String {
                    let st = s.borrow();
                    let ids: Vec<u32> = st
                        .desired
                        .windows
                        .values()
                        .filter(|w| w.app_id == app_id && (!visible_only || w.is_visible_phoenix()))
                        .map(|w| w.id)
                        .collect();
                    serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_string())
                }
            );

            let s = self.state.clone();
            bind!("__desktop_app_activate", move |app_id: String| -> bool {
                let mut st = s.borrow_mut();
                let target = st
                    .desired
                    .mru
                    .iter()
                    .copied()
                    .find(|id| {
                        st.desired
                            .windows
                            .get(id)
                            .map(|w| w.app_id == app_id)
                            .unwrap_or(false)
                    })
                    .or_else(|| {
                        st.desired
                            .windows
                            .values()
                            .find(|w| w.app_id == app_id)
                            .map(|w| w.id)
                    });
                if let Some(id) = target {
                    st.desired.focus_window(id)
                } else {
                    false
                }
            });

            let s = self.state.clone();
            bind!("__desktop_app_show", move |app_id: String| -> bool {
                let mut st = s.borrow_mut();
                let mut changed = false;
                for w in st.desired.windows.values_mut() {
                    if w.app_id == app_id {
                        w.minimized = false;
                        changed = true;
                    }
                }
                if changed {
                    st.desired.dirty = true;
                }
                changed
            });

            let s = self.state.clone();
            bind!("__desktop_app_hide", move |app_id: String| -> bool {
                let mut st = s.borrow_mut();
                let mut changed = false;
                for w in st.desired.windows.values_mut() {
                    if w.app_id == app_id {
                        w.minimized = true;
                        changed = true;
                    }
                }
                if changed {
                    st.desired.dirty = true;
                }
                changed
            });

            let s = self.state.clone();
            bind!(
                "__desktop_app_terminate",
                move |app_id: String, force: bool| -> bool {
                    let mut st = s.borrow_mut();
                    let ids: Vec<u32> = st
                        .desired
                        .windows
                        .values()
                        .filter(|w| w.app_id == app_id)
                        .map(|w| w.id)
                        .collect();
                    if force && let Some(&pid) = st.spawned_pids.get(&app_id) {
                        let _ = Command::new("kill").args(["-9", &pid.to_string()]).spawn();
                        return true;
                    }
                    let mut any = false;
                    for id in ids {
                        any |= st.desired.close_window(id);
                    }
                    any
                }
            );

            // --- Window.* ---
            let s = self.state.clone();
            bind!("__desktop_all_windows", move |visible_only: bool| -> String {
                let st = s.borrow();
                let ids: Vec<u32> = st
                    .desired
                    .windows
                    .values()
                    .filter(|w| !visible_only || w.is_visible_phoenix())
                    .map(|w| w.id)
                    .collect();
                serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_string())
            });

            let s = self.state.clone();
            bind!("__desktop_recent_windows", move || -> String {
                let st = s.borrow();
                let ids: Vec<u32> = st
                    .desired
                    .mru
                    .iter()
                    .copied()
                    .filter(|id| {
                        st.desired
                            .windows
                            .get(id)
                            .map(|w| w.is_visible_phoenix())
                            .unwrap_or(false)
                    })
                    .collect();
                serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_string())
            });

            let s = self.state.clone();
            bind!("__desktop_focused_window", move || -> u32 {
                s.borrow().desired.focused_window.unwrap_or(0)
            });

            let s = self.state.clone();
            bind!("__desktop_window_title", move |id: u32| -> String {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.title.clone())
                    .unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__desktop_window_class", move |id: u32| -> String {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.app_id.clone())
                    .unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__desktop_window_app", move |id: u32| -> String {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.app_id.clone())
                    .unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__desktop_window_screen", move |id: u32| -> String {
                let st = s.borrow();
                match st.desired.output_for_window(id) {
                    Some(o) => serde_json::json!({
                        "name": o.name,
                        "bounds": o.bounds,
                        "work_area": o.work_area,
                    })
                    .to_string(),
                    None => String::new(),
                }
            });

            let s = self.state.clone();
            bind!("__desktop_window_frame", move |id: u32| -> String {
                let st = s.borrow();
                let r = st
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.frame)
                    .unwrap_or_default();
                serde_json::to_string(&r).unwrap_or_default()
            });

            let s = self.state.clone();
            bind!(
                "__desktop_set_window_frame",
                move |id: u32, x: f64, y: f64, w: f64, h: f64| -> bool {
                    s.borrow_mut()
                        .desired
                        .set_window_frame(id, Rect::new(x, y, w, h))
                }
            );

            let s = self.state.clone();
            bind!(
                "__desktop_set_window_top_left",
                move |id: u32, x: f64, y: f64| -> bool {
                    s.borrow_mut().desired.set_window_top_left(id, x, y)
                }
            );

            let s = self.state.clone();
            bind!(
                "__desktop_set_window_size",
                move |id: u32, w: f64, h: f64| -> bool {
                    s.borrow_mut().desired.set_window_size(id, w, h)
                }
            );

            let s = self.state.clone();
            bind!("__desktop_window_is_normal", move |id: u32| -> bool {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.is_normal())
                    .unwrap_or(false)
            });

            let s = self.state.clone();
            bind!("__desktop_window_is_visible", move |id: u32| -> bool {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.is_visible_phoenix())
                    .unwrap_or(false)
            });

            let s = self.state.clone();
            bind!("__desktop_window_is_minimized", move |id: u32| -> bool {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.minimized)
                    .unwrap_or(false)
            });

            let s = self.state.clone();
            bind!("__desktop_window_is_fullscreen", move |id: u32| -> bool {
                s.borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.fullscreen)
                    .unwrap_or(false)
            });

            let s = self.state.clone();
            bind!(
                "__desktop_set_window_fullscreen",
                move |id: u32, val: bool| -> bool {
                    s.borrow_mut().desired.set_window_fullscreen(id, val)
                }
            );

            let s = self.state.clone();
            bind!("__desktop_minimize_window", move |id: u32| -> bool {
                s.borrow_mut().desired.minimize_window(id)
            });

            let s = self.state.clone();
            bind!("__desktop_unminimize_window", move |id: u32| -> bool {
                s.borrow_mut().desired.unminimize_window(id)
            });

            let s = self.state.clone();
            bind!("__desktop_focus_window", move |id: u32| -> bool {
                s.borrow_mut().desired.focus_window(id)
            });

            let s = self.state.clone();
            bind!("__desktop_raise_window", move |id: u32| -> bool {
                s.borrow_mut().desired.raise_window(id)
            });

            let s = self.state.clone();
            bind!("__desktop_close_window", move |id: u32| -> bool {
                s.borrow_mut().desired.close_window(id)
            });

            // --- Modal.* ---
            let s = self.state.clone();
            bind!("__modal_create", move || -> u32 {
                s.borrow_mut().modals.create()
            });

            let s = self.state.clone();
            bind!("__modal_set_origin", move |id: u32, x: f64, y: f64| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.origin.x = x;
                    m.origin.y = y;
                    m.dirty = true;
                }
            });

            let s = self.state.clone();
            bind!("__modal_get_text", move |id: u32| -> String {
                s.borrow()
                    .modals
                    .get(id)
                    .map(|m| {
                        if m.is_input {
                            m.input.text().to_string()
                        } else {
                            m.text.clone()
                        }
                    })
                    .unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__modal_set_text", move |id: u32, text: String| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    if m.is_input {
                        m.input.set_text(&text);
                    } else {
                        m.text = text;
                    }
                    m.invalidate();
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_font", move |id: u32, font: String| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.font = font;
                    m.invalidate();
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_weight", move |id: u32, weight: f64| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.weight = weight as f32;
                    m.invalidate();
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_alignment", move |id: u32, align: String| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.alignment = align;
                    m.dirty = true;
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_duration", move |id: u32, dur: f64| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.duration = dur;
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_appearance", move |id: u32, app: String| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.appearance = app;
                    m.dirty = true;
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_is_input", move |id: u32, is_input: bool| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.is_input = is_input;
                    m.invalidate();
                }
            });

            let s = self.state.clone();
            bind!("__modal_set_placeholder", move |id: u32, ph: String| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.placeholder = ph;
                    m.invalidate();
                }
            });

            let s = self.state.clone();
            bind!("__modal_get_frame", move |id: u32| -> String {
                let r = s.borrow_mut().modals.measure_frame(id);
                serde_json::to_string(&r).unwrap_or_default()
            });

            let s = self.state.clone();
            bind!("__modal_show", move |id: u32| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.mark_shown();
                }
            });

            let s = self.state.clone();
            bind!("__modal_close", move |id: u32| {
                s.borrow_mut().modals.close(id);
            });

            let s = self.state.clone();
            bind!("__modal_focus", move |id: u32| {
                if let Some(m) = s.borrow_mut().modals.get_mut(id) {
                    m.focused = true;
                    m.dirty = true;
                }
            });

            Ok(())
        })
    }
}
