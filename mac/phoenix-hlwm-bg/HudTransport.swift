import Darwin
import Foundation

final class HudTransport {
    private let storagePath: String?
    private let storageDir: String?
    private let socketPath: String
    private let onSnapshot: (LiveHudSnapshot?) -> Void

    private let ioQueue = DispatchQueue(label: "org.phoenix.hlwm-bg.transport", qos: .userInteractive)
    private var dirSource: DispatchSourceFileSystemObject?
    private var fileSource: DispatchSourceFileSystemObject?
    private var pendingReadWork: DispatchWorkItem?

    private var serverFD: Int32 = -1
    private var acceptSource: DispatchSourceRead?

    init(
        storagePath: String?,
        socketPath: String,
        onSnapshot: @escaping (LiveHudSnapshot?) -> Void
    ) {
        if let raw = storagePath, !raw.isEmpty {
            let expanded = (raw as NSString).expandingTildeInPath
            self.storagePath = expanded
            self.storageDir = (expanded as NSString).deletingLastPathComponent
        } else {
            self.storagePath = nil
            self.storageDir = nil
        }
        self.socketPath = socketPath
        self.onSnapshot = onSnapshot
    }

    func start() {
        ioQueue.async { [weak self] in
            guard let self else { return }
            self.startUnixSocketServer()
            if self.storagePath != nil {
                self.startDirectoryWatcher()
                self.reattachFileWatcher()
                self.readStorageNow(retryOnError: false)
            }
        }
    }

    func stop() {
        ioQueue.sync {
            pendingReadWork?.cancel()
            pendingReadWork = nil

            fileSource?.cancel()
            fileSource = nil

            dirSource?.cancel()
            dirSource = nil

            acceptSource?.cancel()
            acceptSource = nil
            if serverFD >= 0 {
                close(serverFD)
                serverFD = -1
            }
            unlink(socketPath)
        }
    }

    // MARK: - Tier 1: kqueue watch on Phoenix storage.json + parent directory

