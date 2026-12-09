using System.Drawing;
using PhoenixWin.Api;
using PhoenixWin.Host;
using PhoenixWin.Win32;
using Xunit;

namespace PhoenixWin.Tests;

public sealed class HostTests
{
    [Fact]
    public void Coordinates_Win32ToCocoa_AndBack_RoundTrips()
    {
        int primaryH = 1440;
        var win32Rect = new Rectangle(100, 200, 400, 300);

        var cocoa = Coordinates.Win32ToCocoa(win32Rect, primaryH);
        // Bottom edge in Win32 is 200 + 300 = 500 -> Cocoa y = 1440 - 500 = 940
        Assert.Equal(100, cocoa.X);
        Assert.Equal(940, cocoa.Y);
        Assert.Equal(400, cocoa.Width);
        Assert.Equal(300, cocoa.Height);

        var back = Coordinates.CocoaOriginToWin32TopLeft(cocoa.X, cocoa.Y, 400, 300, primaryH);
        Assert.Equal(100, back.X);
        Assert.Equal(200, back.Y);
    }

    [Fact]
    public void Coordinates_CompensateDwmBorders_ExpandsTargetOutward()
    {
        var targetVisible = new Rectangle(0, 0, 960, 1080);
        // Typical Windows 11 7px left/right/bottom invisible drop shadow
        var winRect = new Rectangle(93, 100, 514, 407);
        var extRect = new Rectangle(100, 100, 500, 400);

        var adjusted = Coordinates.CompensateDwmBorders(targetVisible, winRect, extRect);
        Assert.Equal(-7, adjusted.Left);
        Assert.Equal(0, adjusted.Top);
        Assert.Equal(974, adjusted.Width);
        Assert.Equal(1087, adjusted.Height);
    }

    [Fact]
    public void Coordinates_OutsideAllMonitors_DetectsParking()
    {
        var monitors = new[] { new Rectangle(0, 0, 1920, 1080), new Rectangle(1920, 0, 2560, 1440) };
        Assert.True(Coordinates.IsOutsideAllMonitors(new Rectangle(-25000, -25000, 800, 600), monitors));
        Assert.False(Coordinates.IsOutsideAllMonitors(new Rectangle(100, 100, 800, 600), monitors));
        Assert.True(Coordinates.IsOffscreenSentinel(-30000, -30000));
        Assert.False(Coordinates.IsOffscreenSentinel(10, 20));
    }

    [Fact]
    public void KeyNames_ParsesPhoenixModifiersAndKeys()
    {
        var mods = KeyNames.ParseModifiers(["ctrl", "option", "shift", "cmd"]);
        Assert.Equal(ModMask.Ctrl | ModMask.Alt | ModMask.Shift | ModMask.Win, mods);

        Assert.True(KeyNames.TryParseKey("h", out uint vkH));
        Assert.Equal((uint)'H', vkH);

        // macOS Phoenix 'delete' maps to Backspace (0x08); 'forwardDelete' maps to Delete (0x2E)
        Assert.True(KeyNames.TryParseKey("delete", out uint vkDel));
        Assert.Equal(0x08u, vkDel);
        Assert.True(KeyNames.TryParseKey("forwardDelete", out uint vkFwd));
        Assert.Equal(0x2Eu, vkFwd);

        Assert.True(KeyNames.TryParseKey("f12", out uint vkF12));
        Assert.Equal(0x7Bu, vkF12);
    }

