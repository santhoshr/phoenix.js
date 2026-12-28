import { isLinux, isWindows, runShell } from './platform';
import { STATE } from './state';
import { parseRgbHex } from './themes';
import type { DynamicThemeSource } from './types/wm';

let macSamplerBin: string | null | undefined = undefined;
let linuxNativeSamplerOk: boolean | undefined = undefined;
let samplingInFlight = false;
let pendingProbe: {
  source: DynamicThemeSource;
  win: Window | null;
  app: App | null;
  onUpdate?: () => void;
} | null = null;
let lastWindowSampleMs = 0;
let windowDebounceTimer: number | null = null;
let pollTimer: number | null = null;
let cachedOnUpdate: (() => void) | null = null;

export function isDynamicThemeActive(): boolean {
  return STATE.fakeNotionWM ? STATE.fnwmTheme === 'dynamic' : STATE.hlwmTheme === 'dynamic';
}

function normalizeHex(raw: string | null | undefined): string | null {
  const rgb = parseRgbHex(raw);
  if (!rgb) return null;
  const hx = (n: number): string => (n < 16 ? '0' + n.toString(16) : n.toString(16));
  return `#${hx(rgb[0])}${hx(rgb[1])}${hx(rgb[2])}`;
}

function parseSamplerOutput(out: string): { hex: string | null; isDark: boolean | null } {
  const line = (out || '').trim().split(/\r?\n/).pop() || '';
  const parts = line.trim().split(/\s+/);
  const hex = normalizeHex(parts[0]);
  let isDark: boolean | null = null;
  if (parts[1] === 'dark' || parts[1] === '1') isDark = true;
  else if (parts[1] === 'light' || parts[1] === '0') isDark = false;
  return { hex, isDark };
}

function applySampledResult(
  hex: string | null,
  isDark: boolean | null,
  onUpdate?: () => void
): void {
  let changed = false;
  if (hex && hex !== STATE.dynamicAccentHex) {
    STATE.dynamicAccentHex = hex;
    changed = true;
  }
  if (isDark !== null && isDark !== STATE.dynamicIsDark) {
    STATE.dynamicIsDark = isDark;
    changed = true;
  }
  if (changed && onUpdate) {
    try {
      onUpdate();
    } catch (e) {}
  }
}

