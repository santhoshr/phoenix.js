import AppKit
import CoreGraphics
import Foundation

final class DesktopBgView: NSView {
    private var snapshot: LiveHudSnapshot?
    private var visibleAreaInView: CGRect = .zero

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }

    func update(snapshot: LiveHudSnapshot?, visibleAreaInView: CGRect) {
        self.snapshot = snapshot
        self.visibleAreaInView = visibleAreaInView
        self.needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        // Opaque herbstluftwm #5A8E3A desktop backdrop
        ctx.setFillColor(NSColor.hlwmDesktopBg.cgColor)
        ctx.fill(bounds)

        guard let snap = snapshot else { return }
        let frames = snap.resolvedFrames
        guard !frames.isEmpty else { return }

        let vis = visibleAreaInView.width > 0 && visibleAreaInView.height > 0
            ? visibleAreaInView
            : bounds
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)

        let multiple = frames.count > 1
        let gap = CGFloat(snap.resolvedGap)
        let framePad: CGFloat = gap > 0 ? min(6.0, max(1.0, gap * 0.5)) : 0.0

        // Unfocused frames first, active frame on top (matches desktop_bg.rs)
        let ordered = frames.sorted { !$0.active && $1.active }

        // Exact herbstluftwm defaults: frame_border_width = 1, frame_transparent_width = 5
        let outerT = max(1.0 / scale, (1.0 * scale).rounded() / scale)
        let innerT = max(2.0 / scale, (5.0 * scale).rounded() / scale)

        ctx.setShouldAntialias(false)

        for f in ordered {
            // show_frame_decorations = focused_if_multiple
            let show = f.count > 0 || (f.active && multiple)
            if !show { continue }

            var fx = vis.minX + CGFloat(f.x) * vis.width - framePad
            var fy = vis.minY + CGFloat(f.y) * vis.height - framePad
            var fw = CGFloat(f.w) * vis.width + framePad * 2.0
            var fh = CGFloat(f.h) * vis.height + framePad * 2.0

            if fx < vis.minX {
                fw -= (vis.minX - fx)
                fx = vis.minX
            }
            if fy < vis.minY {
                fh -= (vis.minY - fy)
                fy = vis.minY
            }
            fw = max(2.0, min(vis.maxX - fx, fw))
            fh = max(2.0, min(vis.maxY - fy, fh))

            let x0 = (fx * scale).rounded() / scale
            let y0 = (fy * scale).rounded() / scale
            let x1 = ((fx + fw) * scale).rounded() / scale
            let y1 = ((fy + fh) * scale).rounded() / scale

            if f.active {
                drawHollowRect(
                    ctx: ctx,
                    x0: x0 + outerT, y0: y0 + outerT,
                    x1: x1 - outerT, y1: y1 - outerT,
                    thickness: innerT,
                    color: NSColor.hlwmInnerActive.cgColor
                )
                drawHollowRect(
                    ctx: ctx,
                    x0: x0, y0: y0, x1: x1, y1: y1,
                    thickness: outerT,
                    color: NSColor.hlwmOuterActive.cgColor
                )
            } else {
                drawHollowRect(
                    ctx: ctx,
                    x0: x0 + outerT, y0: y0 + outerT,
                    x1: x1 - outerT, y1: y1 - outerT,
                    thickness: innerT,
                    color: NSColor.hlwmInnerNormal.cgColor
                )
                drawHollowRect(
                    ctx: ctx,
                    x0: x0, y0: y0, x1: x1, y1: y1,
                    thickness: outerT,
                    color: NSColor.hlwmOuterNormal.cgColor
                )
            }
        }
    }

    private func drawHollowRect(
        ctx: CGContext,
        x0: CGFloat,
        y0: CGFloat,
        x1: CGFloat,
        y1: CGFloat,
        thickness t: CGFloat,
        color: CGColor
    ) {
        guard x1 > x0, y1 > y0, t > 0 else { return }
        ctx.setFillColor(color)

        let topH = min(t, y1 - y0)
        // Top edge
        ctx.fill(CGRect(x: x0, y: y0, width: x1 - x0, height: topH))

        // Bottom edge
        let botY = max(y0 + topH, y1 - t)
        if y1 > botY {
            ctx.fill(CGRect(x: x0, y: botY, width: x1 - x0, height: y1 - botY))
        }

        // Middle vertical span between top and bottom edges
        let midY0 = y0 + topH
        let midY1 = botY
        if midY1 > midY0 {
            let leftW = min(t, x1 - x0)
            ctx.fill(CGRect(x: x0, y: midY0, width: leftW, height: midY1 - midY0))

            let rightX = max(x0 + leftW, x1 - t)
            if x1 > rightX {
                ctx.fill(CGRect(x: rightX, y: midY0, width: x1 - rightX, height: midY1 - midY0))
            }
        }
    }
}

final class DesktopBgWindow: NSWindow {
    private let bgView = DesktopBgView()
    private var lastFramesKey: String?
    private var lastVisibleArea: CGRect = .zero

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(screen: NSScreen) {
        super.init(
            contentRect: screen.frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = .hlwmDesktopBg
        isReleasedWhenClosed = false

        bgView.frame = NSRect(origin: .zero, size: screen.frame.size)
        bgView.autoresizingMask = [.width, .height]
        contentView = bgView

        syncScreenGeometry(screen)
    }

    func syncScreenGeometry(_ screen: NSScreen) {
        let sf = screen.frame
        if frame != sf {
            setFrame(sf, display: false)
        }
        let vf = screen.visibleFrame
        // Convert Cocoa bottom-left visibleFrame into flipped top-left coords relative to screen.frame
        let visInView = CGRect(
            x: vf.minX - sf.minX,
            y: sf.maxY - vf.maxY,
            width: vf.width,
            height: vf.height
        )
        if visInView != lastVisibleArea {
            lastVisibleArea = visInView
            lastFramesKey = nil
        }
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen) {
        syncScreenGeometry(screen)
        guard let snap = snapshot else {
            lastFramesKey = nil
            orderOut(nil)
            return
        }
        let key = snap.framesRenderKey()
        if key != lastFramesKey {
            lastFramesKey = key
            bgView.update(snapshot: snap, visibleAreaInView: lastVisibleArea)
        }
        if !isVisible {
            orderBack(nil)
        }
    }
}
