using Windows.Win32;

namespace PhoenixWin.Win32;

[Flags]
public enum ModMask : byte
{
    None = 0,
    Ctrl = 1 << 0,
    Alt = 1 << 1,
    Shift = 1 << 2,
    Win = 1 << 3,
}

/// <summary>
/// Translates Phoenix key names and modifier lists into Win32 Virtual-Key codes and ModMask.
/// </summary>
public static class KeyNames
{
    private static readonly Dictionary<string, uint> NamedKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        ["space"] = 0x20,
        ["return"] = 0x0D,
        ["enter"] = 0x0D,
        ["keypadenter"] = 0x0D,
        ["escape"] = 0x1B,
        ["esc"] = 0x1B,
        ["tab"] = 0x09,
        // Phoenix's 'delete' is macOS Backspace; 'forwardDelete' is Forward Delete.
        ["delete"] = 0x08,
        ["backspace"] = 0x08,
        ["forwarddelete"] = 0x2E,
        ["left"] = 0x25,
        ["up"] = 0x26,
        ["right"] = 0x27,
        ["down"] = 0x28,
        ["home"] = 0x24,
        ["end"] = 0x23,
        ["pageup"] = 0x21,
        ["pagedown"] = 0x22,
        ["help"] = 0x2D, // Insert
        ["insert"] = 0x2D,

        // Punctuation (US layout fallback; VkKeyScanExW handles active keyboard layout first)
        ["`"] = 0xC0,
        ["grave"] = 0xC0,
        ["-"] = 0xBD,
        ["minus"] = 0xBD,
        ["="] = 0xBB,
        ["equal"] = 0xBB,
        ["["] = 0xDB,
        ["]"] = 0xDD,
        ["\\"] = 0xDC,
        [";"] = 0xBA,
        ["'"] = 0xDE,
        [","] = 0xBC,
        ["."] = 0xBE,
        ["/"] = 0xBF,

        // Function keys F1..F24
        ["f1"] = 0x70, ["f2"] = 0x71, ["f3"] = 0x72, ["f4"] = 0x73,
        ["f5"] = 0x74, ["f6"] = 0x75, ["f7"] = 0x76, ["f8"] = 0x77,
        ["f9"] = 0x78, ["f10"] = 0x79, ["f11"] = 0x7A, ["f12"] = 0x7B,
        ["f13"] = 0x7C, ["f14"] = 0x7D, ["f15"] = 0x7E, ["f16"] = 0x7F,
        ["f17"] = 0x80, ["f18"] = 0x81, ["f19"] = 0x82, ["f20"] = 0x83,
        ["f21"] = 0x84, ["f22"] = 0x85, ["f23"] = 0x86, ["f24"] = 0x87,

        // Numpad
        ["keypad0"] = 0x60, ["keypad1"] = 0x61, ["keypad2"] = 0x62, ["keypad3"] = 0x63,
        ["keypad4"] = 0x64, ["keypad5"] = 0x65, ["keypad6"] = 0x66, ["keypad7"] = 0x67,
        ["keypad8"] = 0x68, ["keypad9"] = 0x69,
        ["keypad*"] = 0x6A, ["keypad+"] = 0x6B, ["keypad-"] = 0x6D,
        ["keypad."] = 0x6E, ["keypad/"] = 0x6F,
    };

    public static ModMask ParseModifiers(IEnumerable<string>? modifiers)
    {
        if (modifiers is null) return ModMask.None;
        var mask = ModMask.None;
        foreach (var raw in modifiers)
        {
            if (string.IsNullOrWhiteSpace(raw)) continue;
            switch (raw.Trim().ToLowerInvariant())
            {
                case "ctrl":
                case "control":
                case "c":
                    mask |= ModMask.Ctrl;
                    break;
                case "alt":
                case "option":
                case "a":
                    mask |= ModMask.Alt;
                    break;
                case "shift":
                case "s":
                    mask |= ModMask.Shift;
                    break;
                case "cmd":
                case "command":
                case "win":
                case "super":
                case "m":
                case "w":
                    mask |= ModMask.Win;
                    break;
            }
        }
        return mask;
    }

    public static bool TryParseKey(string key, out uint vk)
    {
        vk = 0;
        if (string.IsNullOrWhiteSpace(key)) return false;
        var trimmed = key.Trim();

        if (trimmed.Length == 1)
        {
            char c = trimmed[0];
            if (c is >= 'a' and <= 'z')
            {
                vk = (uint)char.ToUpperInvariant(c);
                return true;
            }
            if (c is >= 'A' and <= 'Z' or >= '0' and <= '9')
            {
                vk = c;
                return true;
            }

            // Layout-aware punctuation lookup via VkKeyScanExW
            var hkl = PInvoke.GetKeyboardLayout(0);
            short scan = PInvoke.VkKeyScanEx(c, hkl);
            if (scan != -1)
            {
                vk = (uint)(scan & 0xFF);
                return true;
            }
        }

        return NamedKeys.TryGetValue(trimmed, out vk);
    }
}