function buildMacJxaScript(
  mode: DynamicThemeSource,
  rect: Rectangle | null
): string {
  const rEsc = rect
    ? JSON.stringify({
        x: Math.round(rect.x + Math.min(12, rect.width * 0.1)),
        y: Math.round(rect.y + Math.min(28, rect.height * 0.2)),
        w: Math.max(16, Math.round(rect.width - Math.min(24, rect.width * 0.2))),
        h: Math.max(24, Math.min(180, Math.round(rect.height - Math.min(40, rect.height * 0.25)))),
      })
    : 'null';

  return [
    "ObjC.import('AppKit');",
    "ObjC.import('ImageIO');",
    "ObjC.import('CoreGraphics');",
    'function hx(n){n=Math.max(0,Math.min(255,Math.round(n)));return (n<16?"0":"")+n.toString(16);}',
    'function toHex(r,g,b){return "#"+hx(r)+hx(g)+hx(b);}',
    'function isDarkMode(){',
    '  try{var d=$.NSUserDefaults.standardUserDefaults.stringForKey("AppleInterfaceStyle");var u=d?ObjC.unwrap(d):null;return !!(u&&String(u).toLowerCase()==="dark");}catch(e){return true;}',
    '}',
    'function systemAccent(){',
    '  try{',
    '    var c=$.NSColor.controlAccentColor.colorUsingColorSpace($.NSColorSpace.sRGBColorSpace);',
    '    if(c) return toHex(c.redComponent*255,c.greenComponent*255,c.blueComponent*255);',
    '  }catch(e){}',
    '  return "#007aff";',
    '}',
    'function qByte(v){return Math.min(255,Math.round((Math.max(0,Math.min(1,v))*255)/8)*8);}',
    'function sampleRep(rep,stepTarget){',
    '  if(!rep) return null;',
    '  try{',
    '    var pw=Number(rep.pixelsWide),ph=Number(rep.pixelsHigh);',
    '    if(!pw||!ph||pw<=0||ph<=0) return null;',
    '    var sx=Math.max(1,Math.floor(pw/stepTarget)),sy=Math.max(1,Math.floor(ph/stepTarget));',
    '    var B=24,bw=new Array(B),br=new Array(B),bg=new Array(B),bb=new Array(B);',
    '    for(var k=0;k<B;k++){bw[k]=0;br[k]=0;bg[k]=0;bb[k]=0;}',
    '    var sumR=0,sumG=0,sumB=0,cnt=0,nonBlk=0;',
    '    for(var y=Math.floor(sy/2);y<ph;y+=sy){for(var x=Math.floor(sx/2);x<pw;x+=sx){',
    '      var col=rep.colorAtXY(x,y);if(!col) continue;',
    '      if(col.alphaComponent<0.5) continue;',
    '      var r=col.redComponent,g=col.greenComponent,b=col.blueComponent;',
    '      if(r>0.02||g>0.02||b>0.02) nonBlk++;',
    '      var mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,l=(mx+mn)/2;',
    '      var sat=d===0?0:(l>0.5?d/(2-mx-mn):d/(mx+mn));',
    '      sumR+=r;sumG+=g;sumB+=b;cnt++;',
    '      if(sat>=0.14&&l>=0.10&&l<=0.90){',
    '        var hue=0;if(d>0){if(mx===r) hue=(g-b)/d+(g<b?6:0);else if(mx===g) hue=(b-r)/d+2;else hue=(r-g)/d+4;hue/=6;}',
    '        var idx=Math.max(0,Math.min(B-1,Math.floor(hue*B)%B));',
    '        var w=sat*sat*Math.max(0.05,1-Math.abs(l-0.5)*1.6);',
    '        bw[idx]+=w;br[idx]+=r*w;bg[idx]+=g*w;bb[idx]+=b*w;',
    '      }',
    '    }}',
    '    if(cnt===0||nonBlk===0) return null;',
    '    var bi=-1,bsw=0;for(var i=0;i<B;i++){var p=(i+B-1)%B,n=(i+1)%B,sw=bw[i]+0.35*(bw[p]+bw[n]);if(sw>bsw){bsw=sw;bi=i;}}',
    '    if(bi>=0&&bw[bi]>=Math.max(0.25,cnt*0.008)){var p=(bi+B-1)%B,n=(bi+1)%B,tw=bw[bi]+0.35*(bw[p]+bw[n]);return toHex(qByte((br[bi]+0.35*(br[p]+br[n]))/tw),qByte((bg[bi]+0.35*(bg[p]+bg[n]))/tw),qByte((bb[bi]+0.35*(bb[p]+bb[n]))/tw));}',
    '    return toHex(qByte(sumR/cnt),qByte(sumG/cnt),qByte(sumB/cnt));',
    '  }catch(e){}',
    '  return null;',
    '}',
    'function sampleWallpaper(){',
    '  try{',
    '    var scr=$.NSScreen.mainScreen;if(!scr) return null;',
    '    var url=$.NSWorkspace.sharedWorkspace.desktopImageURLForScreen(scr);',
    '    if(!url) return null;',
    '    var src=$.CGImageSourceCreateWithURL(url,$());if(!src) return null;',
    '    var opts=$({kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:32,kCGImageSourceCreateThumbnailWithTransform:true});',
    '    var cg=$.CGImageSourceCreateThumbnailAtIndex(src,0,opts);if(!cg) return null;',
    '    return sampleRep($.NSBitmapImageRep.alloc.initWithCGImage(cg),24);',
    '  }catch(e){return null;}',
    '}',
    'function sampleWindow(rc){',
    '  if(!rc) return null;',
    '  try{',
    '    var cg=$.CGWindowListCreateImage($.CGRectMake(rc.x,rc.y,rc.w,rc.h),$.kCGWindowListOptionOnScreenOnly,$.kCGNullWindowID,$.kCGWindowImageDefault);',
    '    if(!cg) return null;',
    '    return sampleRep($.NSBitmapImageRep.alloc.initWithCGImage(cg),16);',
    '  }catch(e){return null;}',
    '}',
    `var mode=${JSON.stringify(mode)};`,
    `var rc=${rEsc};`,
    'var dark=isDarkMode()?"dark":"light";',
    'var hex=null;',
    'if(mode==="accent"){hex=systemAccent();}',
    'else if(mode==="wallpaper"||mode==="auto"){hex=sampleWallpaper()||systemAccent();}',
    'else if(mode==="window"){hex=sampleWindow(rc)||systemAccent();}',
    '(hex||systemAccent())+" "+dark;',
  ].join('\n');
}

