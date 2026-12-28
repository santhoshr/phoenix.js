import AppKit
import Darwin
import Foundation

struct DaemonConfig {
    var enableBar: Bool = true
    var watchStorage: Bool = false
    var storagePath: String = "~/Library/Application Support/Phoenix/storage.json"
    var socketPath: String = "/tmp/phoenix-hlwm-hud.sock"
    var pidFilePath: String = "/tmp/phoenix-hlwm-bg.pid"
    var watchPhoenix: Bool = true
    var sendPayload: String? = nil
    var sampleAccentArgs: [String]? = nil
}

func parseArgs() -> DaemonConfig {
    var cfg = DaemonConfig()
    let args = Array(CommandLine.arguments.dropFirst())
    var i = 0
    while i < args.count {
        switch args[i] {
        case "--bar":
            cfg.enableBar = true
        case "--no-bar":
            cfg.enableBar = false
        case "--watch-storage":
            cfg.watchStorage = true
        case "--storage-path":
            if i + 1 < args.count {
                i += 1
                cfg.storagePath = args[i]
                cfg.watchStorage = true
            }
        case "--socket-path":
            if i + 1 < args.count {
                i += 1
                cfg.socketPath = args[i]
            }
        case "--no-phoenix-watch":
            cfg.watchPhoenix = false
        case "--send":
            if i + 1 < args.count {
                i += 1
                cfg.sendPayload = args[i]
            }
        case "--sample-accent":
            cfg.sampleAccentArgs = Array(args.dropFirst(i + 1))
            i = args.count
            continue
        case "-h", "--help":
            print("""
            phoenix-hlwm-bg — Native macOS herbstluftwm desktop background & panel.sh top bar

            Usage: phoenix-hlwm-bg [options]
              --bar                  Show 18pt panel.sh top bar (default)
              --no-bar               Background frames only
              --send <json|null>     Send snapshot over Unix socket and exit (zero disk I/O)
              --watch-storage        Also watch Phoenix storage.json (disabled by default)
              --storage-path <path>  Watch custom Phoenix storage.json path (implies --watch-storage)
              --socket-path <path>   Unix socket path (default: /tmp/phoenix-hlwm-hud.sock)
              --no-phoenix-watch     Do not auto-exit when Phoenix.app quits
            """)
            exit(0)
        default:
            break
        }
        i += 1
    }
    return cfg
}

final class PidLock {
    private let path: String
    private var acquired = false

    init(path: String) {
        self.path = path
    }

    func acquire() -> Bool {
        if let existing = try? String(contentsOfFile: path, encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines),
           let oldPid = Int32(existing),
           oldPid > 1,
           oldPid != getpid(),
           kill(oldPid, 0) == 0 {
            return false
        }
        let pidStr = "\(getpid())\n"
        try? pidStr.write(toFile: path, atomically: true, encoding: .utf8)
        acquired = true
        return true
    }

    func release() {
        guard acquired else { return }
        acquired = false
        unlink(path)
    }
}

final class ScreenSurfacePair {
    let bgWindow: DesktopBgWindow
    let barWindow: TopBarWindow?
    let notionTopBarWindow: TopBarWindow?
    let notionBandWindow: TopBarWindow?

    init(screen: NSScreen, enableBar: Bool) {
        self.bgWindow = DesktopBgWindow(screen: screen)
        self.barWindow = enableBar ? TopBarWindow(screen: screen, headerOnly: false) : nil
        self.notionTopBarWindow = enableBar ? TopBarWindow(screen: screen, headerOnly: true) : nil
        self.notionBandWindow = enableBar ? TopBarWindow(screen: screen, headerOnly: true, bandOnly: true) : nil
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen, minuteBucket: UInt64) {
        NSColor.applyTheme(from: snapshot)
        bgWindow.apply(snapshot: snapshot, screen: screen)
        let isFs = snapshot != nil && TopBarWindow.isScreenCoveredByFullscreenApp(screen)
        barWindow?.apply(snapshot: snapshot, screen: screen, minuteBucket: minuteBucket, hiddenByFullscreen: isFs)
        notionTopBarWindow?.apply(snapshot: snapshot, screen: screen, minuteBucket: minuteBucket, hiddenByFullscreen: isFs)
        notionBandWindow?.apply(snapshot: snapshot, screen: screen, minuteBucket: minuteBucket, hiddenByFullscreen: isFs)
    }