    [Fact]
    public void StorageService_PersistsAndReloadsRawJson()
    {
        var tmpDir = Path.Combine(Path.GetTempPath(), "phoenix-win-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var s1 = new StorageService(tmpDir);
            s1.SetJson("k1", """{"gap":8,"items":[1,2,3]}""");

            var s2 = new StorageService(tmpDir);
            var loaded = s2.GetJson("k1");
            Assert.NotNull(loaded);
            Assert.Contains("\"gap\"", loaded);

            s2.Remove("k1");
            var s3 = new StorageService(tmpDir);
            Assert.Null(s3.GetJson("k1"));
        }
        finally
        {
            if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, recursive: true);
        }
    }

    [Fact]
    public void ScriptHost_ExecutesApiSmokeScriptCleanly()
    {
        Exception? captured = null;
        bool smokeOk = false;

        var thread = new Thread(() =>
        {
            var tmpDir = Path.Combine(Path.GetTempPath(), "phoenix-win-smoke-" + Guid.NewGuid().ToString("N"));
            try
            {
                var displays = new Displays();
                var ledger = new ParkedLedger(tmpDir);
                using var dispatcher = new UiDispatcher();
                using var hook = new KeyboardHook(dispatcher);
                using var winEvents = new WinEvents(dispatcher, ledger);
                using var timers = new TimerService(dispatcher);
                using var modals = new ModalService(displays, dispatcher);
                var storage = new StorageService(tmpDir);
                var batcher = new WindowOpBatcher(displays, ledger);
                var keys = new KeyService(hook);
                var events = new EventService(winEvents);
                var tasks = new TaskService(dispatcher);
                var desktop = new DesktopService(displays, batcher, ledger);
                var phoenix = new PhoenixService(() => { }, _ => { }, () => { }, tmpDir);

                dispatcher.JsError += ex => captured = ex;

                using var host = new ScriptHost(
                    dispatcher, phoenix, storage, timers, keys, events, tasks, modals, desktop, ledger, displays);

                var smokePath = FindUpward("win", "tests", "api-smoke.js");
                Assert.True(File.Exists(smokePath), $"Missing smoke script at {smokePath}");
                host.LoadFile(smokePath);
                smokeOk = host.Evaluate("globalThis.__SMOKE_OK") is true;
            }
            catch (Exception ex)
            {
                captured = ex;
            }
            finally
            {
                if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, recursive: true);
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(captured);
        Assert.True(smokeOk);
    }

    [Fact]
    public void ScriptHost_LoadsRealPhoenixBundleWithoutJsErrors()
    {
        Exception? captured = null;
        string? platform = null;

        var thread = new Thread(() =>
        {
            var tmpDir = Path.Combine(Path.GetTempPath(), "phoenix-win-bundle-" + Guid.NewGuid().ToString("N"));
            try
            {
                var displays = new Displays();
                var ledger = new ParkedLedger(tmpDir);
                using var dispatcher = new UiDispatcher();
                using var hook = new KeyboardHook(dispatcher);
                using var winEvents = new WinEvents(dispatcher, ledger);
                using var timers = new TimerService(dispatcher);
                using var modals = new ModalService(displays, dispatcher);
                var storage = new StorageService(tmpDir);
                var batcher = new WindowOpBatcher(displays, ledger);
                var keys = new KeyService(hook);
                var events = new EventService(winEvents);
                var tasks = new TaskService(dispatcher);
                var desktop = new DesktopService(displays, batcher, ledger);
                var phoenix = new PhoenixService(() => { }, _ => { }, () => { }, tmpDir);

                dispatcher.JsError += ex => captured = ex;

                using var host = new ScriptHost(
                    dispatcher, phoenix, storage, timers, keys, events, tasks, modals, desktop, ledger, displays);

                var bundlePath = FindUpward(".phoenix.js");
                Assert.True(File.Exists(bundlePath), $"Missing bundle at {bundlePath}");
                host.LoadFile(bundlePath);
                platform = host.Evaluate("Phoenix.platform") as string;

                // Pump WinForms message loop for 250ms so Timer.after(0.05, ...) and syncExistingWindows() execute!
                var sw = System.Diagnostics.Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < 250 && captured is null)
                {
                    System.Windows.Forms.Application.DoEvents();
                    Thread.Sleep(10);
                }

                int openForms = System.Windows.Forms.Application.OpenForms.Count;
                Assert.True(openForms > 0, $"Expected at least 1 ModalForm (HUD/Toast) open after startup timer, got {openForms}. screens={displays.All().Count}, windows={desktop.AllWindows(false).Length}");
            }
            catch (Exception ex)
            {
                captured = ex;
            }
            finally
            {
                if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, recursive: true);
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(captured);
        Assert.Equal("windows", platform);
    }

    private static string FindUpward(params string[] relativeParts)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine([dir.FullName, .. relativeParts]);
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        return Path.Combine(relativeParts);
    }
}