function buildWindowsPsScript(
  mode: DynamicThemeSource,
  rect: Rectangle | null
): string {
  const rx = rect ? Math.round(rect.x) : 0;
  const ry = rect ? Math.round(rect.y) : 0;
  const rw = rect ? Math.max(16, Math.round(rect.width)) : 0;
  const rh = rect ? Math.max(8, Math.min(36, Math.round(rect.height))) : 0;
  return [
    'Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue',
    '$p = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"',
    '$lt = (Get-ItemProperty -Path $p -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme',
    '$pol = if ($lt -eq 1) { "light" } else { "dark" }',
    'function Get-SysAccent {',
    '  $v = (Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\DWM" -Name AccentColor -ErrorAction SilentlyContinue).AccentColor',
    '  if ($null -ne $v) { $r=$v -band 0xFF; $g=($v -shr 8) -band 0xFF; $b=($v -shr 16) -band 0xFF; return ("#{0:x2}{1:x2}{2:x2}" -f $r,$g,$b) }',
    '  return "#0078d4"',
    '}',
    'function Sample-Bmp($bmp, $tw, $th) {',
    '  if ($null -eq $bmp) { return $null }',
    '  try {',
    '    $sm = New-Object System.Drawing.Bitmap $tw, $th',
    '    $gr = [System.Drawing.Graphics]::FromImage($sm)',
    '    $gr.DrawImage($bmp, 0, 0, $tw, $th)',
    '    $gr.Dispose()',
    '    $bestS=-1.0; $br=0; $bg=0; $bb=0; $sr=0; $sg=0; $sb=0; $cnt=0',
    '    for ($y=0; $y -lt $th; $y++) { for ($x=0; $x -lt $tw; $x++) {',
    '      $c = $sm.GetPixel($x, $y); if ($c.A -lt 128) { continue }',
    '      $sat = $c.GetSaturation(); $l = $c.GetBrightness()',
    '      $sr+=$c.R; $sg+=$c.G; $sb+=$c.B; $cnt++',
    '      $sc = $sat * (1.0 - [Math]::Abs($l - 0.5) * 1.5)',
    '      if ($sc -gt $bestS) { $bestS=$sc; $br=$c.R; $bg=$c.G; $bb=$c.B }',
    '    }}',
    '    $sm.Dispose()',
    '    if ($bestS -gt 0.12) { return ("#{0:x2}{1:x2}{2:x2}" -f $br,$bg,$bb) }',
    '    if ($cnt -gt 0) { return ("#{0:x2}{1:x2}{2:x2}" -f [int]($sr/$cnt),[int]($sg/$cnt),[int]($sb/$cnt)) }',
    '  } catch {}',
    '  return $null',
    '}',
    'function Sample-Wallpaper {',
    '  $wp = (Get-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name WallPaper -ErrorAction SilentlyContinue).WallPaper',
    '  if (-not $wp -or -not (Test-Path $wp)) { $wp = Join-Path $env:APPDATA "Microsoft\\Windows\\Themes\\TranscodedWallpaper" }',
    '  if ($wp -and (Test-Path $wp)) { try { $b=[System.Drawing.Image]::FromFile($wp); $h=Sample-Bmp $b 24 24; $b.Dispose(); return $h } catch {} }',
    '  return $null',
    '}',
    `function Sample-Window { if (${rw} -le 0 -or ${rh} -le 0) { return $null }; try { $b=New-Object System.Drawing.Bitmap ${rw},${rh}; $g=[System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${rx},${ry},0,0,$b.Size); $g.Dispose(); $h=Sample-Bmp $b 24 8; $b.Dispose(); return $h } catch { return $null } }`,
    `$mode = "${mode}"`,
    '$hex = $null',
    'if ($mode -eq "accent") { $hex = Get-SysAccent }',
    'elseif ($mode -eq "wallpaper" -or $mode -eq "auto") { $hex = Sample-Wallpaper; if (-not $hex) { $hex = Get-SysAccent } }',
    'elseif ($mode -eq "window") { $hex = Sample-Window; if (-not $hex) { $hex = Get-SysAccent } }',
    'if (-not $hex) { $hex = Get-SysAccent }',
    'Write-Output "$hex $pol"',
  ].join('\n');
}

