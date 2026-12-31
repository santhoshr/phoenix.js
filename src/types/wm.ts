export type SplitDirection = 'h' | 'v';
export type FrameLayoutAlgorithm = 'max' | 'vertical' | 'horizontal' | 'grid';
export type CardinalDirection = 'left' | 'right' | 'up' | 'down';
export type HudCorner = 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left';
export type HideStrategy = 'park' | 'minimize';
export type HeaderType =
  | 'top_bar_active'
  | 'top_bar_active_msplit'
  | 'top_bar_floating_above'
  | 'top_bar_floating_above_msplit'
  | 'top_bar_floating_below'
  | 'top_bar_floating_below_msplit'
  | 'top_bar_overwrite'
  | 'top_bar_overwrite_msplit'
  | 'ws_bar'
  | 'hud_bar';
export type TitleWhen = 'always' | 'multiple_tabs' | 'one_tab' | 'never';
export type FloatPlacementMode = 'client' | 'cascade';
export type DynamicThemeSource = 'auto' | 'accent' | 'wallpaper' | 'window';
export type HlwmThemeName =
  | 'default'
  | 'nord'
  | 'gruvbox'
  | 'dracula'
  | 'solarized'
  | 'amber'
  | 'monochrome'
  | 'dynamic';
export type FnwmThemeName =
  | 'newviolet'
  | 'brownsteel'
  | 'clean'
  | 'cleanios'
  | 'cleanviolet'
  | 'dusky'
  | 'greenlight'
  | 'greyviolet'
  | 'ios'
  | 'paper'
  | 'simpleblue'
  | 'dynamic';

export interface LiveHudThemePayload {
  name: string;
  desktopBg: string;
  barBg: string;
  tagActiveBg: string;
  tagActiveFg: string;
  tagUrgentBg: string;
  tagVisibleBg: string;
  tagVisibleFg: string;
  tagOccupiedFg: string;
  tagEmptyFg: string;
  sepFg: string;
  titleFg: string;
  dateMidFg: string;
  panelBtnBg?: string;
  panelBtnFg?: string;
  outerActive?: string;
  innerActive?: string;
  outerNormal?: string;
  innerNormal?: string;
  outerUrgent?: string;
  innerUrgent?: string;
  decActiveBg?: string;
  decActiveOuter?: string;
  decActiveFg?: string;
  decActTabBg?: string;
  decActTabOuter?: string;
  decActTabFg?: string;
  decNormalBg?: string;
  decNormalOuter?: string;
  decNormalFg?: string;
  decNormTabBg?: string;
  decUrgentBg?: string;
  decUrgentOuter?: string;
  decMarkDim?: string;
  frameBg?: string;
  activeHi?: string;
  activeMid?: string;
  activeLo?: string;
  activeFg?: string;
  normalHi?: string;
  normalMid?: string;
  normalLo?: string;
  tabActInactBg?: string;
  tabActInactHi?: string;
  tabActInactLo?: string;
  tabActInactFg?: string;
  tabUnfActBg?: string;
  tabUnfActHi?: string;
  tabUnfActLo?: string;
  tabUnfActFg?: string;
  tabUnfInactBg?: string;
  tabUnfInactHi?: string;
  tabUnfInactLo?: string;
  tabUnfInactFg?: string;
  tabEmptyActBg?: string;
  urgentTabSelBg?: string;
  urgentTabUnselBg?: string;
  urgentTabBorder?: string;
}

export interface FrameNode {
  id: string;
  type: 'frame';
  tabs: number[];
  activeTab: number;
  tabScrollOffset: number;
  maxH: boolean;
  maxV: boolean;
  layout?: FrameLayoutAlgorithm;
  isFloating?: boolean;
  floatRect?: Rectangle;
  floatMaxH?: { x: number; width: number } | null;
  floatMaxV?: { y: number; height: number } | null;
  pseudoCycle?: {
    step: 'on' | 'off' | 'toggle';
    baseStates: Record<number, boolean>;
  } | null;
}