    func hide() {
        bgWindow.orderOut(nil)
        barWindow?.orderOut(nil)
        notionTopBarWindow?.orderOut(nil)
        notionBandWindow?.orderOut(nil)
    }

    func closeAll() {
        bgWindow.close()
        barWindow?.close()
        notionTopBarWindow?.close()
        notionBandWindow?.close()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let config: DaemonConfig
    private let pidLock: PidLock
    private var transport: HudTransport?
    private var surfacesByScreenId: [String: ScreenSurfacePair] = [:]
    private var snapshotsByScreenId: [String: LiveHudSnapshot] = [:]
    private var clockTimer: Timer?
    private var phoenixWatchTimer: Timer?
    private var observedPhoenixRunning = false
    private var signalSources: [DispatchSourceSignal] = []

    init(config: DaemonConfig, pidLock: PidLock) {
        self.config = config
        self.pidLock = pidLock
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        installSignalHandlers()
        rebuildScreens()

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenParametersChanged),
            name: NSApplication.didChangeScreenParametersNotification,
            object: nil
        )

        if config.enableBar {
            let wsCenter = NSWorkspace.shared.notificationCenter
            wsCenter.addObserver(
                self,
                selector: #selector(handleWorkspaceOrAppChange),
                name: NSWorkspace.activeSpaceDidChangeNotification,
                object: nil
            )
            wsCenter.addObserver(
                self,
                selector: #selector(handleWorkspaceOrAppChange),
                name: NSWorkspace.didActivateApplicationNotification,
                object: nil
            )
        }

        if config.watchPhoenix {
            setupPhoenixLifecycleWatch()
        }