function buildLinuxShellScript(mode: DynamicThemeSource, rect: Rectangle | null): string {
  const geom =
    rect && rect.width >= 16 && rect.height >= 16
      ? `${Math.max(0, Math.round(rect.x + Math.min(12, rect.width * 0.1)))},${Math.max(0, Math.round(rect.y + Math.min(28, rect.height * 0.2)))} ${Math.max(16, Math.round(rect.width - Math.min(24, rect.width * 0.2)))}x${Math.max(24, Math.min(180, Math.round(rect.height - Math.min(40, rect.height * 0.25))))}`
      : '';
  return [
    'pol="dark"',
    'if command -v gsettings >/dev/null 2>&1; then',
    '  cs="$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null || true)"',
    '  case "$cs" in *light*|*default*) pol="light" ;; esac',
    'elif command -v dconf >/dev/null 2>&1; then',
    '  cs="$(dconf read /org/gnome/desktop/interface/color-scheme 2>/dev/null || true)"',
    '  case "$cs" in *light*) pol="light" ;; esac',
    'fi',
    'sys_accent="${PHOENIX_ACCENT:-}"',
    'if [ -z "$sys_accent" ]; then',
    '  ac=""',
    '  if command -v gsettings >/dev/null 2>&1; then',
    '    ac="$(gsettings get org.gnome.desktop.interface accent-color 2>/dev/null | tr -d "\'" || true)"',
    '  elif command -v dconf >/dev/null 2>&1; then',
    '    ac="$(dconf read /org/gnome/desktop/interface/accent-color 2>/dev/null | tr -d "\'" || true)"',
    '  fi',
    '  case "$ac" in',
    '    blue) sys_accent="#3584e4" ;; teal) sys_accent="#2190a4" ;; green) sys_accent="#3a944a" ;;',
    '    yellow) sys_accent="#c88800" ;; orange) sys_accent="#ed5b00" ;; red) sys_accent="#e62d42" ;;',
    '    pink) sys_accent="#d56199" ;; purple) sys_accent="#9141ac" ;; slate) sys_accent="#6f8396" ;;',
    '  esac',
    'fi',
    'hex=""',
    `mode="${mode}"`,
    `geom="${geom}"`,
    'if [ "$mode" = "window" ] && [ -n "$geom" ] && command -v grim >/dev/null 2>&1 && command -v python3 >/dev/null 2>&1; then',
    '  hex="$(grim -g "$geom" -t ppm - 2>/dev/null | python3 -c "import sys; d=sys.stdin.buffer.read(); i=2; toks=[]\nwhile len(toks)<3 and i<len(d):\n while i<len(d) and d[i] in b\' \\t\\r\\n\': i+=1\n if i<len(d) and d[i]==35:\n  while i<len(d) and d[i]!=10: i+=1\n  continue\n s=i\n while i<len(d) and d[i] not in b\' \\t\\r\\n#\': i+=1\n toks.append(int(d[s:i]))\nif len(toks)!=3: sys.exit(0)\nw,h,_=toks; raw=d[i+1:i+1+w*h*3]; B=24; bw=[0.0]*B; br=[0.0]*B; bg=[0.0]*B; bb=[0.0]*B; sr=sg=sb=cnt=nb=0\nfor ty in range(16):\n y=(ty*h)//16; row=y*w*3\n for tx in range(24):\n  x=(tx*w)//24; p=row+x*3\n  if p+2>=len(raw): continue\n  r,g,b=raw[p]/255,raw[p+1]/255,raw[p+2]/255\n  if r>0.02 or g>0.02 or b>0.02: nb+=1\n  mx=max(r,g,b); mn=min(r,g,b); df=mx-mn; l=(mx+mn)/2; sat=0 if df==0 else (df/(2-mx-mn) if l>0.5 else df/(mx+mn)); sr+=r; sg+=g; sb+=b; cnt+=1\n  if sat>=0.14 and 0.10<=l<=0.90:\n   hue=0 if df==0 else (((g-b)/df+(6 if g<b else 0)) if mx==r else (((b-r)/df+2) if mx==g else ((r-g)/df+4)))/6\n   k=int(hue*B)%B; wt=sat*sat*max(0.05,1-abs(l-0.5)*1.6); bw[k]+=wt; br[k]+=r*wt; bg[k]+=g*wt; bb[k]+=b*wt\nif cnt==0 or nb==0: sys.exit(0)\nq=lambda v: min(255,int(round(max(0,min(1,v))*255/8)*8))\nbi=-1; bsw=0\nfor k in range(B):\n sw=bw[k]+0.35*(bw[(k-1)%B]+bw[(k+1)%B])\n if sw>bsw: bsw=sw; bi=k\nif bi>=0 and bw[bi]>=max(0.25,cnt*0.008):\n p,n=(bi-1)%B,(bi+1)%B; tw=bw[bi]+0.35*(bw[p]+bw[n])\n print(\\"#%02x%02x%02x\\"%(q((br[bi]+0.35*(br[p]+br[n]))/tw),q((bg[bi]+0.35*(bg[p]+bg[n]))/tw),q((bb[bi]+0.35*(bb[p]+bb[n]))/tw)))\nelse:\n print(\\"#%02x%02x%02x\\"%(q(sr/cnt),q(sg/cnt),q(sb/cnt)))" 2>/dev/null || true)"',
    'fi',
    'if [ -z "$hex" ] && { [ "$mode" = "wallpaper" ] || [ "$mode" = "auto" ]; }; then',
    '  wp="${PHOENIX_WALLPAPER:-}"',
    '  if [ -z "$wp" ]; then',
    '    wp="$(ps -eo args= 2>/dev/null | sed -n "s/.*swaybg.* -i \\([^ ]*\\).*/\\1/p" | tail -n 1 || true)"',
    '  fi',
    '  if [ -z "$wp" ] && command -v swww >/dev/null 2>&1; then',
    '    wp="$(swww query 2>/dev/null | sed -n "s/.*image: //p" | head -n 1 || true)"',
    '  fi',
    '  if [ -n "$wp" ] && [ -f "$wp" ]; then',
    '    if command -v magick >/dev/null 2>&1; then',
    '      hex="$(magick "$wp" -resize 16x16! -colors 4 -format "%c" histogram:info: 2>/dev/null | grep -oE "#[0-9A-Fa-f]{6}" | head -n 1 || true)"',
    '    elif command -v convert >/dev/null 2>&1; then',
    '      hex="$(convert "$wp" -resize 16x16! -colors 4 -format "%c" histogram:info: 2>/dev/null | grep -oE "#[0-9A-Fa-f]{6}" | head -n 1 || true)"',
    '    fi',
    '  fi',
    'fi',
    'if [ -z "$hex" ]; then hex="${sys_accent:-#3584e4}"; fi',
    'printf "%s %s\\n" "$hex" "$pol"',
  ].join('\n');
}