export interface SplitNode {
  id: string;
  type: 'split';
  dir: SplitDirection;
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = FrameNode | SplitNode;

export interface WorkspaceState {
  index: number;
  name: string;
  root: LayoutNode;
  activeFrameId: string;
  floating?: boolean;
  zoomed?: boolean;
  floatingFrames?: FrameNode[];
  activeFloatingFrameId?: string | null;
}

export interface ScratchpadBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScratchpadState {
  visible: boolean;
  focused: boolean;
  root: LayoutNode;
  activeFrameId: string;
  box: ScratchpadBox;
  floating?: boolean;
  zoomed?: boolean;
  floatingFrames?: FrameNode[];
  activeFloatingFrameId?: string | null;
}

export interface MonitorPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
  barTop?: number;
  barBottom?: number;
  headerTop?: number;
  headerBottom?: number;
}

export type VmKeybindAction = 'toggle' | 'show' | 'hide';

export interface VmKeybind {
  action: VmKeybindAction;
  key: string;
  mods: ModifierKey[];
  spec: string;
}

export type KeyOverrideOp = 'rebind' | 'add' | 'remove';

export interface KeyOverrideEntry {
  op: KeyOverrideOp;
  fromSpec: string;
  toSpec?: string;
  toKey?: string;
  toMods?: ModifierKey[];
  fromRaw?: string;
  toRaw?: string;
  action?: string;
  actionArg?: string;
}

export interface WindowKeybind {
  spec: string;
  key: string;
  mods: ModifierKey[];
  appName: string;
  bundleId: string | null;
  title: string;
  winHash: number | null;
  matchClass?: boolean;
}

export interface WindowRuleMatch {
  class?: string;
  bundleId?: string;
  title?: string;
}

export interface WindowRuleActions {
  tag?: string;
  floating?: boolean;
  pseudotile?: boolean;
  floatplacement?: 'center' | 'none';
  size?: string;
  sizeF?: string;
  sizeP?: string;
  pos?: string;
  posF?: string;
  posP?: string;
  pin?: boolean;
  scratchpad?: boolean;
  shade?: boolean;
  focus?: boolean;
  switchtag?: boolean;
  manage?: boolean;
  once?: boolean;
  keysInactive?: boolean | string[];
  keysPanelEnable?: boolean | 'all' | string[];
}

export interface WindowRule {
  id: string;
  match: WindowRuleMatch;
  actions: WindowRuleActions;
}

export type WorkspaceLayoutPreset = 'full' | 'half' | 'third' | 'middle' | '3col';

export interface WorkspaceRuleActions {
  layout?: FrameLayoutAlgorithm;
  preset?: WorkspaceLayoutPreset;
  ratio?: number;
  floating?: boolean;
}

export interface WorkspaceRule {
  id: string;
  target: string; // '1'..'20', workspace name, 'sp'/'scratchpad', or '*'
  actions: WorkspaceRuleActions;
}

export interface WorkspaceRuleSnapshot {
  wasFloating: boolean;
  frameLayouts: Record<string, FrameLayoutAlgorithm | undefined>;
  rootRatio: number | null;
}

export interface WindowRuleSnapshot {
  wasFloating: boolean;
  wasPseudotiled: boolean;
  wasShaded: boolean;
  wasPinned: boolean;
  wasScratchpad: boolean;
  wsIndex: number | null;
  frameId: string | null;
  screenId: string | null;
  floatRect: Rectangle | null;
}

export interface VirtualMonitor {
  id: string;
  name: string;
  wsIndex: number;
  visible: boolean;
  box: ScratchpadBox;
  pinned?: boolean;
  boundWsIndex?: number | null;
  pad?: MonitorPadding;
  keybinds?: VmKeybind[];
}

