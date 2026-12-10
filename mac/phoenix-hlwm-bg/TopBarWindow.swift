import AppKit
import CoreGraphics
import Foundation

final class TopBarView: NSView {
    private var snapshot: LiveHudSnapshot?
    private let font: NSFont = NSFont(name: "Menlo", size: 11.5)
        ?? NSFont.monospacedSystemFont(ofSize: 11.5, weight: .regular)

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }

    func update(snapshot: LiveHudSnapshot?) {
        self.snapshot = snapshot
        self.needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        let barW = bounds.width
        let barH = bounds.height
        let isNotion = snapshot?.isNotionMode ?? false

        let barBg: NSColor = isNotion ? .notionBarBg : .hlwmBarBg
        let activeTagBg: NSColor = isNotion ? .notionTagActiveBg : .hlwmTagActiveBg
        let urgentTagBg: NSColor = isNotion ? .notionTagUrgentBg : .hlwmTagUrgentBg
        let visibleTagBg: NSColor = isNotion ? .notionTagVisibleBg : .hlwmTagVisibleBg
        let visibleTagFg: NSColor = isNotion ? .notionTagVisibleFg : .hlwmTagVisibleFg
        let emptyTagFg: NSColor = isNotion ? .notionTagEmptyFg : .hlwmTagEmptyFg
        let sepFg: NSColor = isNotion ? .notionSepFg : .hlwmSepFg
        let titleFg: NSColor = isNotion ? .notionTitleFg : .hlwmTitleFg
        let dateMidFg: NSColor = isNotion ? .notionDateMidFg : .hlwmDateMidFg

        ctx.setFillColor(barBg.cgColor)
        ctx.fill(bounds)

        let padX: CGFloat = 5.0
        var cursorX: CGFloat = 2.0

        let sampleSize = measure("0")
        let textY = max(0.0, ((barH - sampleSize.height) * 0.5).rounded())

        if let snap = snapshot {
            // Workspace tags: # (active), + (visible on another monitor/VM), : (occupied), . (empty)
            for w in snap.resolvedWorkspaces {
                let label = "\(w.index + 1)"
                let textW = measure(label).width
                let pillW = textW + padX * 2.0
                if cursorX + pillW > barW * 0.65 {
                    break
                }
                if w.isActive {
                    ctx.setFillColor(activeTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagOccupiedFg)
                } else if w.isUrgent {
                    ctx.setFillColor(urgentTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagOccupiedFg)
                } else if w.isVisible {
                    ctx.setFillColor(visibleTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: visibleTagFg)
                } else {
                    let fg: NSColor = w.safeCount > 0 ? .hlwmTagOccupiedFg : emptyTagFg
                    drawText(label, x: cursorX + padX, y: textY, color: fg)
                }
                cursorX += pillW
            }

            // Separator after tags + active window title
            let sep = "| "
            let sepW = measure(sep).width
            drawText(sep, x: cursorX, y: textY, color: sepFg)
            cursorX += sepW

            let title = snap.resolvedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
            if !title.isEmpty {
                let maxTitleW = max(0.0, barW - cursorX - 180.0)
                if maxTitleW > 24.0 {
                    let clipped: String
                    if title.count > 64 {
                        clipped = String(title.prefix(63)) + "~"
                    } else {
                        clipped = title
                    }
                    drawText(clipped, x: cursorX, y: textY, color: titleFg)
                }
            }
        }

        // Right-aligned clock
        let (hhmm, midDate, dd) = formatLocalClockParts()
        if !hhmm.isEmpty {
            let sepL = "| "
            let sepR = " |"
            let wSepL = measure(sepL).width
            let wHm = measure(hhmm).width
            let wMid = measure(midDate).width
            let wDd = measure(dd).width
            let wSepR = measure(sepR).width
            let totalW = wSepL + wHm + wMid + wDd + wSepR
            var rx = max(cursorX + 8.0, barW - totalW - 6.0)

            drawText(sepL, x: rx, y: textY, color: sepFg)
            rx += wSepL
            drawText(hhmm, x: rx, y: textY, color: titleFg)
            rx += wHm
            drawText(midDate, x: rx, y: textY, color: dateMidFg)
            rx += wMid
            drawText(dd, x: rx, y: textY, color: titleFg)
            rx += wDd
            drawText(sepR, x: rx, y: textY, color: sepFg)
        }
    }

    private func measure(_ text: String) -> NSSize {
        let attrs: [NSAttributedString.Key: Any] = [.font: font]
        return (text as NSString).size(withAttributes: attrs)
    }

    private func drawText(_ text: String, x: CGFloat, y: CGFloat, color: NSColor) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: color,
        ]
        (text as NSString).draw(at: NSPoint(x: x.rounded(), y: y), withAttributes: attrs)
    }
}

