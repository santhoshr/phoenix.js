//! `phoenix-river` — Phoenix-compatible Linux Wayland host for `phoenix-hlwm` on River.

use calloop::EventLoop;
use calloop::timer::{TimeoutAction, Timer};
use calloop_wayland_source::WaylandSource;
use notify::{EventKind, RecursiveMode, Watcher};
use phoenix_river::host::script_host::{HostState, ScriptHost};
use phoenix_river::host::storage::StorageService;
use phoenix_river::wayland::state::RiverAppState;
use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use wayland_client::Connection;

static TERM_REQUESTED: AtomicBool = AtomicBool::new(false);

extern "C" fn on_term_signal(_sig: i32) {
    TERM_REQUESTED.store(true, Ordering::SeqCst);
}

fn install_signal_handlers() {
    unsafe extern "C" {
        fn signal(sig: i32, handler: extern "C" fn(i32)) -> usize;
    }
    const SIGINT: i32 = 2;
    const SIGTERM: i32 = 15;
    unsafe {
        let _ = signal(SIGINT, on_term_signal);
        let _ = signal(SIGTERM, on_term_signal);
    }
}

struct CliArgs {
    config: PathBuf,
    debug: bool,
    restore: bool,
    scale: Option<f32>,
}

fn parse_args() -> CliArgs {
    let mut config = std::env::var("HOME")
        .map(|h| PathBuf::from(h).join(".phoenix.js"))
        .unwrap_or_else(|_| PathBuf::from(".phoenix.js"));
    let mut debug = false;
    let mut restore = false;
    let mut scale = None;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--config" | "-c" => {
                if let Some(p) = args.next() {
                    config = PathBuf::from(p);
                }
            }
            "--scale" | "-s" => {
                if let Some(v) = args.next() {
                    scale = v.parse::<f32>().ok().filter(|&s| s > 0.0);
                }
            }
            "--restore" => restore = true,
            "--debug" | "-d" => debug = true,
            "--help" | "-h" => {
                println!(
                    "Usage: phoenix-river [--config <path>] [--scale <factor>] [--restore] [--debug]"
                );
                std::process::exit(0);
            }
            other => {
                eprintln!("Unknown argument: {other}");
                std::process::exit(2);
            }
        }
    }
    CliArgs {
        config,
        debug,
        restore,
        scale,
    }
}

fn load_config_into_state(state: &mut RiverAppState, config_path: &PathBuf) {
    state.host_state.borrow_mut().reset_for_reload();
    let host = match ScriptHost::new(state.host_state.clone()) {
        Ok(h) => h,
        Err(e) => {
            eprintln!("[phoenix-river] ScriptHost init error: {e}");
            return;
        }
    };
    match fs::read_to_string(config_path) {
        Ok(code) => {
            let name = config_path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(".phoenix.js");
            if let Err(err) = host.eval_script(name, &code) {
                eprintln!("[phoenix-river] JS error loading {name}:\n{err}");
            }
        }
        Err(e) => {
            eprintln!(
                "[phoenix-river] config not found at {}: {e}",
                config_path.display()
            );
        }
    }
    state.script_host = Some(host);
    state.request_manage_dirty_if_needed();
}