export type PrevSpaceTarget =
  | { type: 'workspace'; wsIndex: number }
  | { type: 'fullscreen'; spaceHash: number };

export interface ScreenState {
  screenId: string;
  workspaces: WorkspaceState[];
  activeWsIndex: number;
  prevWsIndex: number | null;
  prevSpaceTarget: PrevSpaceTarget | null;
  lastSpaceTarget: PrevSpaceTarget | null;
  scratchpad: ScratchpadState;
  virtualMonitors: VirtualMonitor[];
  activeVirtualMonitorId: string | null;
  lastVirtualMonitorId: string | null;
  physicalBox: ScratchpadBox | null;
  physicalPad: MonitorPadding;
  monitorTree: LayoutNode | null;
}

export interface WindowPlacement {
  screenId: string;
  isScratchpad: boolean;
  wsIndex: number;
  frameId: string;
}

export type UrgentReason = 'activate' | 'spawn' | 'title';

export interface UrgentEntry {
  hash: number;
  reason: UrgentReason;
  at: number;
}

export interface WindowMeta {
  win: Window;
  hash: number;
  title: string;
  rawTitle: string;
  lastObservedTitle?: string;
  titleRefreshedAt?: number;
  registeredAt?: number;
  appName: string;
  bundleId: string | null;
  pid: number | null;
  floatRect: Rectangle | null;
  initialRect?: Rectangle | null;
  pseudoFloatRect?: Rectangle | null;
  floatMaxH?: { x: number; width: number } | null;
  floatMaxV?: { y: number; height: number } | null;
  lastAppliedRect: Rectangle | null;
  lastPlacement: WindowPlacement | null;
  returnPlacement?: WindowPlacement | null;
}

export interface FullScreenSpaceEntry {
  spaceHash: number;
  screenId: string | null;
  win: Window | null;
  winHash: number | null;
  pid: number | null;
  app: App | null;
  appName: string;
  title: string;
}

export interface PendingCycleTarget {
  screenId: string;
  type: 'workspace' | 'fullscreen';
  wsIndex?: number;
  spaceHash?: number;
  timestamp: number;
}

export interface ArmedEmptyFrame {
  frameId: string;
  originWinHash: number | null;
  timestamp: number;
}

export interface PooledFrameBar {
  modal: Modal;
  shown: boolean;
}

export interface TreeContext {
  isScratchpad: boolean;
  virtualMonitor?: VirtualMonitor;
  screen: Screen;
  screenState: ScreenState;
  workspace?: WorkspaceState;
  bounds: Rectangle;
  root: LayoutNode;
  activeFrameId: string;
  activeFloatingFrameId?: string | null;
}

export interface WindowLocationWorkspace {
  type: 'workspace';
  screenState: ScreenState;
  workspace: WorkspaceState;
  frame: FrameNode;
  tabIndex: number;
}

export interface WindowLocationScratchpad {
  type: 'scratchpad';
  screenState: ScreenState;
  frame: FrameNode;
  tabIndex: number;
}

export interface WindowLocationFloating {
  type: 'floating';
}

export interface WindowLocationFloatingFrame {
  type: 'floating_frame';
  screenState: ScreenState;
  isScratchpad: boolean;
  workspace: WorkspaceState | null;
  frame: FrameNode;
  tabIndex: number;
}

export type WindowLocation =
  | WindowLocationWorkspace
  | WindowLocationScratchpad
  | WindowLocationFloatingFrame
  | WindowLocationFloating;

export interface ApplyFrameOptions {
  forceResize?: boolean;
  raiseActive?: boolean;
  focusActive?: boolean;
  bringToFront?: boolean;
  screen?: Screen;
  isScratchpad?: boolean;
}

export interface ApplyLayoutOptions {
  forceResize?: boolean;
  raiseAll?: boolean;
  raiseActive?: boolean;
  focusActive?: boolean;
  ignorePause?: boolean;
}

