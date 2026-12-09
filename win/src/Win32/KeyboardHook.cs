using System.Runtime.InteropServices;
using PhoenixWin.Host;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.Input.KeyboardAndMouse;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Win32;

public sealed class KeyBindingEntry
{
    public int Id { get; init; }
    public uint Vk { get; init; }
    public ModMask Mods { get; init; }
    public bool Enabled { get; set; } = true;
    public required Action<bool> Callback { get; init; }
}

/// <summary>
/// Low-level WH_KEYBOARD_LL hook with O(1) lookup, async UI-thread dispatch,
/// repeat detection, and dummy 0xE8 mask-key injection to prevent Alt/Win from
/// activating application menu bars or the Start menu.
/// </summary>
public sealed class KeyboardHook : IDisposable
{
    public const nuint MagicExtraInfo = 0x50484E58; // "PHNX"
    private const ushort DummyMaskVk = 0xE8;        // Unassigned virtual key

    private readonly UiDispatcher _dispatcher;
    private readonly Dictionary<(uint Vk, ModMask Mods), List<KeyBindingEntry>> _table = [];
    private readonly Dictionary<int, KeyBindingEntry> _byId = [];
    private readonly HashSet<uint> _heldKeys = [];
    private readonly HOOKPROC _hookProc;
    private HHOOK _hookHandle;
    private int _nextId = 1;
    private ModMask _activeMods;
    private bool _disposed;

    public Action<string>? Trace { get; set; }

    public KeyboardHook(UiDispatcher dispatcher)
    {
        _dispatcher = dispatcher;
        _hookProc = LowLevelKeyboardProc;
    }

    public bool Start()
    {
        if (_hookHandle != HHOOK.Null) return true;
        var hMod = PInvoke.GetModuleHandle((PCWSTR)null);
        _hookHandle = PInvoke.SetWindowsHookEx(WINDOWS_HOOK_ID.WH_KEYBOARD_LL, _hookProc, hMod, 0);
        return _hookHandle != HHOOK.Null;
    }

    public KeyBindingEntry Register(uint vk, ModMask mods, Action<bool> callback)
    {
        var entry = new KeyBindingEntry
        {
            Id = _nextId++,
            Vk = vk,
            Mods = mods,
            Enabled = true,
            Callback = callback,
        };
        var key = (vk, mods);
        if (!_table.TryGetValue(key, out var list))
        {
            list = [];
            _table[key] = list;
        }
        list.Add(entry);
        _byId[entry.Id] = entry;
        return entry;
    }

    public void Unregister(int id)
    {
        if (!_byId.Remove(id, out var entry)) return;
        var key = (entry.Vk, entry.Mods);
        if (_table.TryGetValue(key, out var list))
        {
            list.Remove(entry);
            if (list.Count == 0) _table.Remove(key);
        }
    }

    public void ClearAll()
    {
        _table.Clear();
        _byId.Clear();
    }

    /// <summary>
    /// Sends a harmless unassigned key tap tagged with MagicExtraInfo so Windows
    /// cancels Alt menu-bar activation or Win Start-menu activation on modifier release.
    /// </summary>
    public static unsafe void InjectMaskKey()
    {
        var inputs = stackalloc INPUT[2];
        inputs[0] = new INPUT
        {
            type = INPUT_TYPE.INPUT_KEYBOARD,
            Anonymous = new INPUT._Anonymous_e__Union
            {
                ki = new KEYBDINPUT
                {
                    wVk = (VIRTUAL_KEY)DummyMaskVk,
                    dwFlags = 0,
                    dwExtraInfo = MagicExtraInfo,
                }
            }
        };
        inputs[1] = new INPUT
        {
            type = INPUT_TYPE.INPUT_KEYBOARD,
            Anonymous = new INPUT._Anonymous_e__Union
            {
                ki = new KEYBDINPUT
                {
                    wVk = (VIRTUAL_KEY)DummyMaskVk,
                    dwFlags = KEYBD_EVENT_FLAGS.KEYEVENTF_KEYUP,
                    dwExtraInfo = MagicExtraInfo,
                }
            }
        };
        PInvoke.SendInput(new ReadOnlySpan<INPUT>(inputs, 2), Marshal.SizeOf<INPUT>());
    }

    private unsafe LRESULT LowLevelKeyboardProc(int nCode, WPARAM wParam, LPARAM lParam)
    {
        if (nCode < 0)
        {
            return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        ref readonly var kb = ref *(KBDLLHOOKSTRUCT*)lParam.Value;

        // Ignore our own injected mask keys and any other injected synthetic input.
        if ((kb.flags & KBDLLHOOKSTRUCT_FLAGS.LLKHF_INJECTED) != 0 || kb.dwExtraInfo == MagicExtraInfo)
        {
            return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        uint msg = (uint)wParam.Value;
        bool isDown = msg is PInvoke.WM_KEYDOWN or PInvoke.WM_SYSKEYDOWN;
        bool isUp = msg is PInvoke.WM_KEYUP or PInvoke.WM_SYSKEYUP;
        uint vk = kb.vkCode;

        // Track modifier state directly from hook events (not GetAsyncKeyState).
        if (TryUpdateModifierState(vk, isDown, isUp))
        {
            return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        if (isUp)
        {
            _heldKeys.Remove(vk);
            return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        if (!isDown)
        {
            return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        bool repeated = !_heldKeys.Add(vk);
        var mods = _activeMods;

        if (_table.TryGetValue((vk, mods), out var list))
        {
            // Fire the most recently registered enabled binding (matches Phoenix Key.on override behavior).
            KeyBindingEntry? target = null;
            for (int i = list.Count - 1; i >= 0; i--)
            {
                if (list[i].Enabled)
                {
                    target = list[i];
                    break;
                }
            }

            if (target is not null)
            {
                if ((mods & (ModMask.Alt | ModMask.Win)) != 0)
                {
                    InjectMaskKey();
                }

                var cb = target.Callback;
                bool rep = repeated;
                Trace?.Invoke($"key swallowed vk=0x{vk:X2} mods={mods} repeat={rep} id={target.Id}");
                _dispatcher.Post(() => cb(rep));
                return new LRESULT(1);
            }
        }

        return PInvoke.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
    }

    private bool TryUpdateModifierState(uint vk, bool isDown, bool isUp)
    {
        ModMask bit = vk switch
        {
            0xA2 or 0xA3 or 0x11 => ModMask.Ctrl,  // LControl / RControl / Control
            0xA4 or 0xA5 or 0x12 => ModMask.Alt,   // LMenu / RMenu / Menu
            0xA0 or 0xA1 or 0x10 => ModMask.Shift, // LShift / RShift / Shift
            0x5B or 0x5C => ModMask.Win,           // LWin / RWin
            _ => ModMask.None,
        };
        if (bit == ModMask.None) return false;

        if (isDown) _activeMods |= bit;
        else if (isUp) _activeMods &= ~bit;
        return true;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        if (_hookHandle != HHOOK.Null)
        {
            PInvoke.UnhookWindowsHookEx(_hookHandle);
            _hookHandle = HHOOK.Null;
        }
        ClearAll();
    }
}
