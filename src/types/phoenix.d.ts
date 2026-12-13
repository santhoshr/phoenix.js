// Ambient type declarations for Phoenix (https://kasper.github.io/phoenix/)

declare namespace Phoenix {
  interface Preferences {
    daemon?: boolean;
    openAtLogin?: boolean;
  }
  const platform: 'windows' | 'linux' | 'macos' | undefined;
  function set(preferences: Preferences): void;
  function log(...args: unknown[]): void;
  function notify(message: string): void;
  function reload(): void;
  const copy: ((text: string) => void) | undefined;
  const sleepDisplays: (() => void) | undefined;
  const publishHud: ((payload: unknown) => void) | undefined;
}

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface Rectangle extends Point, Size {}

type ModifierKey = 'ctrl' | 'control' | 'alt' | 'option' | 'cmd' | 'command' | 'shift';

declare class Key {
  constructor(key: string, modifiers: ModifierKey[], callback: (handler: Key, repeated: boolean) => void);
  enable(): boolean;
  disable(): boolean;
  isEnabled(): boolean;
  static on(key: string, modifiers: ModifierKey[], callback: (handler: Key, repeated: boolean) => void): number;
  static off(identifier: number): void;
}

declare class Event {
  static on(event: string, callback: (...args: any[]) => void): number;
  static off(identifier: number): void;
}

declare class Timer {
  static after(interval: number, callback: () => void): number;
  static every(interval: number, callback: () => void): number;
  static off(identifier: number): void;
}

declare class Storage {
  static set(key: string, value: unknown): void;
  static get<T = unknown>(key: string): T | undefined;
  static remove(key: string): void;
}

declare class Task {
  output: string;
  error: string;
  status: number;
  static run(path: string, args: string[], callback?: (task: Task) => void): Task;
}

declare class Modal {
  origin: Point;
  duration: number;
  animationDuration: number;
  weight: number;
  appearance:
    | 'dark'
    | 'light'
    | 'transparent'
    | 'hlwm-tab-active'
    | 'hlwm-tab-normal'
    | 'notion-tab-active'
    | 'notion-tab-normal';
  icon?: unknown;
  text: string;
  font: string;
  textAlignment: 'left' | 'center' | 'right';
  hasShadow: boolean;
  isInput: boolean;
  inputPlaceholder: string;
  textDidChange?: (value: string) => void;
  textDidCommit?: (value: string, action?: string) => void;
  frame(): Rectangle;
  show(): void;
  close(): void;
  focus(): void;
}

declare class Screen {
  identifier(): string;
  frame(): Rectangle;
  flippedFrame(): Rectangle;
  visibleFrame(): Rectangle;
  flippedVisibleFrame(): Rectangle;
  scale?: () => number;
  next(): Screen;
  previous(): Screen;
  currentSpace(): Space | undefined;
  spaces(): Space[];
  windows(options?: { visible?: boolean }): Window[];
  static main(): Screen | undefined;
  static all(): Screen[];
}

declare class Space {
  hash(): number;
  isEqual(other: Space): boolean;
  isNormal(): boolean;
  isFullScreen(): boolean;
  screens(): Screen[];
  windows(options?: { visible?: boolean }): Window[];
  static active(): Space | undefined;
  static all(): Space[];
}

declare class App {
  processIdentifier(): number;
  bundleIdentifier(): string;
  name(): string;
  isActive(): boolean;
  isHidden(): boolean;
  isTerminated(): boolean;
  mainWindow(): Window | undefined;
  windows(options?: { visible?: boolean }): Window[];
  activate(): boolean;
  focus(): boolean;
  show(): boolean;
  hide(): boolean;
  terminate(options?: { force?: boolean }): boolean;
  static get(appName: string): App | undefined;
  // Phoenix >= 5: async (callback, void return). Older Phoenix and non-mac
  // hosts: sync (return value, callback ignored). Union covers both.
  static launch(
    appName: string,
    options?: { focus?: boolean },
    callback?: (app: App | undefined) => void
  ): App | undefined;
  static focused(): App | undefined;
  static all(): App[];
}

declare class Window {
  hash(): number;
  isEqual(other: Window): boolean;
  title(): string;
  className?(): string;
  app(): App;
  screen(): Screen | undefined;
  spaces(): Space[];
  frame(): Rectangle;
  topLeft(): Point;
  size(): Size;
  setFrame(frame: Rectangle): boolean;
  setTopLeft(point: Point): boolean;
  setSize(size: Size): boolean;
  isNormal(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  isFullScreen(): boolean;
  setFullScreen(value: boolean): boolean;
  minimize(): boolean;
  unminimize(): boolean;
  focus(): boolean;
  raise(): boolean;
  close(): boolean;
  static focused(): Window | undefined;
  static all(options?: { visible?: boolean }): Window[];
  static recent(): Window[];
}