        let transport = HudTransport(
            storagePath: config.watchStorage ? config.storagePath : nil,
            socketPath: config.socketPath
        ) { [weak self] snap in
            self?.handleSnapshot(snap)
        }
        self.transport = transport
        transport.start()
    }

    func applicationWillTerminate(_ notification: Notification) {
        cleanup()
    }

    private func cleanup() {
        clockTimer?.invalidate()
        clockTimer = nil
        phoenixWatchTimer?.invalidate()
        phoenixWatchTimer = nil
        transport?.stop()
        transport = nil
        for pair in surfacesByScreenId.values {
            pair.closeAll()
        }
        surfacesByScreenId.removeAll()
        pidLock.release()
    }

    private func installSignalHandlers() {
        for sig in [SIGINT, SIGTERM] {
            signal(sig, SIG_IGN)
            let src = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            src.setEventHandler { [weak self] in
                self?.cleanup()
                NSApp.terminate(nil)
            }
            src.resume()
            signalSources.append(src)
        }
    }

    private func setupPhoenixLifecycleWatch() {
        observedPhoenixRunning = isPhoenixRunning()
        NSWorkspace.shared.notificationCenter.addObserver(
            self,
            selector: #selector(handleAppTerminated(_:)),
            name: NSWorkspace.didTerminateApplicationNotification,
            object: nil
        )
        phoenixWatchTimer = Timer.scheduledTimer(withTimeInterval: 5.0, repeats: true) { [weak self] _ in
            guard let self else { return }
            let running = self.isPhoenixRunning()
            if running {
                self.observedPhoenixRunning = true
            } else if self.observedPhoenixRunning {
                self.cleanup()
                NSApp.terminate(nil)
            }
        }
    }

    private func isPhoenixRunning() -> Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: "org.khirviko.Phoenix").isEmpty
    }

    @objc private func handleAppTerminated(_ note: Notification) {
        guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else {
            return
        }
        if app.bundleIdentifier == "org.khirviko.Phoenix" {
            cleanup()
            NSApp.terminate(nil)
        }
    }

    @objc private func handleWorkspaceOrAppChange() {
        renderAllScreens()
        // Re-check after Space/fullscreen transition animation settles
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(250)) { [weak self] in
            self?.renderAllScreens()
        }
    }

    @objc private func handleScreenParametersChanged() {
        rebuildScreens()
        renderAllScreens()
    }

    private func rebuildScreens() {
        let screens = NSScreen.screens
        var validIds = Set<String>()
        for screen in screens {
            let sid = screen.phoenixIdentifier
            validIds.insert(sid)
            if surfacesByScreenId[sid] == nil {
                surfacesByScreenId[sid] = ScreenSurfacePair(screen: screen, enableBar: config.enableBar)
            }
        }
        for (sid, pair) in surfacesByScreenId where !validIds.contains(sid) {
            pair.closeAll()
            surfacesByScreenId.removeValue(forKey: sid)
            snapshotsByScreenId.removeValue(forKey: sid)
        }
    }

    private func handleSnapshot(_ snap: LiveHudSnapshot?) {
        guard let snap else {
            snapshotsByScreenId.removeAll()
            stopClockTimer()
            for pair in surfacesByScreenId.values {
                pair.hide()
            }
            return
        }

        let screens = NSScreen.screens
        guard !screens.isEmpty else { return }

        let targetScreen: NSScreen
        if let sid = snap.screen, !sid.isEmpty,
           let matched = screens.first(where: { $0.phoenixIdentifier == sid }) {
            targetScreen = matched
        } else {
            targetScreen = screens[0]
        }

        let targetId = targetScreen.phoenixIdentifier
        snapshotsByScreenId[targetId] = snap

        if surfacesByScreenId[targetId] == nil {
            surfacesByScreenId[targetId] = ScreenSurfacePair(screen: targetScreen, enableBar: config.enableBar)
        }

        let bucket = clockMinuteBucket()
        surfacesByScreenId[targetId]?.apply(snapshot: snap, screen: targetScreen, minuteBucket: bucket)

        if config.enableBar {
            ensureClockTimerRunning()
        }
    }

    private func renderAllScreens() {
        let bucket = clockMinuteBucket()
        for screen in NSScreen.screens {
            let sid = screen.phoenixIdentifier
            guard let pair = surfacesByScreenId[sid] else { continue }
            pair.apply(snapshot: snapshotsByScreenId[sid], screen: screen, minuteBucket: bucket)
        }
    }

    private func ensureClockTimerRunning() {
        guard clockTimer == nil else { return }
        clockTimer = Timer.scheduledTimer(withTimeInterval: 15.0, repeats: true) { [weak self] _ in
            guard let self, !self.snapshotsByScreenId.isEmpty else { return }
            self.renderAllScreens()
        }
    }

    private func stopClockTimer() {
        clockTimer?.invalidate()
        clockTimer = nil
    }
}

let config = parseArgs()

// Fast-path: sample dynamic accent color and exit
if let sampleArgs = config.sampleAccentArgs {
    exit(AccentSampler.runCLI(args: sampleArgs))
}

// Fast-path: send a single JSON snapshot over Unix socket without initializing AppKit
if let payload = config.sendPayload {
    let ok = HudTransport.sendToSocket(socketPath: config.socketPath, payload: payload)
    exit(ok ? 0 : 1)
}

let pidLock = PidLock(path: config.pidFilePath)
if !pidLock.acquire() {
    exit(0)
}

let app = NSApplication.shared
let delegate = AppDelegate(config: config, pidLock: pidLock)
app.delegate = delegate
app.run()
