import AppKit
import CoreGraphics
import Foundation
import ImageIO
import ScreenCaptureKit

enum AccentSampler {
    static func runCLI(args: [String]) -> Int32 {
        let mode = (args.first ?? "auto").lowercased()
        let rectStr = args.count > 1 ? args[1] : ""
        let pid: pid_t = args.count > 2 ? (pid_t(args[2]) ?? 0) : 0

        let isDark = isDarkAppearance()
        let pol = isDark ? "dark" : "light"
        let sys = systemAccentHex()

        let sampled: String?
        switch mode {
        case "accent":
            sampled = sys
        case "wallpaper", "auto":
            sampled = sampleWallpaperHex() ?? sys
        case "window":
            sampled = sampleWindowHex(rectStr: rectStr, pid: pid) ?? sys
        default:
            sampled = sampleWallpaperHex() ?? sys
        }

        print("\(sampled ?? sys) \(pol)")
        return 0
    }

    private static func isDarkAppearance() -> Bool {
        if let style = UserDefaults.standard.string(forKey: "AppleInterfaceStyle") {
            return style.lowercased() == "dark"
        }
        return false
    }

    private static func systemAccentHex() -> String {
        if let c = NSColor.controlAccentColor.usingColorSpace(.sRGB) {
            return formatHex(c.redComponent, c.greenComponent, c.blueComponent)
        }
        return "#007aff"
    }

