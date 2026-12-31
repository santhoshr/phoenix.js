using Microsoft.Win32;
using PhoenixWin.Api;
using PhoenixWin.Host;
using PhoenixWin.UI;
using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.UI.HiDpi;
using WinFormsTimer = System.Windows.Forms.Timer;

namespace PhoenixWin;

internal static class Program
{
    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AttachConsole(int dwProcessId);

    private const int AttachParentProcess = -1;

    private static bool TryAttachParentConsole()
    {
        if (!AttachConsole(AttachParentProcess)) return false;
        try
        {
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true });
            Console.SetError(new StreamWriter(Console.OpenStandardError()) { AutoFlush = true });
            return true;
        }
        catch
        {
            return false;
        }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        // When launched from a terminal, attach to it so startup/debug lines print there.
        PhoenixService.ConsoleOutput = TryAttachParentConsole();
        PhoenixService.Verbose = args.Any(a => a == "--debug" || a == "-d" || a == "--verbose");

        // Enforce PerMonitorV2 DPI awareness before any WinForms or Win32 geometry call.
        PInvoke.SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT.DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

        using var singleInstance = new Mutex(true, @"Local\PhoenixWinSingleInstance", out bool createdNew);
        if (!createdNew)
        {
            var earlyLog = new PhoenixService(() => { }, _ => { }, () => { });
            earlyLog.Log("Another phoenix-win instance is already running. Exiting duplicate launch.");
            return;
        }

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var (configPath, inspectPort) = ParseArgs(args);

        var displays = new Displays();
        var ledger = new ParkedLedger();

        // Rescue any windows left altered or stranded off-screen by a previous crashed run.
        ledger.RestoreStaleFromDisk(displays.PrimaryWorkArea, displays.AllWorkAreas());

        using var dispatcher = new UiDispatcher();
        using var keyboardHook = new KeyboardHook(dispatcher);
        using var winEvents = new WinEvents(dispatcher, ledger);
        using var timers = new TimerService(dispatcher);
        using var modals = new ModalService(displays, dispatcher);
        using var desktopBg = new DesktopBgService(displays);

        var storage = new StorageService();
        var batcher = new WindowOpBatcher(displays, ledger);
        var keys = new KeyService(keyboardHook);
        var events = new EventService(winEvents);
        desktopBg.HudClicked += json => dispatcher.Post(() => events.EmitHudClick(json));
        desktopBg.WorkAreaChanged += () => dispatcher.Post(() => events.EmitScreensChanged());
        var tasks = new TaskService(dispatcher);
        var desktop = new DesktopService(displays, batcher, ledger);

        ScriptHost? host = null;
        TrayMenu? tray = null;

        void ReloadConfig() => dispatcher.Post(() => host?.LoadFile(configPath));

        bool exitCleanupDone = false;
        void PerformGracefulExitCleanup()
        {
            if (exitCleanupDone) return;
            exitCleanupDone = true;
            try { events.EmitWillTerminate(); } catch { }
            try { batcher.Flush(); } catch { }
            try { desktopBg.PublishHud(null); } catch { }
            ledger.RestoreAll(displays.AllWorkAreas(), displays.PrimaryWorkArea);
        }

        void RequestQuit()
        {
            dispatcher.Post(() =>
            {
                PerformGracefulExitCleanup();
                Application.Exit();
            });
        }

        var phoenix = new PhoenixService(
            onReload: ReloadConfig,
            onNotify: msg => tray?.ShowNotification(msg),
            onQuit: RequestQuit,
            onPublishHud: json => dispatcher.RunOrDefer(() => desktopBg.PublishHud(json)));

        host = new ScriptHost(
            dispatcher,
            phoenix,
            storage,
            timers,
            keys,
            events,
            tasks,
            modals,
            desktop,
            ledger,
            displays,
            inspectPort);

        dispatcher.TurnEnded += batcher.Flush;
        dispatcher.JsError += ex =>
        {
            phoenix.Log($"JS Error: {ex}");
            tray?.ShowNotification($"JS Error: {ex.Message}");
        };

        // Guaranteed window size/position recovery on exit or unhandled crash.
        AppDomain.CurrentDomain.UnhandledException += (_, _) =>
        {
            try { desktopBg.Dispose(); } catch { }
            ledger.RestoreAll(displays.AllWorkAreas(), displays.PrimaryWorkArea);
        };
        Application.ApplicationExit += (_, _) =>
        {
            PerformGracefulExitCleanup();
        };

        // Debounced display hotplug / work-area change notifications -> screensDidChange.
        WinFormsTimer? displayDebounce = null;
        void OnDisplayChanged(object? sender, EventArgs e)
        {
            dispatcher.Post(() =>
            {
                displayDebounce?.Stop();
                displayDebounce?.Dispose();
                displayDebounce = new WinFormsTimer { Interval = 250 };
                displayDebounce.Tick += (_, _) =>
                {
                    displayDebounce?.Stop();
                    desktopBg.OnDisplaySettingsChanged();
                    events.EmitScreensChanged();
                };
                displayDebounce.Start();
            });
        }
        SystemEvents.DisplaySettingsChanged += OnDisplayChanged;

        // Hot-reload watcher on configPath.
        FileSystemWatcher? watcher = null;
        WinFormsTimer? reloadDebounce = null;
        var configDir = Path.GetDirectoryName(configPath);
        var configFile = Path.GetFileName(configPath);
        if (!string.IsNullOrEmpty(configDir) && Directory.Exists(configDir) && !string.IsNullOrEmpty(configFile))
        {
            watcher = new FileSystemWatcher(configDir, configFile)
            {
                NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName,
                EnableRaisingEvents = true,
            };
            void ScheduleReload(object? _, FileSystemEventArgs __) => dispatcher.Post(() =>
            {
                reloadDebounce?.Stop();
                reloadDebounce?.Dispose();
                reloadDebounce = new WinFormsTimer { Interval = 200 };
                reloadDebounce.Tick += (_, _) =>
                {
                    reloadDebounce?.Stop();
                    host?.LoadFile(configPath);
                };
                reloadDebounce.Start();
            });
            watcher.Changed += ScheduleReload;
            watcher.Created += ScheduleReload;
            watcher.Renamed += (s, e) => ScheduleReload(s, e);
        }

        tray = new TrayMenu(
            configPath,
            onReload: ReloadConfig,
            onUnparkAll: () =>
            {
                int count = ledger.RestoreAll(displays.AllWorkAreas(), displays.PrimaryWorkArea);
                tray?.ShowNotification($"Restored {count} window(s).");
            },
            onExit: RequestQuit);

        bool hookOk = keyboardHook.Start();
        winEvents.Start();
        modals.DiagnosticLog += msg => phoenix.Log(msg);
        desktopBg.DiagnosticLog += msg => phoenix.LogDebug(msg);
        winEvents.ShellForeground += _ => desktopBg.OnShellForeground();
        winEvents.WindowFocused += _ => desktopBg.OnForegroundChanged();
        keyboardHook.Trace = msg => phoenix.LogDebug(msg);
        winEvents.WindowOpened += h => phoenix.LogDebug($"windowDidOpen hwnd=0x{h:X} title='{WindowInfo.GetTitle(h)}' class={WindowInfo.GetClassName(h)}");
        winEvents.WindowClosed += h => phoenix.LogDebug($"windowDidClose hwnd=0x{h:X}");
        winEvents.WindowFocused += h => phoenix.LogDebug($"windowDidFocus hwnd=0x{h:X}");
        phoenix.Log($"phoenix-win started (pid={Environment.ProcessId}, config={configPath}, inspect={inspectPort?.ToString() ?? "off"}, kbHook={hookOk}, screens={displays.All().Count}, primaryWork={displays.PrimaryWorkArea}, console={PhoenixService.ConsoleOutput}, verbose={PhoenixService.Verbose})");
        phoenix.Log($"config exists={File.Exists(configPath)} log={Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "phoenix-win", "phoenix-win.log")}");
        host.LoadFile(configPath);
        phoenix.Log($"Initial config loaded (keys={keys.Count}).");

        try
        {
            Application.Run();
        }
        finally
        {
            SystemEvents.DisplaySettingsChanged -= OnDisplayChanged;
            watcher?.Dispose();
            displayDebounce?.Dispose();
            reloadDebounce?.Dispose();
            tray.Dispose();
            host.Dispose();
            ledger.RestoreAll(displays.AllWorkAreas(), displays.PrimaryWorkArea);
        }
    }

    private static (string ConfigPath, int? InspectPort) ParseArgs(string[] args)
    {
        string? configPath = null;
        int? inspectPort = null;

        for (int i = 0; i < args.Length; i++)
        {
            var a = args[i];
            if ((a == "--config" || a == "-c") && i + 1 < args.Length)
            {
                configPath = Path.GetFullPath(args[++i]);
            }
            else if (a == "--inspect")
            {
                inspectPort = 9229;
            }
            else if (a.StartsWith("--inspect=", StringComparison.OrdinalIgnoreCase)
                     && int.TryParse(a["--inspect=".Length..], out int port))
            {
                inspectPort = port;
            }
        }

        if (string.IsNullOrEmpty(configPath))
        {
            // Default to %USERPROFILE%\.phoenix.js, falling back to local .phoenix.js in repo if present.
            var homeConfig = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                ".phoenix.js");
            var localConfig = Path.GetFullPath(".phoenix.js");
            configPath = File.Exists(homeConfig) ? homeConfig : (File.Exists(localConfig) ? localConfig : homeConfig);
        }

        return (configPath, inspectPort);
    }
}