export interface RouteWindowOptions {
  allowUntitled?: boolean;
  allowMoveExisting?: boolean;
  /** Debug label for the routing caller (open, poll, rescue, split, ...). */
  src?: string;
}

export interface InputPromptSetupApi {
  getText: () => string;
  setText: (next: string) => void;
  bindKey: (key: string, mods: ModifierKey[], fn: () => void) => void;
  onUserEdit: (cb: (value: string) => void) => void;
  commit: (action?: string) => void;
}

export interface InputPromptOptions {
  allowEmptyCommit?: boolean;
  customTab?: boolean;
  kind?: string;
  renderSubPanel?: (query: string) => string;
  doubleTapKeys?: Array<{ key: string; mods: ModifierKey[] }>;
  onDoubleTap?: () => void;
  onSetup?: (api: InputPromptSetupApi) => void;
}

export interface CycleTargetWorkspace {
  type: 'workspace';
  wsIndex: number;
}

export interface CycleTargetFullScreen {
  type: 'fullscreen';
  spaceHash: number;
  space: Space;
  entry: FullScreenSpaceEntry;
}

export type CycleTarget = CycleTargetWorkspace | CycleTargetFullScreen;

export interface SavedLayoutFrame {
  id: string;
  type: 'frame';
  maxH: boolean;
  maxV: boolean;
  layout?: FrameLayoutAlgorithm;
  isFloating?: boolean;
  floatRect?: Rectangle;
}

export interface SavedLayoutSplit {
  id: string;
  type: 'split';
  dir: SplitDirection;
  ratio: number;
  first: SavedLayoutNode | null;
  second: SavedLayoutNode | null;
}

export type SavedLayoutNode = SavedLayoutFrame | SavedLayoutSplit;

export interface SavedWorkspace {
  index: number;
  name: string;
  activeFrameId: string;
  floating?: boolean;
  root: SavedLayoutNode | null;
  floatingFrames?: SavedLayoutFrame[];
}

export interface SavedScratchpad {
  activeFrameId: string;
  box: ScratchpadBox;
  floating?: boolean;
  root: SavedLayoutNode | null;
  floatingFrames?: SavedLayoutFrame[];
}

export interface SavedVirtualMonitor {
  id: string;
  name: string;
  wsIndex: number;
  visible: boolean;
  box: ScratchpadBox;
  pinned?: boolean;
  boundWsIndex?: number | null;
  pad?: MonitorPadding;
  keybinds?: VmKeybind[];
}

export interface SavedScreen {
  screenId: string;
  activeWsIndex: number;
  workspaces: SavedWorkspace[];
  scratchpad: SavedScratchpad;
  virtualMonitors?: SavedVirtualMonitor[];
  activeVirtualMonitorId?: string | null;
  physicalBox?: ScratchpadBox | null;
  physicalPad?: MonitorPadding;
  monitorTree?: SavedLayoutNode | null;
}

export interface SavedLayoutPayload {
  version: number;
  savedAt: number;
  gap?: number;
  screens: Record<string, SavedScreen>;
  windowKeybinds?: WindowKeybind[];
}

export interface SavedWindowEntry {
  hash: number;
  bundleId: string | null;
  appName: string;
  title: string;
  rawTitle: string;
  isActive: boolean;
  floatRect?: Rectangle | null;
  pseudotiled?: boolean;
}

export interface SavedFrameWindows {
  isScratchpad: boolean;
  wsIndex: number;
  wsName: string;
  frameId: string;
  framePath: string;
  windows: SavedWindowEntry[];
}

export interface SavedScreenWindows {
  screenId: string;
  frames: SavedFrameWindows[];
}

export interface SavedWindowsPayload {
  version: number;
  savedAt: number;
  screens: Record<string, SavedScreenWindows>;
}

export interface RestoreProgressState {
  current: number;
  total: number;
  wsLabel: string;
  appLabel: string;
  action: 'restoring' | 'opening';
  restored: number;
  opened: number;
  skipped: number;
}

