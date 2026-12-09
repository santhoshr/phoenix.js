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

        ctx.setFillColor(NSColor.hlwmBarBg.cgColor)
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
                    ctx.setFillColor(NSColor.hlwmTagActiveBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagOccupiedFg)
                } else if w.isVisible {
                    ctx.setFillColor(NSColor.hlwmTagVisibleBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagVisibleFg)
                } else {
                    let fg: NSColor = w.safeCount > 0 ? .hlwmTagOccupiedFg : .hlwmTagEmptyFg
                    drawText(label, x: cursorX + padX, y: textY, color: fg)
                }
                cursorX += pillW
            }

            // panel.sh green separator after tags + active window title
            let sep = "| "
            let sepW = measure(sep).width
            drawText(sep, x: cursorX, y: textY, color: .hlwmSepFg)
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
                    drawText(clipped, x: cursorX, y: textY, color: .hlwmTitleFg)
                }
            }
        }

        // Right-aligned herbstluftwm panel.sh clock:
        // '| ' (#345F0C) + 'HH:MM' (#efefef) + ', YYYY-MM-' (#909090) + 'DD' (#efefef) + ' |' (#345F0C)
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

            drawText(sepL, x: rx, y: textY, color: .hlwmSepFg)
            rx += wSepL
            drawText(hhmm, x: rx, y: textY, color: .hlwmTitleFg)
            rx += wHm
            drawText(midDate, x: rx, y: textY, color: .hlwmDateMidFg)
            rx += wMid
            drawText(dd, x: rx, y: textY, color: .hlwmTitleFg)
            rx += wDd
            drawText(sepR, x: rx, y: textY, color: .hlwmSepFg)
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
        let rect = TopBarWindow.barFrame(for: screen)
        super.init(
            contentRect: rect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = .hlwmBarBg
        isReleasedWhenClosed = false

        barView.frame = NSRect(origin: .zero, size: rect.size)
        barView.autoresizingMask = [.width, .height]
        contentView = barView
    }

    static func barFrame(for screen: NSScreen) -> NSRect {
        let sf = screen.frame
        return NSRect(
            x: sf.minX,
            y: sf.maxY - topBarLogicalHeight,
            width: sf.width,
            height: topBarLogicalHeight
        )
    }

    func syncScreenGeometry(_ screen: NSScreen) {
        let rect = TopBarWindow.barFrame(for: screen)
        if frame != rect {
            setFrame(rect, display: false)
            lastBarKey = nil
        }
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen, minuteBucket: UInt64) {
        syncScreenGeometry(screen)
        guard let snap = snapshot else {
            lastBarKey = nil
            orderOut(nil)
            return
        }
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