    private func startDirectoryWatcher() {
        guard let storageDir else { return }
        let fm = FileManager.default
        if !fm.fileExists(atPath: storageDir) {
            try? fm.createDirectory(atPath: storageDir, withIntermediateDirectories: true)
        }
        let fd = open(storageDir, O_EVTONLY)
        guard fd >= 0 else { return }

        let src = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fd,
            eventMask: [.write, .rename, .extend, .attrib],
            queue: ioQueue
        )
        src.setEventHandler { [weak self] in
            guard let self else { return }
            if self.fileSource == nil {
                self.reattachFileWatcher()
            }
            self.scheduleStorageRead(delayMs: 12)
        }
        src.setCancelHandler {
            close(fd)
        }
        dirSource = src
        src.resume()
    }

    private func reattachFileWatcher() {
        fileSource?.cancel()
        fileSource = nil

        guard let storagePath else { return }
        let fd = open(storagePath, O_EVTONLY)
        guard fd >= 0 else { return }

        let src = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fd,
            eventMask: [.write, .extend, .delete, .rename, .attrib],
            queue: ioQueue
        )
        src.setEventHandler { [weak self] in
            guard let self else { return }
            let flags = src.data
            if flags.contains(.delete) || flags.contains(.rename) {
                self.reattachFileWatcher()
            }
            self.scheduleStorageRead(delayMs: 12)
        }
        src.setCancelHandler {
            close(fd)
        }
        fileSource = src
        src.resume()
    }

    private func scheduleStorageRead(delayMs: Int) {
        pendingReadWork?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.readStorageNow(retryOnError: true)
        }
        pendingReadWork = item
        ioQueue.asyncAfter(deadline: .now() + .milliseconds(delayMs), execute: item)
    }

    private func readStorageNow(retryOnError: Bool) {
        guard let storagePath,
              let data = try? Data(contentsOf: URL(fileURLWithPath: storagePath)) else {
            return
        }
        guard let obj = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any] else {
            // Phoenix.app writes storage.json in-place via NSOutputStream; retry once if read mid-write.
            if retryOnError {
                scheduleStorageRead(delayMs: 25)
            }
            return
        }
        guard let rawHud = obj[liveHudStorageKey], !(rawHud is NSNull) else {
            deliver(nil)
            return
        }
        if let hudData = try? JSONSerialization.data(withJSONObject: rawHud, options: []),
           let snap = try? JSONDecoder().decode(LiveHudSnapshot.self, from: hudData) {
            deliver(snap)
        }
    }

    // MARK: - Tier 2: Optional Unix domain socket (/tmp/phoenix-hlwm-hud.sock)

    private func startUnixSocketServer() {
        unlink(socketPath)

        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = socketPath.utf8CString
        let maxLen = MemoryLayout.size(ofValue: addr.sun_path)
        guard pathBytes.count <= maxLen else {
            close(fd)
            return
        }
        withUnsafeMutablePointer(to: &addr.sun_path) { ptr in
            ptr.withMemoryRebound(to: CChar.self, capacity: maxLen) { dst in
                for i in 0..<pathBytes.count {
                    dst[i] = pathBytes[i]
                }
            }
        }

        let bindRes = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                bind(fd, sa, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard bindRes == 0, listen(fd, 8) == 0 else {
            close(fd)
            return
        }
        chmod(socketPath, 0o600)
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        serverFD = fd

        let src = DispatchSource.makeReadSource(fileDescriptor: fd, queue: ioQueue)
        src.setEventHandler { [weak self] in
            self?.acceptSocketClients()
        }
        acceptSource = src
        src.resume()
    }

    private func acceptSocketClients() {
        while serverFD >= 0 {
            let clientFD = accept(serverFD, nil, nil)
            if clientFD < 0 {
                break
            }
            handleSocketClient(clientFD)
        }
    }

    private func handleSocketClient(_ clientFD: Int32) {
        // On macOS/BSD, accepted sockets inherit O_NONBLOCK from the listening socket.
        // Clear O_NONBLOCK and apply a short receive timeout so read() waits for the
        // client's write() + EOF instead of dropping the snapshot on EAGAIN.
        let flags = fcntl(clientFD, F_GETFL)
        if flags >= 0 && (flags & O_NONBLOCK) != 0 {
            _ = fcntl(clientFD, F_SETFL, flags & ~O_NONBLOCK)
        }
        var tv = timeval(tv_sec: 0, tv_usec: 150_000)
        _ = withUnsafePointer(to: &tv) { ptr in
            setsockopt(clientFD, SOL_SOCKET, SO_RCVTIMEO, ptr, socklen_t(MemoryLayout<timeval>.size))
        }

        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 4096)
        while true {
            let n = read(clientFD, &chunk, chunk.count)
            if n > 0 {
                buffer.append(chunk, count: n)
                if buffer.count > 1_048_576 {
                    break
                }
            } else if n < 0 && errno == EINTR {
                continue
            } else {
                break
            }
        }
        close(clientFD)

        guard let text = String(data: buffer, encoding: .utf8) else { return }
        for rawLine in text.split(separator: "\n", omittingEmptySubsequences: true) {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            if line == "null" {
                deliver(nil)
                continue
            }
            if let lineData = line.data(using: .utf8),
               let snap = try? JSONDecoder().decode(LiveHudSnapshot.self, from: lineData) {
                deliver(snap)
            }
        }
    }

    private func deliver(_ snap: LiveHudSnapshot?) {
        DispatchQueue.main.async { [weak self] in
            self?.onSnapshot(snap)
        }
    }

    /// Lightweight synchronous Unix domain socket client (zero disk I/O, zero AppKit init).
    static func sendToSocket(socketPath: String, payload: String) -> Bool {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return false }
        defer { close(fd) }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = socketPath.utf8CString
        let maxLen = MemoryLayout.size(ofValue: addr.sun_path)
        guard pathBytes.count <= maxLen else { return false }
        withUnsafeMutablePointer(to: &addr.sun_path) { ptr in
            ptr.withMemoryRebound(to: CChar.self, capacity: maxLen) { dst in
                for i in 0..<pathBytes.count {
                    dst[i] = pathBytes[i]
                }
            }
        }

        let connRes = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                connect(fd, sa, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard connRes == 0 else { return false }

        let line = payload.hasSuffix("\n") ? payload : (payload + "\n")
        let bytes = Array(line.utf8)
        var offset = 0
        while offset < bytes.count {
            let written = bytes.withUnsafeBytes { rawBuf -> Int in
                guard let base = rawBuf.baseAddress else { return -1 }
                return write(fd, base.advanced(by: offset), bytes.count - offset)
            }
            if written <= 0 { return false }
            offset += written
        }
        return true
    }
}