export interface MinimizedEntry {
  hash: number;
  screenId: string;
  isScratchpad: boolean;
  wsIndex: number;
  frameId: string;
  wasFloating: boolean;
  minimizedAt: number;
}

export interface WindowRestoreLedgerEntry {
  hash: number;
  pid: number | null;
  appName: string;
  bundleId: string | null;
  title: string;
  rawTitle: string;
  screenId: string | null;
  rect: Rectangle;
  updatedAt: number;
}

export interface WindowRestoreLedgerPayload {
  version: number;
  active: boolean;
  updatedAt: number;
  entries: WindowRestoreLedgerEntry[];
}

export interface WMState {
  screens: Record<string, ScreenState>;
  windows: Record<number, WindowMeta>;
  floating: Set<number>;
  tagged: Set<number>;
  parked: Set<number>;
  shaded: Set<number>;
  pseudotiled: Set<number>;
  pinnedWindows: Set<number>;
  minimized: MinimizedEntry[];
  fullScreenSpaces: Map<number, FullScreenSpaceEntry>;
  fullScreenWinHashes: Set<number>;
  fullScreenScanAt: number;
  pendingCycleTarget: PendingCycleTarget | null;
  scratchpadReturnFs: { screenId: string; spaceHash: number } | null;
  armedEmptyFrame: ArmedEmptyFrame | null;
  resizeMode: boolean;
  resizeKeys: number[];
  monitorLayoutMode: boolean;
  monitorLayoutKeys: number[];
  wmPaused: boolean;
  fakeNotionWM: boolean;
  hotkeysPassthrough: boolean;
  managedKeys: Key[];
  masterKeys: Key[];
  hudVisible: boolean;
  desktopBg: boolean;
  bgWallpaper: boolean;
  winosAppbar: boolean;
  hlwmTheme: HlwmThemeName;
  fnwmTheme: FnwmThemeName;
  dynamicThemeSource: DynamicThemeSource;
  dynamicAccentHex: string;
  dynamicIsDark: boolean;
  headerType: HeaderType;
  headerTypeExplicit: boolean;
  titleWhen: TitleWhen;
  floatPlacement: FloatPlacementMode;
  savedPhysicalPads: Record<string, MonitorPadding>;
  hudModal: Modal | null;
  hudShown: boolean;
  frameBarPool: Modal[];
  toastModal: Modal | null;
  toastShown: boolean;
  toastTimer: number | null;
  promptModal: Modal | null;
  promptKeys: number[];
  focusHistory: number[];
  helpOpen: boolean;
  helpSearching: boolean;
  helpFilter: string;
  helpModal: Modal | null;
  helpShown: boolean;
  helpSearchModal: Modal | null;
  helpKeys: number[];
  helpReturnFs: { screenId: string; spaceHash: number } | null;
  isApplyingLayout: boolean;
  ignoreEventsUntil: number;
  lastWindowCloseAt: number;
  lastWorkspaceSwitchAt: number;
  urgent: Map<number, UrgentEntry>;
  demandAutoJump: Set<UrgentReason>;
  debugTopics: Set<string>;
  restoreProgress: RestoreProgressState | null;
  windowKeybinds: WindowKeybind[];
  windowRules: WindowRule[];
  workspaceRules: WorkspaceRule[];
  rulesAutoApply: boolean;
  ruleAppliedSnapshots: Record<number, WindowRuleSnapshot>;
  wsRuleAppliedSnapshots: Record<string, WorkspaceRuleSnapshot>;
  pendingSpawnOnTag: { wsIndex: number; isScratchpad?: boolean; expiresAt: number } | null;
  keyOverrides: KeyOverrideEntry[];
  commandHistory: string[];
  shellHistory: string[];
  lastActionLabel: string;
  lastNavLabel: string;
  startupDebugLog: string;
}