function runPlatformProbe(
  source: DynamicThemeSource,
  win: Window | null,
  app: App | null,
  onUpdate?: () => void
): void {
  if (samplingInFlight) {
    pendingProbe = { source, win, app, onUpdate };
    return;
  }

  let pid = 0;
  let rect: Rectangle | null = null;
  try {
    const a = (win ? win.app() : null) || app || App.focused();
    if (a) {
      try {
        pid = Number(a.processIdentifier() || 0);
      } catch (e) {}
    }
    const w = win || Window.focused();
    if (w) {
      rect = w.frame();
    }
  } catch (e) {}

  samplingInFlight = true;
  const finish = (task: Task): void => {
    samplingInFlight = false;
    const { hex, isDark } = parseSamplerOutput(String(task?.output || ''));
    applySampledResult(hex, isDark, onUpdate);
    if (pendingProbe) {
      const next = pendingProbe;
      pendingProbe = null;
      if (isDynamicThemeActive()) {
        runPlatformProbe(next.source, next.win, next.app, next.onUpdate);
      }
    }
  };

  try {
    if (isWindows()) {
      const ps = buildWindowsPsScript(source, rect);
      Task.run(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
        finish
      );
    } else if (isLinux()) {
      const rectArg = rect
        ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}`
        : '';
      if (linuxNativeSamplerOk !== false) {
        Task.run('/proc/self/exe', ['--sample-accent', source, rectArg], (task) => {
          const parsed = parseSamplerOutput(String(task?.output || ''));
          if (task && task.status === 0 && parsed.hex) {
            linuxNativeSamplerOk = true;
            finish(task);
            return;
          }
          linuxNativeSamplerOk = false;
          const sh = buildLinuxShellScript(source, rect);
          Task.run('/bin/sh', ['-c', sh], finish);
        });
      } else {
        const sh = buildLinuxShellScript(source, rect);
        Task.run('/bin/sh', ['-c', sh], finish);
      }
    } else {
      const invokeMac = (bin: string | null) => {
        if (bin) {
          const rectArg = rect
            ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}`
            : '';
          Task.run(
            bin,
            ['--sample-accent', source, rectArg, String(pid || 0)],
            finish
          );
          return;
        }
        const jxa = buildMacJxaScript(source, rect);
        Task.run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', jxa], finish);
      };
      if (macSamplerBin !== undefined) {
        invokeMac(macSamplerBin);
      } else {
        runShell(
          'for BIN in "$HOME/.local/bin/phoenix-hlwm-bg" /opt/homebrew/bin/phoenix-hlwm-bg /usr/local/bin/phoenix-hlwm-bg; do ' +
            '  if [ -x "$BIN" ]; then printf "%s" "$BIN"; exit 0; fi; ' +
            'done; ' +
            'command -v phoenix-hlwm-bg 2>/dev/null || true',
          (task) => {
            const found = String(task?.output || '').trim();
            macSamplerBin = found || null;
            invokeMac(macSamplerBin);
          }
        );
      }
    }
  } catch (e) {
    samplingInFlight = false;
  }
}