final class TopBarWindow: NSWindow {
    private let barView = TopBarView()
    private var lastBarKey: String?

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(screen: NSScreen) {
        let rect = TopBarWindow.barFrame(for: screen, isBottom: false)
        super.init(
            contentRect: rect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = .hlwmBarBg
        isReleasedWhenClosed = false

        barView.frame = NSRect(origin: .zero, size: rect.size)
        barView.autoresizingMask = [.width, .height]
        contentView = barView
    }

    static func barFrame(for screen: NSScreen, isBottom: Bool) -> NSRect {
        if isBottom {
            let vf = screen.visibleFrame
            return NSRect(
                x: vf.minX,
                y: vf.minY,
                width: vf.width,
                height: topBarLogicalHeight
            )
        }
        let sf = screen.frame
        return NSRect(
            x: sf.minX,
            y: sf.maxY - topBarLogicalHeight,
            width: sf.width,
            height: topBarLogicalHeight
        )
    }

    func syncScreenGeometry(_ screen: NSScreen, isBottom: Bool = false) {
        let rect = TopBarWindow.barFrame(for: screen, isBottom: isBottom)
        if frame != rect {
            setFrame(rect, display: false)
            lastBarKey = nil
        }
    }

    /// Returns true if a native macOS Full-Screen Space or borderless fullscreen app
    /// is covering this screen (layer-0 window matching full screen bounds).
    static func isScreenCoveredByFullscreenApp(_ screen: NSScreen) -> Bool {
        guard let primaryHeight = NSScreen.screens.first?.frame.height else { return false }
        let sf = screen.frame
        // Convert Cocoa bottom-left screen.frame to CoreGraphics top-left coordinates
        let cgScreen = CGRect(
            x: sf.minX,
            y: primaryHeight - sf.maxY,
            width: sf.width,
            height: sf.height
        )

        guard let list = CGWindowListCopyWindowInfo(
            [.optionOnScreenOnly, .excludeDesktopElements],
            kCGNullWindowID
        ) as? [[String: Any]] else {
            return false
        }

        let myPid = getpid()
        let ignoredOwners: Set<String> = [
            "Dock", "Window Server", "SystemUIServer", "Control Center",
            "Notification Center", "Spotlight", "Phoenix", "phoenix-hlwm-bg"
        ]

        for info in list {
            guard let layer = info[kCGWindowLayer as String] as? Int, layer == 0 else { continue }
            if let pid = info[kCGWindowOwnerPID as String] as? pid_t, pid == myPid { continue }
            if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0.01 { continue }
            if let owner = info[kCGWindowOwnerName as String] as? String, ignoredOwners.contains(owner) {
                continue
            }
            guard let boundsDict = info[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: boundsDict) else {
                continue
            }
            // Fullscreen app covers the entire screen including the top bar strip
            if abs(rect.minX - cgScreen.minX) <= 2.0 &&
               abs(rect.minY - cgScreen.minY) <= 1.0 &&
               rect.width >= cgScreen.width - 2.0 &&
               rect.height >= cgScreen.height - 1.0 {
                return true
            }
        }
        return false
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen, minuteBucket: UInt64, hiddenByFullscreen: Bool = false) {
        syncScreenGeometry(screen, isBottom: snapshot?.isNotionMode ?? false)
        guard let snap = snapshot, !hiddenByFullscreen else {
            if snapshot == nil {
                lastBarKey = nil
            }
            orderOut(nil)
            return
        }
        backgroundColor = snap.isNotionMode ? .notionBarBg : .hlwmBarBg
        let key = snap.barRenderKey(minuteBucket: minuteBucket)
        if key != lastBarKey {
            lastBarKey = key
            barView.update(snapshot: snap)
        }
        if !isVisible {
            orderFrontRegardless()
        }
    }
}