fn main() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    if raw_args.first().map(|s| s.as_str()) == Some("--sample-accent") {
        let code = phoenix_river::ui::accent_sampler::run_cli(&raw_args[1..]);
        std::process::exit(code);
    }
    install_signal_handlers();
    let args = parse_args();
    let storage = StorageService::open(StorageService::default_path());
    let host_state = Rc::new(RefCell::new(HostState::new(storage, args.debug)));

    let conn = match Connection::connect_to_env() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[phoenix-river] failed to connect to Wayland display: {e}");
            std::process::exit(1);
        }
    };

    let mut event_queue = conn.new_event_queue::<RiverAppState>();
    let qh = event_queue.handle();
    let display = conn.display();
    display.get_registry(&qh, ());

    let mut app_state = RiverAppState::new(host_state.clone());
    app_state.desired_scale = args.scale;
    app_state.restore_only = args.restore;
    // Two roundtrips ensure registry globals AND initial wl_output names/scales/dimensions arrive
    // before .phoenix.js runs its startup sync.
    if let Err(e) = event_queue.roundtrip(&mut app_state) {
        eprintln!("[phoenix-river] initial Wayland roundtrip failed: {e}");
        std::process::exit(1);
    }
    let _ = event_queue.roundtrip(&mut app_state);

    if app_state.wm.is_none() {
        eprintln!(
            "[phoenix-river] compositor does not advertise river_window_manager_v1 (run inside River 0.4+)"
        );
        std::process::exit(1);
    }
    if app_state.unavailable {
        std::process::exit(1);
    }

    if args.restore {
        if let Some(wm) = &app_state.wm {
            wm.manage_dirty();
        }
        let deadline = Instant::now() + Duration::from_millis(1500);
        while !app_state.restore_only_done && !app_state.unavailable && !app_state.finished {
            if Instant::now() >= deadline {
                break;
            }
            let _ = conn.flush();
            if event_queue.blocking_dispatch(&mut app_state).is_err() {
                break;
            }
        }
        if let Some(wm) = &app_state.wm {
            wm.stop();
            let _ = conn.flush();
            let stop_deadline = Instant::now() + Duration::from_millis(150);
            while !app_state.finished && Instant::now() < stop_deadline {
                let _ = event_queue.dispatch_pending(&mut app_state);
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        return;
    }

    // Watch the config file's parent directory for atomic rename reloads.
    let (fs_tx, fs_rx) = mpsc::channel::<()>();
    let target_filename = args.config.file_name().map(|s| s.to_os_string());
    let mut _watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res
            && matches!(ev.kind, EventKind::Modify(_) | EventKind::Create(_))
            && let Some(target) = &target_filename
            && ev
                .paths
                .iter()
                .any(|p| p.file_name() == Some(target.as_os_str()))
        {
            let _ = fs_tx.send(());
        }
    })
    .ok();
    if let (Some(w), Some(parent)) = (&mut _watcher, args.config.parent()) {
        let dir = if parent.as_os_str().is_empty() {
            PathBuf::from(".")
        } else {
            parent.to_path_buf()
        };
        let _ = w.watch(&dir, RecursiveMode::NonRecursive);
    }

    load_config_into_state(&mut app_state, &args.config);

    let mut event_loop: EventLoop<RiverAppState> =
        EventLoop::try_new().expect("failed to create calloop EventLoop");
    let loop_handle = event_loop.handle();
    let wl_conn = conn.clone();

    WaylandSource::new(conn, event_queue)
        .insert(loop_handle.clone())
        .expect("failed to insert WaylandSource");

    // 16ms tick to drain JS timers, async Task completions, modal surface updates, and debounced config reloads.
    let mut pending_reload_at: Option<Instant> = None;
    let config_path = args.config.clone();
    let tick_qh = qh.clone();
    let tick_timer = Timer::from_duration(Duration::from_millis(16));
    let mut scheduled_timers: Vec<(u32, Instant, Duration, bool)> = Vec::new();

    loop_handle
        .insert_source(tick_timer, move |_, _, state| {
            // Drain file watcher notifications (150ms debounce)
            while fs_rx.try_recv().is_ok() {
                pending_reload_at = Some(Instant::now() + Duration::from_millis(150));
            }
            let manual_reload = state.host_state.borrow().reload_requested;
            if manual_reload
                || pending_reload_at
                    .map(|t| Instant::now() >= t)
                    .unwrap_or(false)
            {
                pending_reload_at = None;
                scheduled_timers.clear();
                load_config_into_state(state, &config_path);
            }

            // Register newly scheduled JS timers & remove cancelled ones
            {
                let mut hs = state.host_state.borrow_mut();
                let now = Instant::now();
                for spec in hs.new_timers.drain(..) {
                    let dur = Duration::from_secs_f64(spec.interval_secs);
                    scheduled_timers.push((spec.id, now + dur, dur, spec.repeating));
                }
                for cid in hs.cancelled_timers.drain(..) {
                    scheduled_timers.retain(|(id, _, _, _)| *id != cid);
                }
            }

            // Fire due timers
            let now = Instant::now();
            let mut due = Vec::new();
            let mut keep = Vec::with_capacity(scheduled_timers.len());
            for (id, fire_at, dur, rep) in scheduled_timers.drain(..) {
                if now >= fire_at {
                    due.push((id, rep));
                    if rep {
                        keep.push((id, now + dur, dur, rep));
                    }
                } else {
                    keep.push((id, fire_at, dur, rep));
                }
            }
            scheduled_timers = keep;
            for (id, rep) in due {
                if let Some(host) = &state.script_host
                    && let Err(e) = host.dispatch_timer(id, rep)
                {
                    eprintln!("[phoenix-river] timer {id} error: {e}");
                }
            }

            // Drain completed Task.run jobs
            let completions: Vec<_> = {
                let hs = state.host_state.borrow();
                let mut out = Vec::new();
                while let Ok(c) = hs.task_rx.try_recv() {
                    out.push(c);
                }
                out
            };
            for c in completions {
                if let Some(host) = &state.script_host
                    && let Err(e) = host.dispatch_task(&c)
                {
                    eprintln!("[phoenix-river] task {} error: {e}", c.id);
                }
            }

            state.tick_key_repeat(&tick_qh);
            state.sync_modals(&tick_qh);
            state.request_manage_dirty_if_needed();
            TimeoutAction::ToDuration(Duration::from_millis(16))
        })
        .expect("failed to insert tick timer");

    loop {
        if let Err(e) = event_loop.dispatch(Some(Duration::from_millis(50)), &mut app_state) {
            eprintln!("[phoenix-river] event loop error: {e}");
            break;
        }
        let sig_term = TERM_REQUESTED.load(Ordering::SeqCst);
        let js_quit = app_state.host_state.borrow().quit_requested;
        if sig_term || js_quit {
            app_state.prepare_graceful_termination();
            app_state.sync_modals(&qh);
            app_state.request_manage_dirty_if_needed();
            let _ = wl_conn.flush();

            // Pump manage -> render pass so restored window sizes, positions, and visibility commit.
            let restore_deadline = Instant::now() + Duration::from_millis(250);
            while !app_state.shutdown_render_done && Instant::now() < restore_deadline {
                if event_loop
                    .dispatch(Some(Duration::from_millis(20)), &mut app_state)
                    .is_err()
                {
                    break;
                }
                let _ = wl_conn.flush();
            }

            if let Some(wm) = &app_state.wm {
                if js_quit && !sig_term && wayland_client::Proxy::version(wm) >= 4 {
                    wm.exit_session();
                } else {
                    wm.stop();
                }
                let _ = wl_conn.flush();
                std::thread::sleep(Duration::from_millis(50));
            }
            break;
        }
        if app_state.unavailable || app_state.finished {
            break;
        }
    }
}
