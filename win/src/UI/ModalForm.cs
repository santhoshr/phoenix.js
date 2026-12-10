using PhoenixWin.Host;
using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Dwm;
using Windows.Win32.UI.WindowsAndMessaging;
using WinFormsTimer = System.Windows.Forms.Timer;

namespace PhoenixWin.UI;

/// <summary>
/// Borderless dark WinForms overlay implementing Phoenix's Modal API for both
/// non-activating displays (HUD, tab bars, toasts, help, designer) and
/// focusable input panels (Command, Rules, QuickMenus).
/// </summary>
public sealed class ModalForm : Form
{
    private const int PadX = 14;
    private const int PadY = 10;
    private const int TabPadX = 8;
    private const int TabPadY = 3;
    private const int MinInputWidth = 520;

    private static readonly Color BgDark = Color.FromArgb(255, 26, 27, 34);
    private static readonly Color BorderDark = Color.FromArgb(255, 62, 65, 80);
    private static readonly Color FgDark = Color.FromArgb(255, 234, 236, 244);
    private static readonly Color InputBgDark = Color.FromArgb(255, 38, 40, 50);

    private static readonly Color BgHlwmTabActive = Color.FromArgb(255, 0x2B, 0x4F, 0x0A);
    private static readonly Color BorderHlwmTabActive = Color.FromArgb(255, 0x6C, 0x82, 0x57);
    private static readonly Color FgHlwmTabActive = Color.FromArgb(255, 0xFF, 0xFF, 0xFF);

    private static readonly Color BgHlwmTabNormal = Color.FromArgb(255, 0x1F, 0x1F, 0x1F);
    private static readonly Color BorderHlwmTabNormal = Color.FromArgb(255, 0x60, 0x60, 0x60);
    private static readonly Color FgHlwmTabNormal = Color.FromArgb(255, 0x89, 0x89, 0x89);

    private static readonly Color BgNotionTabActive = Color.FromArgb(255, 0x66, 0x66, 0x99);
    private static readonly Color BorderNotionTabActive = Color.FromArgb(255, 0x99, 0x99, 0xCC);
    private static readonly Color FgNotionTabActive = Color.FromArgb(255, 0xFF, 0xFF, 0xFF);

    private static readonly Color BgNotionTabNormal = Color.FromArgb(255, 0x28, 0x28, 0x32);
    private static readonly Color BorderNotionTabNormal = Color.FromArgb(255, 0x55, 0x55, 0x66);
    private static readonly Color FgNotionTabNormal = Color.FromArgb(255, 0x8A, 0x8A, 0x9E);

    private readonly Displays _displays;
    private readonly UiDispatcher _dispatcher;
    private readonly TextBox _inputBox;
    private WinFormsTimer? _autoCloseTimer;

    private string _text = string.Empty;
    private string _fontName = "Cascadia Mono";
    private float _fontSize = 11f;
    private string _alignment = "left";
    private string _appearance = "dark";
    private Color _borderColor = BorderDark;
    private Color _fgColor = FgDark;
    private int _padX = PadX;
    private int _padY = PadY;
    private bool _sharpCorners;
    private bool _isInput;
    private string _placeholder = string.Empty;
    private double _duration;
    private double _cocoaOriginX;
    private double _cocoaOriginY;
    private bool _hasOrigin;
    private bool _isShown;
    private bool _suppressTextChange;
    private Font _renderFont;

    public Action<string>? OnTextDidChange { get; set; }
    public Action<string, string?>? OnTextDidCommit { get; set; }

