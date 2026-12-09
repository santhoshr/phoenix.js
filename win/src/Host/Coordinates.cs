namespace PhoenixWin.Host;

public readonly record struct RectD(double X, double Y, double Width, double Height);
public readonly record struct PointD(double X, double Y);
public readonly record struct SizeD(double Width, double Height);

/// <summary>
/// Pure coordinate conversions between Win32 virtual-screen top-left coordinates
/// and Phoenix's mixed Cocoa bottom-left / flipped top-left conventions.
/// </summary>
public static class Coordinates
{
    /// <summary>
    /// Converts a top-left Win32 rectangle into Phoenix Cocoa bottom-left coordinates
    /// relative to the primary display's height.
    /// </summary>
    public static RectD Win32ToCocoa(Rectangle win32Rect, int primaryHeight)
    {
        double cocoaY = primaryHeight - (win32Rect.Top + win32Rect.Height);
        return new RectD(win32Rect.Left, cocoaY, win32Rect.Width, win32Rect.Height);
    }

    /// <summary>
    /// Converts a Phoenix Cocoa bottom-left origin (used by Modal.origin) into a
    /// Win32 top-left screen position for a window of the given size.
    /// </summary>
    public static Point CocoaOriginToWin32TopLeft(double cocoaX, double cocoaY, int width, int height, int primaryHeight)
    {
        int x = (int)Math.Round(cocoaX);
        int y = (int)Math.Round(primaryHeight - cocoaY - height);
        return new Point(x, y);
    }

    /// <summary>
    /// Returns true when coordinates represent Phoenix's off-screen hiding sentinel
    /// (e.g. OFFSCREEN_ORIGIN = {-30000, -30000}).
    /// </summary>
    public static bool IsOffscreenSentinel(double x, double y) =>
        x <= -10000 || y <= -10000;

    /// <summary>
    /// Returns true if a rectangle does not intersect any display monitor rectangle.
    /// </summary>
    public static bool IsOutsideAllMonitors(Rectangle rect, IReadOnlyList<Rectangle> monitorBounds)
    {
        if (monitorBounds.Count == 0) return false;
        foreach (var mon in monitorBounds)
        {
            if (rect.IntersectsWith(mon)) return false;
        }
        return true;
    }

    /// <summary>
    /// Adjusts a visible target rectangle outward by the DWM invisible shadow margins
    /// (GetWindowRect - DWMWA_EXTENDED_FRAME_BOUNDS) so visible window edges align flush.
    /// </summary>
    public static Rectangle CompensateDwmBorders(Rectangle targetVisible, Rectangle windowRect, Rectangle extendedBounds)
    {
        int leftMargin = extendedBounds.Left - windowRect.Left;
        int topMargin = extendedBounds.Top - windowRect.Top;
        int rightMargin = windowRect.Right - extendedBounds.Right;
        int bottomMargin = windowRect.Bottom - extendedBounds.Bottom;

        // Guard against bogus negative or extreme deltas (e.g. minimized or offscreen windows).
        if (leftMargin < 0 || leftMargin > 32) leftMargin = 0;
        if (topMargin < 0 || topMargin > 32) topMargin = 0;
        if (rightMargin < 0 || rightMargin > 32) rightMargin = 0;
        if (bottomMargin < 0 || bottomMargin > 32) bottomMargin = 0;

        return new Rectangle(
            targetVisible.Left - leftMargin,
            targetVisible.Top - topMargin,
            targetVisible.Width + leftMargin + rightMargin,
            targetVisible.Height + topMargin + bottomMargin);
    }
}