    private static func formatHex(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> String {
        let ri = max(0, min(255, Int((r * 255.0).rounded())))
        let gi = max(0, min(255, Int((g * 255.0).rounded())))
        let bi = max(0, min(255, Int((b * 255.0).rounded())))
        return String(format: "#%02x%02x%02x", ri, gi, bi)
    }

    private static func sampleDominantHex(cgImage: CGImage, targetW: Int = 24, targetH: Int = 24) -> String? {
        let w = max(4, targetW)
        let h = max(4, targetH)
        var bytes = [UInt8](repeating: 0, count: w * h * 4)
        guard let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                data: &bytes,
                width: w,
                height: h,
                bitsPerComponent: 8,
                bytesPerRow: w * 4,
                space: cs,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            return nil
        }
        ctx.interpolationQuality = .medium
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))
        return analyzeRgbaBytes(bytes, pixelCount: w * h)
    }

    private static func analyzeRgbaBytes(_ bytes: [UInt8], pixelCount: Int) -> String? {
        // 24 hue buckets (15 deg each) for deterministic, noise-resistant dominant accent
        let bucketCount = 24
        var bWeight = [Double](repeating: 0.0, count: bucketCount)
        var bR = [Double](repeating: 0.0, count: bucketCount)
        var bG = [Double](repeating: 0.0, count: bucketCount)
        var bB = [Double](repeating: 0.0, count: bucketCount)

        var sumR: Double = 0, sumG: Double = 0, sumB: Double = 0
        var count: Int = 0
        var nonBlackCount: Int = 0

        for i in 0..<pixelCount {
            let base = i * 4
            let a = Double(bytes[base + 3]) / 255.0
            if a < 0.5 { continue }
            let r = min(1.0, Double(bytes[base]) / (255.0 * a))
            let g = min(1.0, Double(bytes[base + 1]) / (255.0 * a))
            let b = min(1.0, Double(bytes[base + 2]) / (255.0 * a))

            if r > 0.02 || g > 0.02 || b > 0.02 {
                nonBlackCount += 1
            }

            let mx = max(r, max(g, b))
            let mn = min(r, min(g, b))
            let d = mx - mn
            let l = (mx + mn) * 0.5
            let sat = d == 0.0 ? 0.0 : (l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn))

            sumR += r
            sumG += g
            sumB += b
            count += 1

            // Accumulate chromatic pixels into hue buckets weighted by vibrancy * mid-tone
            if sat >= 0.14 && l >= 0.10 && l <= 0.90 {
                var hue: Double = 0.0
                if d > 0.0 {
                    if mx == r {
                        hue = ((g - b) / d) + (g < b ? 6.0 : 0.0)
                    } else if mx == g {
                        hue = ((b - r) / d) + 2.0
                    } else {
                        hue = ((r - g) / d) + 4.0
                    }
                    hue /= 6.0
                }
                let idx = min(bucketCount - 1, max(0, Int((hue * Double(bucketCount)).rounded(.down)) % bucketCount))
                let lumWeight = max(0.05, 1.0 - abs(l - 0.5) * 1.6)
                let w = sat * sat * lumWeight
                bWeight[idx] += w
                bR[idx] += r * w
                bG[idx] += g * w
                bB[idx] += b * w
            }
        }

        if count == 0 || nonBlackCount == 0 {
            return nil
        }

        // Find dominant hue bucket using 3-bucket circular smoothing for stability across captures
        var bestIdx = -1
        var bestSmoothW = 0.0
        for i in 0..<bucketCount {
            let prev = (i + bucketCount - 1) % bucketCount
            let next = (i + 1) % bucketCount
            let sw = bWeight[i] + 0.35 * (bWeight[prev] + bWeight[next])
            if sw > bestSmoothW {
                bestSmoothW = sw
                bestIdx = i
            }
        }

        let quantize: (Double) -> CGFloat = { v in
            // Snap to 8-step grid (0..255) so 1-2px antialiasing jitter yields identical hex
            let q = ((max(0.0, min(1.0, v)) * 255.0) / 8.0).rounded() * 8.0
            return CGFloat(min(255.0, q) / 255.0)
        }

        // Require at least minimal chromatic mass (~1.5% of pixels) before choosing a chromatic bucket
        let minChromaticMass = max(0.25, Double(count) * 0.008)
        if bestIdx >= 0 && bWeight[bestIdx] >= minChromaticMass {
            let prev = (bestIdx + bucketCount - 1) % bucketCount
            let next = (bestIdx + 1) % bucketCount
            let tw = bWeight[bestIdx] + 0.35 * (bWeight[prev] + bWeight[next])
            let tr = (bR[bestIdx] + 0.35 * (bR[prev] + bR[next])) / tw
            let tg = (bG[bestIdx] + 0.35 * (bG[prev] + bG[next])) / tw
            let tb = (bB[bestIdx] + 0.35 * (bB[prev] + bB[next])) / tw
            return formatHex(quantize(tr), quantize(tg), quantize(tb))
        }

        // Achromatic / monochrome window: stable quantized average
        let avgR = sumR / Double(count)
        let avgG = sumG / Double(count)
        let avgB = sumB / Double(count)
        return formatHex(quantize(avgR), quantize(avgG), quantize(avgB))
    }

    private static func sampleWallpaperHex() -> String? {
        // 1. Live desktop wallpaper window capture (handles macOS Sonoma/Sequoia dynamic & aerial wallpapers)
        if let liveHex = sampleLiveDesktopWindowHex() {
            return liveHex
        }
        // 2. Fallback: static desktopImageURL file via ImageIO thumbnail
        guard let screen = NSScreen.main,
              let url = NSWorkspace.shared.desktopImageURL(for: screen),
              let src = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            return nil
        }
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 32,
            kCGImageSourceCreateThumbnailWithTransform: true,
        ]
        guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else {
            return nil
        }
        return sampleDominantHex(cgImage: cg, targetW: 24, targetH: 24)
    }

    private static func captureScreenKitImage(
        rect: CGRect?,
        desktopOnly: Bool,
        targetPid: pid_t = 0,
        windowFrame: CGRect? = nil,
        targetW: Int,
        targetH: Int
    ) -> CGImage? {
        guard #available(macOS 14.0, *) else { return nil }
        let sem = DispatchSemaphore(value: 0)
        var captured: CGImage? = nil
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, _ in
            guard let content, let display = content.displays.first else {
                sem.signal()
                return
            }
            let filter: SCContentFilter
            var useWindowRelativeCrop = false
            var matchedWindowFrame: CGRect? = nil
            if desktopOnly {
                let desktopWins = content.windows.filter { win in
                    let owner = win.owningApplication?.applicationName ?? ""
                    let title = win.title ?? ""
                    return owner == "Dock" || owner.contains("Wallpaper") || title.contains("Wallpaper") || title.contains("Desktop")
                }
                if let dw = desktopWins.first {
                    filter = SCContentFilter(desktopIndependentWindow: dw)
                } else {
                    filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
                }
            } else if targetPid > 0 {
                let pidWins = content.windows.filter { win in
                    guard win.owningApplication?.processID == targetPid else { return false }
                    return win.frame.width >= 40 && win.frame.height >= 40
                }
                let bestWin: SCWindow?
                if let wf = windowFrame, !pidWins.isEmpty {
                    bestWin = pidWins.min(by: { a, b in
                        let da = abs(a.frame.origin.x - wf.origin.x) + abs(a.frame.origin.y - wf.origin.y)
                            + abs(a.frame.width - wf.width) + abs(a.frame.height - wf.height)
                        let db = abs(b.frame.origin.x - wf.origin.x) + abs(b.frame.origin.y - wf.origin.y)
                            + abs(b.frame.width - wf.width) + abs(b.frame.height - wf.height)
                        return da < db
                    })
                } else {
                    bestWin = pidWins.max(by: { ($0.frame.width * $0.frame.height) < ($1.frame.width * $1.frame.height) })
                }
                if let tw = bestWin {
                    filter = SCContentFilter(desktopIndependentWindow: tw)
                    useWindowRelativeCrop = true
                    matchedWindowFrame = tw.frame
                } else {
                    filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
                }
            } else {
                filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
            }
            let cfg = SCStreamConfiguration()
            cfg.width = max(8, targetW)
            cfg.height = max(8, targetH)
            cfg.showsCursor = false
            if useWindowRelativeCrop, let mf = matchedWindowFrame {
                let insetX = min(12.0, mf.width * 0.1)
                let cropY = min(28.0, mf.height * 0.2)
                let cropH = max(24.0, min(180.0, mf.height - min(40.0, mf.height * 0.25)))
                cfg.sourceRect = CGRect(x: insetX, y: cropY, width: max(16.0, mf.width - insetX * 2.0), height: cropH)
            } else if let r = rect {
                cfg.sourceRect = r
            }
            SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg) { img, _ in
                captured = img
                sem.signal()
            }
        }
        _ = sem.wait(timeout: .now() + 1.5)
        return captured
    }

    private static func sampleLiveDesktopWindowHex() -> String? {
        guard let cg = captureScreenKitImage(rect: nil, desktopOnly: true, targetW: 24, targetH: 24) else {
            return nil
        }
        return sampleDominantHex(cgImage: cg, targetW: 24, targetH: 24)
    }

    private static func sampleWindowHex(rectStr: String, pid: pid_t) -> String? {
        let parts = rectStr.split(separator: ",").compactMap { Double($0) }
        var winFrame: CGRect? = nil
        var sampleRect: CGRect? = nil
        if parts.count == 4 {
            let x = parts[0]
            let y = parts[1]
            let w = parts[2]
            let h = parts[3]
            if w >= 24 && h >= 24 {
                winFrame = CGRect(x: x, y: y, width: w, height: h)
                let insetX = min(12.0, w * 0.1)
                let sampleX = x + insetX
                let sampleW = max(16.0, w - insetX * 2.0)
                let sampleY = y + min(28.0, h * 0.2)
                let sampleH = max(24.0, min(180.0, h - min(40.0, h * 0.25)))
                sampleRect = CGRect(x: sampleX, y: sampleY, width: sampleW, height: sampleH)
            }
        }
        guard pid > 0 || sampleRect != nil else { return nil }
        guard let cg = captureScreenKitImage(
            rect: sampleRect,
            desktopOnly: false,
            targetPid: pid,
            windowFrame: winFrame,
            targetW: 32,
            targetH: 16
        ) else {
            return nil
        }
        return sampleDominantHex(cgImage: cg, targetW: 32, targetH: 16)
    }
}