    public ModalForm(Displays displays, UiDispatcher dispatcher)
    {
        _displays = displays;
        _dispatcher = dispatcher;
        _renderFont = CreateFont(_fontName, _fontSize);

        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        BackColor = BgDark;
        ForeColor = FgDark;
        Opacity = 0.94;
        KeyPreview = true;

        _inputBox = new TextBox
        {
            Visible = false,
            BorderStyle = BorderStyle.None,
            BackColor = InputBgDark,
            ForeColor = FgDark,
            Font = _renderFont,
            Multiline = false,
        };
        _inputBox.TextChanged += (_, _) =>
        {
            if (_suppressTextChange) return;
            var val = _inputBox.Text;
            _text = val;
            _dispatcher.RunOrDefer(() => OnTextDidChange?.Invoke(val));
        };
        _inputBox.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true;
                var val = _inputBox.Text;
                _dispatcher.RunOrDefer(() => OnTextDidCommit?.Invoke(val, "return"));
            }
            else if (e.KeyCode == Keys.Escape)
            {
                e.SuppressKeyPress = true;
                var val = _inputBox.Text;
                _dispatcher.RunOrDefer(() => OnTextDidCommit?.Invoke(val, "cancel"));
            }
            else if (e.KeyCode == Keys.Tab)
            {
                e.SuppressKeyPress = true;
                var val = _inputBox.Text;
                _dispatcher.RunOrDefer(() => OnTextDidCommit?.Invoke(val, "tab"));
            }
        };
        Controls.Add(_inputBox);
        UpdateDimensions();
    }

    protected override bool ShowWithoutActivation => !_isInput;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW | (int)WINDOW_EX_STYLE.WS_EX_TOPMOST;
            if (!_isInput)
            {
                cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE;
            }
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        unsafe
        {
            ApplyDwmAttributes();
        }
    }

    private void ApplyDwmAttributes()
    {
        if (!IsHandleCreated) return;
        unsafe
        {
            int dark = 1;
            PInvoke.DwmSetWindowAttribute(
                new HWND(Handle),
                DWMWINDOWATTRIBUTE.DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark,
                (uint)sizeof(int));

            // Sharp corners (DWMWCP_DONOTROUND = 1) for hlwm tab bars; rounded (DWMWCP_ROUNDSMALL = 3) otherwise.
            int corner = _sharpCorners ? 1 : 3;
            PInvoke.DwmSetWindowAttribute(
                new HWND(Handle),
                DWMWINDOWATTRIBUTE.DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner,
                (uint)sizeof(int));
        }
    }

    public string ModalText
    {
        get => _isInput ? _inputBox.Text : _text;
        set
        {
            var next = value ?? string.Empty;
            if (_text == next && (!_isInput || _inputBox.Text == next)) return;
            _text = next;
            if (_isInput)
            {
                _suppressTextChange = true;
                _inputBox.Text = next;
                _inputBox.SelectionStart = next.Length;
                _inputBox.SelectionLength = 0;
                _suppressTextChange = false;
            }
            UpdateDimensions();
            Invalidate();
        }
    }

    public string FontName
    {
        get => _fontName;
        set
        {
            var resolved = ResolveFontName(value);
            if (_fontName == resolved) return;
            _fontName = resolved;
            RebuildFont();
        }
    }

    public double Weight
    {
        get => _fontSize;
        set
        {
            float next = (float)Math.Clamp(value, 8.0, 48.0);
            if (Math.Abs(_fontSize - next) < 0.1f) return;
            _fontSize = next;
            RebuildFont();
        }
    }

    public string TextAlignment
    {
        get => _alignment;
        set
        {
            _alignment = value ?? "left";
            Invalidate();
        }
    }

    public string Appearance
    {
        get => _appearance;
        set
        {
            var next = string.IsNullOrWhiteSpace(value) ? "dark" : value;
            if (string.Equals(_appearance, next, StringComparison.Ordinal)) return;
            _appearance = next;

            if (string.Equals(next, "hlwm-tab-active", StringComparison.OrdinalIgnoreCase))
            {
                BackColor = BgHlwmTabActive;
                ForeColor = FgHlwmTabActive;
                _borderColor = BorderHlwmTabActive;
                _fgColor = FgHlwmTabActive;
                _padX = TabPadX;
                _padY = TabPadY;
                _sharpCorners = true;
                Opacity = 0.87;
            }
            else if (string.Equals(next, "hlwm-tab-normal", StringComparison.OrdinalIgnoreCase))
            {
                BackColor = BgHlwmTabNormal;
                ForeColor = FgHlwmTabNormal;
                _borderColor = BorderHlwmTabNormal;
                _fgColor = FgHlwmTabNormal;
                _padX = TabPadX;
                _padY = TabPadY;
                _sharpCorners = true;
                Opacity = 0.87;
            }
            else if (string.Equals(next, "notion-tab-active", StringComparison.OrdinalIgnoreCase))
            {
                BackColor = BgNotionTabActive;
                ForeColor = FgNotionTabActive;
                _borderColor = BorderNotionTabActive;
                _fgColor = FgNotionTabActive;
                _padX = TabPadX;
                _padY = TabPadY;
                _sharpCorners = true;
                Opacity = 0.93;
            }
            else if (string.Equals(next, "notion-tab-normal", StringComparison.OrdinalIgnoreCase))
            {
                BackColor = BgNotionTabNormal;
                ForeColor = FgNotionTabNormal;
                _borderColor = BorderNotionTabNormal;
                _fgColor = FgNotionTabNormal;
                _padX = TabPadX;
                _padY = TabPadY;
                _sharpCorners = true;
                Opacity = 0.93;
            }
            else
            {
                BackColor = BgDark;
                ForeColor = FgDark;
                _borderColor = BorderDark;
                _fgColor = FgDark;
                _padX = PadX;
                _padY = PadY;
                _sharpCorners = false;
                Opacity = 0.94;
            }

            ApplyDwmAttributes();
            UpdateDimensions();
            Invalidate();
        }
    }

    public double Duration
    {
        get => _duration;
        set => _duration = Math.Max(0, value);
    }

    public bool IsInput
    {
        get => _isInput;
        set
        {
            if (_isInput == value) return;
            _isInput = value;
            _inputBox.Visible = value;
            if (IsHandleCreated) RecreateHandle();
            UpdateDimensions();
        }
    }

    public string InputPlaceholder
    {
        get => _placeholder;
        set
        {
            _placeholder = value ?? string.Empty;
            _inputBox.PlaceholderText = _placeholder;
            UpdateDimensions();
        }
    }

    public void SetOrigin(double cocoaX, double cocoaY)
    {
        _cocoaOriginX = cocoaX;
        _cocoaOriginY = cocoaY;
        _hasOrigin = true;

        if (Coordinates.IsOffscreenSentinel(cocoaX, cocoaY))
        {
            if (Visible) Hide();
            return;
        }

        ApplyWin32Location();
        if (_isShown && !Visible)
        {
            ShowNoActivateOrFocus();
        }
    }

    public RectD GetFrameCocoa()
    {
        UpdateDimensions();
        if (_hasOrigin)
        {
            return new RectD(_cocoaOriginX, _cocoaOriginY, Width, Height);
        }
        return Coordinates.Win32ToCocoa(Bounds, _displays.PrimaryHeight);
    }

    public void ShowModal()
    {
        _isShown = true;
        UpdateDimensions();
        if (_hasOrigin && Coordinates.IsOffscreenSentinel(_cocoaOriginX, _cocoaOriginY))
        {
            if (Visible) Hide();
            return;
        }

        if (_hasOrigin) ApplyWin32Location();
        ShowNoActivateOrFocus();

        if (_duration > 0)
        {
            _autoCloseTimer?.Stop();
            _autoCloseTimer?.Dispose();
            _autoCloseTimer = new WinFormsTimer { Interval = Math.Max(50, (int)Math.Round(_duration * 1000)) };
            _autoCloseTimer.Tick += (_, _) =>
            {
                _autoCloseTimer?.Stop();
                CloseModal();
            };
            _autoCloseTimer.Start();
        }
    }

    public void CloseModal()
    {
        _isShown = false;
        _autoCloseTimer?.Stop();
        if (Visible) Hide();
    }

    public void FocusModal()
    {
        if (!_isInput) return;
        if (!Visible) ShowModal();
        Win32.Focus.FocusWindow(Handle);
        Activate();
        _inputBox.Focus();
    }

    private void ShowNoActivateOrFocus()
    {
        if (!Visible)
        {
            Show();
        }
        if (_isInput)
        {
            Win32.Focus.FocusWindow(Handle);
            _inputBox.Focus();
        }
        else
        {
            PInvoke.SetWindowPos(
                new HWND(Handle),
                new HWND(-1), // HWND_TOPMOST
                Left,
                Top,
                Width,
                Height,
                SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE | SET_WINDOW_POS_FLAGS.SWP_SHOWWINDOW);
        }
        Invalidate();
        Update();
    }

    private void ApplyWin32Location()
    {
        var pt = Coordinates.CocoaOriginToWin32TopLeft(
            _cocoaOriginX,
            _cocoaOriginY,
            Width,
            Height,
            _displays.PrimaryHeight);
        Location = pt;
    }

    private void RebuildFont()
    {
        var old = _renderFont;
        _renderFont = CreateFont(_fontName, _fontSize);
        _inputBox.Font = _renderFont;
        old.Dispose();
        UpdateDimensions();
        Invalidate();
    }

    private void UpdateDimensions()
    {
        if (_isInput)
        {
            int lineH = TextRenderer.MeasureText("Ag", _renderFont).Height;
            int w = Math.Max(MinInputWidth, TextRenderer.MeasureText(_placeholder + "    ", _renderFont).Width + PadX * 2);
            int h = lineH + PadY * 2 + 4;
            Size = new Size(w, h);
            _inputBox.Bounds = new Rectangle(PadX, PadY, w - PadX * 2, lineH + 4);
        }
        else
        {
            var sample = string.IsNullOrEmpty(_text) ? " " : _text;
            var measured = TextRenderer.MeasureText(
                sample,
                _renderFont,
                new Size(int.MaxValue, int.MaxValue),
                TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            var work = _displays.PrimaryWorkArea;
            int maxW = Math.Max(320, work.Width - 24);
            int maxH = Math.Max(200, work.Height - 24);
            int w = Math.Clamp(measured.Width + _padX * 2, 40, maxW);
            int h = Math.Clamp(measured.Height + _padY * 2, _sharpCorners ? 18 : 24, maxH);
            Size = new Size(w, h);
        }

        if (_hasOrigin && !Coordinates.IsOffscreenSentinel(_cocoaOriginX, _cocoaOriginY))
        {
            ApplyWin32Location();
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var pen = new Pen(_borderColor, 1);
        e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);

        if (_isInput || string.IsNullOrEmpty(_text)) return;

        var flags = TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;
        if (string.Equals(_alignment, "center", StringComparison.OrdinalIgnoreCase))
            flags |= TextFormatFlags.HorizontalCenter;
        else if (string.Equals(_alignment, "right", StringComparison.OrdinalIgnoreCase))
            flags |= TextFormatFlags.Right;

        var textRect = new Rectangle(_padX, _padY, Width - _padX * 2, Height - _padY * 2);
        TextRenderer.DrawText(e.Graphics, _text, _renderFont, textRect, _fgColor, flags);
    }

    private static string ResolveFontName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name) ||
            string.Equals(name, "Menlo", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "Monaco", StringComparison.OrdinalIgnoreCase))
        {
            return "Cascadia Mono";
        }
        return name;
    }

    private static Font CreateFont(string name, float size)
    {
        try
        {
            return new Font(name, size, FontStyle.Regular, GraphicsUnit.Point);
        }
        catch
        {
            return new Font("Consolas", size, FontStyle.Regular, GraphicsUnit.Point);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _autoCloseTimer?.Stop();
            _autoCloseTimer?.Dispose();
            _renderFont.Dispose();
        }
        base.Dispose(disposing);
    }
}
