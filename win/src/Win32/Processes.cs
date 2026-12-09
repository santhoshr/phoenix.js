using System.Diagnostics;
using Microsoft.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.System.Threading;

namespace PhoenixWin.Win32;

public sealed record ProcessIdentity(uint Pid, string Name, string ExeFileName, string FullPath);

/// <summary>
/// Resolves Windows process identities, launches apps by name/exe/App Paths/Start Menu,
/// and watches process termination for appDidTerminate.
/// </summary>
public sealed class Processes
{
    public static ProcessIdentity? GetIdentity(uint pid)
    {
        if (pid == 0) return null;
        string fullPath = QueryFullImagePath(pid);
        if (string.IsNullOrEmpty(fullPath))
        {
            try
            {
                using var p = Process.GetProcessById((int)pid);
                var name = p.ProcessName;
                return new ProcessIdentity(pid, name, name + ".exe", string.Empty);
            }
            catch
            {
                return null;
            }
        }

        string exeFile = Path.GetFileName(fullPath);
        string stem = Path.GetFileNameWithoutExtension(fullPath);
        return new ProcessIdentity(pid, stem, exeFile, fullPath);
    }

    public static bool IsProcessAlive(uint pid)
    {
        try
        {
            using var p = Process.GetProcessById((int)pid);
            return !p.HasExited;
        }
        catch
        {
            return false;
        }
    }

    public static uint? FindPidByName(string query)
    {
        if (string.IsNullOrWhiteSpace(query)) return null;
        var clean = query.Trim();
        var stem = clean.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
            ? clean[..^4]
            : clean;

        // Prefer a PID that owns at least one manageable window.
        var manageablePids = new HashSet<uint>();
        foreach (var hwnd in WindowInfo.EnumerateManageableWindows())
        {
            manageablePids.Add(WindowInfo.GetEffectiveProcessId(hwnd));
        }

        foreach (var pid in manageablePids)
        {
            var id = GetIdentity(pid);
            if (id is null) continue;
            if (string.Equals(id.Name, stem, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(id.ExeFileName, clean, StringComparison.OrdinalIgnoreCase))
            {
                return pid;
            }
        }

        // Fallback: any running process matching the stem (e.g. phoenix-win itself)
        try
        {
            var procs = Process.GetProcessesByName(stem);
            if (procs.Length > 0)
            {
                uint pid = (uint)procs[0].Id;
                foreach (var p in procs) p.Dispose();
                return pid;
            }
        }
        catch { }

        return null;
    }

    public static uint? LaunchApp(string nameOrPath)
    {
        if (string.IsNullOrWhiteSpace(nameOrPath)) return null;
        var target = ResolveLaunchTarget(nameOrPath.Trim());
        if (string.IsNullOrEmpty(target)) return null;

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = target,
                UseShellExecute = true,
            };
            using var proc = Process.Start(psi);
            return proc is not null ? (uint)proc.Id : null;
        }
        catch
        {
            return null;
        }
    }

    private static string? ResolveLaunchTarget(string name)
    {
        if (File.Exists(name)) return name;

        string exeName = name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name : name + ".exe";

        // 1. Registry App Paths (HKCU then HKLM)
        var appPath = LookupAppPaths(Registry.CurrentUser, exeName)
                      ?? LookupAppPaths(Registry.LocalMachine, exeName);
        if (!string.IsNullOrEmpty(appPath) && File.Exists(appPath)) return appPath;

        // 2. PATH search
        var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var dir in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                var candidate = Path.Combine(dir.Trim(), exeName);
                if (File.Exists(candidate)) return candidate;
            }
            catch { }
        }

        // 3. Start Menu shortcuts (.lnk) matching display name
        var lnk = FindStartMenuShortcut(name);
        if (!string.IsNullOrEmpty(lnk)) return lnk;

        // 4. Fallback: let ShellExecute try the raw string (handles wt.exe, explorer, URIs, etc.)
        return name;
    }

    private static string? LookupAppPaths(RegistryKey root, string exeName)
    {
        try
        {
            using var key = root.OpenSubKey($@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exeName}");
            return key?.GetValue(null) as string;
        }
        catch
        {
            return null;
        }
    }

    private static string? FindStartMenuShortcut(string name)
    {
        string[] roots =
        [
            Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu),
        ];
        foreach (var root in roots)
        {
            if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
            try
            {
                foreach (var file in Directory.EnumerateFiles(root, "*.lnk", SearchOption.AllDirectories))
                {
                    var stem = Path.GetFileNameWithoutExtension(file);
                    if (string.Equals(stem, name, StringComparison.OrdinalIgnoreCase))
                    {
                        return file;
                    }
                }
            }
            catch { }
        }
        return null;
    }

    private static unsafe string QueryFullImagePath(uint pid)
    {
        var hProc = PInvoke.OpenProcess(PROCESS_ACCESS_RIGHTS.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (hProc == HANDLE.Null) return string.Empty;
        try
        {
            var buf = stackalloc char[1024];
            uint size = 1024;
            if (PInvoke.QueryFullProcessImageName(hProc, PROCESS_NAME_FORMAT.PROCESS_NAME_WIN32, new PWSTR(buf), &size))
            {
                return new string(buf, 0, (int)size);
            }
            return string.Empty;
        }
        finally
        {
            PInvoke.CloseHandle(hProc);
        }
    }
}