export function refreshDynamicTheme(opts?: {
  reason?: 'init' | 'cmd' | 'focus' | 'poll';
  win?: Window | null;
  app?: App | null;
  force?: boolean;
  onUpdate?: () => void;
}): void {
  const onUpdate = opts?.onUpdate || cachedOnUpdate || undefined;
  if (opts?.onUpdate) cachedOnUpdate = opts.onUpdate;
  if (!isDynamicThemeActive()) return;

  const source = STATE.dynamicThemeSource || 'auto';
  const reason = opts?.reason || 'cmd';

  if (reason === 'focus') {
    if (source === 'auto' || source === 'accent' || source === 'wallpaper') {
      return;
    }
    if (source === 'window') {
      const now = Date.now();
      if (windowDebounceTimer !== null) {
        try {
          Timer.off(windowDebounceTimer);
        } catch (e) {}
        windowDebounceTimer = null;
      }
      const waitMs = Math.max(120, 600 - (now - lastWindowSampleMs));
      windowDebounceTimer = Timer.after(waitMs / 1000, () => {
        windowDebounceTimer = null;
        if (!isDynamicThemeActive() || STATE.dynamicThemeSource !== 'window') return;
        lastWindowSampleMs = Date.now();
        runPlatformProbe('window', opts?.win || null, opts?.app || null, onUpdate);
      });
      return;
    }
  }

  if (source === 'window') {
    lastWindowSampleMs = Date.now();
  }
  runPlatformProbe(source, opts?.win || null, opts?.app || null, onUpdate);
}

export function syncDynamicThemePoller(onUpdate: () => void): void {
  cachedOnUpdate = onUpdate;
  const active = isDynamicThemeActive();
  const source = STATE.dynamicThemeSource || 'auto';
  const wantsPoll = active && (source === 'auto' || source === 'accent' || source === 'wallpaper');

  if (!wantsPoll) {
    if (pollTimer !== null) {
      try {
        Timer.off(pollTimer);
      } catch (e) {}
      pollTimer = null;
    }
    return;
  }

  if (pollTimer === null) {
    pollTimer = Timer.every(30, () => {
      if (!isDynamicThemeActive()) {
        syncDynamicThemePoller(onUpdate);
        return;
      }
      const cur = STATE.dynamicThemeSource || 'auto';
      if (cur === 'auto' || cur === 'accent' || cur === 'wallpaper') {
        runPlatformProbe(cur, null, null, onUpdate);
      }
    });
  }
}
