using System.Drawing;
using PhoenixWin.Api;
using PhoenixWin.Host;
using PhoenixWin.UI;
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

    [Fact]
    public void LiveHudSnapshot_SplitRenderKeys_DecoupleFramesAndBar()
    {
        var s1 = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            ActiveTitle = "Terminal",
            Gap = 8,
            Workspaces =
            [
                new LiveHudWorkspace { Index = 0, Name = "1", Count = 1, Active = true, Visible = false },
                new LiveHudWorkspace { Index = 1, Name = "2", Count = 0, Active = false, Visible = true },
            ],
            Frames =
            [
                new LiveHudFrame { Id = "F0", X = 0, Y = 0, W = 0.5, H = 1.0, Active = true, Count = 1 },
                new LiveHudFrame { Id = "F1", X = 0.5, Y = 0, W = 0.5, H = 1.0, Active = false, Count = 0 },
            ],
        };

        var s2 = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            ActiveTitle = "Different Title",
            Gap = 8,
            Workspaces =
            [
                new LiveHudWorkspace { Index = 0, Name = "1", Count = 1, Active = true, Visible = false },
                new LiveHudWorkspace { Index = 1, Name = "2", Count = 2, Active = false, Visible = true },
            ],
            Frames =
            [
                new LiveHudFrame { Id = "F0", X = 0, Y = 0, W = 0.5, H = 1.0, Active = true, Count = 1 },
                new LiveHudFrame { Id = "F1", X = 0.5, Y = 0, W = 0.5, H = 1.0, Active = false, Count = 0 },
            ],
        };

        // Title and tag changes must NOT invalidate full-screen background frames key
        Assert.Equal(s1.ComputeFramesRenderKey(), s2.ComputeFramesRenderKey());
        // Bar key MUST change on title/tag change or minute rollover
        Assert.NotEqual(s1.ComputeBarRenderKey(100), s2.ComputeBarRenderKey(100));
        Assert.NotEqual(s1.ComputeBarRenderKey(100), s1.ComputeBarRenderKey(101));

        // Notion mode frames key tracks activeTab, tabs, and taggedTabs while remaining decoupled from bar title/clock
        var n1 = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            Mode = "notion",
            TabBarHeight = 20,
            ActiveTitle = "Tab1",
            Frames =
            [
                new LiveHudFrame
                {
                    Id = "F0", X = 0, Y = 0, W = 1, H = 1, Active = true, Count = 2,
                    ActiveTab = 0, Tabs = ["kitty", "code"], TaggedTabs = [false, true],
                },
            ],
        };
        var n2 = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            Mode = "notion",
            TabBarHeight = 20,
            ActiveTitle = "Different",
            Frames =
            [
                new LiveHudFrame
                {
                    Id = "F0", X = 0, Y = 0, W = 1, H = 1, Active = true, Count = 2,
                    ActiveTab = 0, Tabs = ["kitty", "code"], TaggedTabs = [false, true],
                },
            ],
        };
        var n3 = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            Mode = "notion",
            TabBarHeight = 20,
            ActiveTitle = "Different",
            Frames =
            [
                new LiveHudFrame
                {
                    Id = "F0", X = 0, Y = 0, W = 1, H = 1, Active = true, Count = 2,
                    ActiveTab = 1, Tabs = ["kitty", "code"], TaggedTabs = [true, true],
                },
            ],
        };
        Assert.True(n1.IsNotionMode);
        Assert.Equal(n1.ComputeFramesRenderKey(), n2.ComputeFramesRenderKey());
        Assert.NotEqual(n1.ComputeFramesRenderKey(), n3.ComputeFramesRenderKey());
        Assert.NotEqual(s1.ComputeBarRenderKey(100), n1.ComputeBarRenderKey(100));

        // DPI scaling for 18px logical top bar
        Assert.Equal(18, TopBarForm.ComputeBarHeight(96));
        Assert.Equal(23, TopBarForm.ComputeBarHeight(120));
        Assert.Equal(27, TopBarForm.ComputeBarHeight(144));
        Assert.Equal(36, TopBarForm.ComputeBarHeight(192));
    }

    [Fact]
    public void DesktopBgService_PublishHud_RendersInMemoryAndCleansUp()
    {
        Exception? captured = null;
        string? receivedJson = null;
        var diagLogs = new List<string>();

        var thread = new Thread(() =>
        {
            var tmpDir = Path.Combine(Path.GetTempPath(), "phoenix-win-hud-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tmpDir);
            try
            {
                var displays = new Displays();
                var ledger = new ParkedLedger(tmpDir);
                using var dispatcher = new UiDispatcher();
                using var hook = new KeyboardHook(dispatcher);
                using var winEvents = new WinEvents(dispatcher, ledger);
                using var timers = new TimerService(dispatcher);
                using var modals = new ModalService(displays, dispatcher);
                using var desktopBg = new DesktopBgService(displays);
                desktopBg.DiagnosticLog += msg => diagLogs.Add(msg);
                var storage = new StorageService(tmpDir);
                var batcher = new WindowOpBatcher(displays, ledger);
                var keys = new KeyService(hook);
                var events = new EventService(winEvents);
                var tasks = new TaskService(dispatcher);
                var desktop = new DesktopService(displays, batcher, ledger);
                var phoenix = new PhoenixService(
                    () => { },
                    _ => { },
                    () => { },
                    tmpDir,
                    onPublishHud: json =>
                    {
                        receivedJson = json;
                        desktopBg.PublishHud(json);
                    });

                dispatcher.JsError += ex => captured = ex;

                using var host = new ScriptHost(
                    dispatcher, phoenix, storage, timers, keys, events, tasks, modals, desktop, ledger, displays);

                host.LoadCode("""
                    var m = new Modal();
                    m.appearance = 'hlwm-tab-active';
                    m.text = 'F0 | 1:term';
                    m.appearance = 'notion-tab-active';
                    m.appearance = 'notion-tab-normal';
                    var scr = Screen.main();
                    var scaleVal = scr && typeof scr.scale === 'function' ? scr.scale() : 0;
                    if (scaleVal < 1) throw new Error('Expected Screen.scale() >= 1');
                    Phoenix.publishHud({
                        screen: scr ? scr.identifier() : '',
                        mode: 'notion',
                        tabBarHeight: 20,
                        activeWsIndex: 0,
                        activeWsName: '1',
                        activeTitle: 'kitty',
                        gap: 8,
                        floating: false,
                        paused: false,
                        workspaces: [{ index: 0, name: '1', count: 1, active: true, visible: false }],
                        frames: [
                            { id: 'F0', x: 0, y: 0, w: 0.5, h: 1, active: true, layout: 'max', count: 2, title: 'kitty', activeTab: 0, tabs: ['kitty', 'code'], taggedTabs: [true, false] },
                            { id: 'F1', x: 0.5, y: 0, w: 0.5, h: 1, active: false, layout: 'max', count: 0, title: '', activeTab: 0, tabs: [], taggedTabs: [] }
                        ]
                    });
                """, "hud-test.js");

                // Pump briefly so WinForms OnPaint builds the cached backbuffer in Notion mode
                System.Windows.Forms.Application.DoEvents();

                host.Evaluate("Phoenix.publishHud(null);");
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
        Assert.Null(receivedJson);
        Assert.Contains(diagLogs, m => m.Contains("disabled", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void DesktopBgForm_UnpackScreenPoint_HandlesNegativeMultiMonitorCoordinates()
    {
        static IntPtr Pack(short x, short y)
            => new IntPtr(((long)(ushort)y << 16) | (ushort)x);

        Assert.Equal(new Point(0, 0), DesktopBgForm.UnpackScreenPoint(Pack(0, 0)));
        Assert.Equal(new Point(1920, 1080), DesktopBgForm.UnpackScreenPoint(Pack(1920, 1080)));
        Assert.Equal(new Point(-1920, -1080), DesktopBgForm.UnpackScreenPoint(Pack(-1920, -1080)));
        Assert.Equal(new Point(-1, -1), DesktopBgForm.UnpackScreenPoint(Pack(-1, -1)));
        Assert.Equal(new Point(-500, 240), DesktopBgForm.UnpackScreenPoint(Pack(-500, 240)));
    }

    [Fact]
    public void DesktopBgForm_ResolveFrameHit_HandlesTabsEmptyFramesAndPassthrough()
    {
        var snap = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            Mode = "notion",
            TabBarHeight = 20,
            Frames =
            [
                new LiveHudFrame
                {
                    Id = "F0", X = 0.0, Y = 0.0, W = 0.45, H = 1.0,
                    Active = true, Count = 3, ActiveTab = 0,
                    Tabs = ["term", "code", "browser"],
                },
                new LiveHudFrame
                {
                    Id = "F1", X = 0.55, Y = 0.0, W = 0.45, H = 1.0,
                    Active = false, Count = 0, ActiveTab = 0,
                    Tabs = [],
                },
            ],
        };

        // 150% DPI (144) => tabBarH = 30px; F0 is [0..900), gap is [900..1100), F1 is [1100..2000)
        // Clicking each of the 3 tabs in F0's 30px tab strip
        Assert.Equal(("F0", 0), DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(100, 10)));
        Assert.Equal(("F0", 1), DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(450, 15)));
        Assert.Equal(("F0", 2), DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(850, 25)));

        // Clicking F0 body below tab strip keeps ActiveTab (0)
        Assert.Equal(("F0", 0), DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(850, 200)));

        // Clicking empty frame F1 resolves to F1
        Assert.Equal(("F1", 0), DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(1500, 500)));

        // Clicking gap outside any frame returns null (HTTRANSPARENT pass-through)
        Assert.Null(DesktopBgForm.ResolveFrameHit(snap, 2000, 1000, 144, new Point(1000, 500)));

        // herbstluftwm mode: per-tile title bars (e.g. vertical layout with 2 stacked clients in F0)
        // and tabbed_max title bar (F1 with 2 tabs)
        var hlwmSnap = new LiveHudSnapshot
        {
            Screen = @"\\.\DISPLAY1",
            Mode = "hlwm",
            TabBarHeight = 20,
            Frames =
            [
                new LiveHudFrame
                {
                    Id = "F0", X = 0.0, Y = 0.0, W = 0.45, H = 1.0,
                    Active = true, Layout = "vertical", Count = 2, ActiveTab = 0,
                    Tabs = ["top-term", "bot-term"],
                },
                new LiveHudFrame
                {
                    Id = "F1", X = 0.55, Y = 0.0, W = 0.45, H = 1.0,
                    Active = false, Layout = "max", Count = 2, ActiveTab = 0,
                    Tabs = ["docs", "chat"],
                },
            ],
            TitleBars =
            [
                new LiveHudTitleBar
                {
                    FrameId = "F0", X = 0.0, Y = 0.0, W = 0.45, H = 0.03,
                    TileX = 0.0, TileY = 0.0, TileW = 0.45, TileH = 0.49,
                    Active = true, ActiveTab = 0, TabIndices = [0], Tabs = ["top-term"],
                },
                new LiveHudTitleBar
                {
                    FrameId = "F0", X = 0.0, Y = 0.51, W = 0.45, H = 0.03,
                    TileX = 0.0, TileY = 0.51, TileW = 0.45, TileH = 0.49,
                    Active = false, ActiveTab = 0, TabIndices = [1], Tabs = ["bot-term"],
                },
                new LiveHudTitleBar
                {
                    FrameId = "F1", X = 0.55, Y = 0.0, W = 0.45, H = 0.03,
                    TileX = 0.55, TileY = 0.0, TileW = 0.45, TileH = 1.0,
                    Active = false, ActiveTab = 0, TabIndices = [0, 1], Tabs = ["docs", "chat"],
                },
            ],
        };

        // Clicking top vs bottom client title bar in F0 resolves tabIndex 0 vs 1
        Assert.Equal(("F0", 0), DesktopBgForm.ResolveFrameHit(hlwmSnap, 2000, 1000, 144, new Point(200, 15)));
        Assert.Equal(("F0", 1), DesktopBgForm.ResolveFrameHit(hlwmSnap, 2000, 1000, 144, new Point(200, 520)));
        // Clicking left vs right tab in F1's tabbed_max title bar resolves tabIndex 0 vs 1
        Assert.Equal(("F1", 0), DesktopBgForm.ResolveFrameHit(hlwmSnap, 2000, 1000, 144, new Point(1250, 15)));
        Assert.Equal(("F1", 1), DesktopBgForm.ResolveFrameHit(hlwmSnap, 2000, 1000, 144, new Point(1800, 15)));
    }

    [Fact]
    public void EventService_EmitHudClick_DeliversParsedObjectToJs()
    {
        Exception? captured = null;
        string? receivedKind = null;
        int receivedIndex = -1;
        string? receivedBadge = null;

        var thread = new Thread(() =>
        {
            var tmpDir = Path.Combine(Path.GetTempPath(), "phoenix-win-click-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tmpDir);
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

                host.LoadCode("""
                    globalThis.__lastClick = null;
                    Event.on('hudClick', function (ev) {
                        globalThis.__lastClick = ev;
                    });
                """, "hud-click-test.js");

                events.EmitHudClick("""{"kind":"ws","screen":"\\\\.\\DISPLAY1","index":2}""");
                receivedKind = host.Evaluate("globalThis.__lastClick && globalThis.__lastClick.kind") as string;
                receivedIndex = Convert.ToInt32(host.Evaluate("globalThis.__lastClick ? globalThis.__lastClick.index : -1"));

                events.EmitHudClick("""{"kind":"badge","screen":"\\\\.\\DISPLAY1","badge":"sp"}""");
                receivedBadge = host.Evaluate("globalThis.__lastClick && globalThis.__lastClick.badge") as string;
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
        Assert.Equal("ws", receivedKind);
        Assert.Equal(2, receivedIndex);
        Assert.Equal("sp", receivedBadge);
    }

    [Fact]
    public void ParkedLedger_ClampToWorkAreas_PreservesVisibleAndClampsDisconnected()
    {
        var primary = new Rectangle(0, 0, 1920, 1040);
        var secondary = new Rectangle(1920, 0, 2560, 1400);

        // Window on connected secondary monitor keeps exact pixel geometry
        var onSecondary = new Rectangle(2100, 120, 900, 700);
        Assert.Equal(onSecondary, ParkedLedger.ClampToWorkAreas(onSecondary, [primary, secondary], primary));

        // After secondary monitor is disconnected, rect clamps onto primary work area
        var clamped = ParkedLedger.ClampToWorkAreas(onSecondary, [primary], primary);
        Assert.Equal(900, clamped.Width);
        Assert.Equal(700, clamped.Height);
        Assert.True(clamped.Left >= primary.Left && clamped.Right <= primary.Right);
        Assert.True(clamped.Top >= primary.Top && clamped.Bottom <= primary.Bottom);
    }

    [Fact]
    public void DesktopBgService_ComputeAppBarReservations_HandlesModesHeadersPaddingAndToggle()
    {
        // Disabled via winos-appbar=false -> zero OS reservation in any mode
        var disabled = new LiveHudSnapshot
        {
            Mode = "hlwm",
            WinosAppbar = false,
            Pad = new LiveHudPad { BarTop = 4, BarBottom = 2 },
        };
        Assert.Equal((0, 0), DesktopBgService.ComputeAppBarReservations(disabled, 96));

        // hlwm at 96 DPI (scale 1.0): top = 18 + barTop + barBottom, bottom = 0
        var hlwm = new LiveHudSnapshot
        {
            Mode = "hlwm",
            WinosAppbar = true,
            Pad = new LiveHudPad { BarTop = 4, BarBottom = 2 },
        };
        Assert.Equal((24, 0), DesktopBgService.ComputeAppBarReservations(hlwm, 96));

        // hlwm at 144 DPI (scale 1.5): rowH=27, barTop=6, barBottom=3 -> 36
        Assert.Equal((36, 0), DesktopBgService.ComputeAppBarReservations(hlwm, 144));

        // fnwm top_bar_active: bottom = 18 + barTop + barBottom, top = headerTop only
        var fnwmActive = new LiveHudSnapshot
        {
            Mode = "notion",
            HeaderType = "top_bar_active",
            WinosAppbar = true,
            Pad = new LiveHudPad { BarTop = 3, BarBottom = 1, HeaderTop = 5, HeaderBottom = 2 },
        };
        Assert.Equal((5, 22), DesktopBgService.ComputeAppBarReservations(fnwmActive, 96));

        // fnwm top_bar_overwrite_msplit: 1-row top band + headerTop + headerBottom
        var fnwmOverwrite = new LiveHudSnapshot
        {
            Mode = "notion",
            HeaderType = "top_bar_overwrite_msplit",
            WinosAppbar = true,
            Pad = new LiveHudPad { BarTop = 2, BarBottom = 2, HeaderTop = 4, HeaderBottom = 3 },
        };
        Assert.Equal((25, 22), DesktopBgService.ComputeAppBarReservations(fnwmOverwrite, 96));

        // fnwm top_bar_floating_above & top_bar_floating_below: 2-row top band + headerTop + headerBottom
        var fnwmFloatAbove = new LiveHudSnapshot
        {
            Mode = "notion",
            HeaderType = "top_bar_floating_above",
            WinosAppbar = true,
            Pad = new LiveHudPad { HeaderTop = 4, HeaderBottom = 2 },
        };
        Assert.Equal((42, 18), DesktopBgService.ComputeAppBarReservations(fnwmFloatAbove, 96));

        var fnwmFloatBelow = new LiveHudSnapshot
        {
            Mode = "notion",
            HeaderType = "top_bar_floating_below_msplit",
            WinosAppbar = true,
            Pad = new LiveHudPad { HeaderTop = 4, HeaderBottom = 2 },
        };
        Assert.Equal((42, 18), DesktopBgService.ComputeAppBarReservations(fnwmFloatBelow, 96));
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
