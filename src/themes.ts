import type { DynamicThemeSource, FnwmThemeName, HlwmThemeName, LiveHudThemePayload } from './types/wm';

export type StaticHlwmThemeName = Exclude<HlwmThemeName, 'dynamic'>;
export type StaticFnwmThemeName = Exclude<FnwmThemeName, 'dynamic'>;

export interface ThemeMeta<T extends string> {
  name: T;
  origin: 'official' | 'synthesized' | 'dynamic';
  desc: string;
  palette: LiveHudThemePayload;
}

export const DYNAMIC_THEME_SOURCES: DynamicThemeSource[] = ['auto', 'accent', 'wallpaper', 'window'];

export function isValidDynamicThemeSource(v: unknown): v is DynamicThemeSource {
  return v === 'auto' || v === 'accent' || v === 'wallpaper' || v === 'window';
}

export const HLWM_THEMES: Record<StaticHlwmThemeName, ThemeMeta<StaticHlwmThemeName>> = {
  default: {
    name: 'default',
    origin: 'official',
    desc: 'Official herbstluftwm autostart green (#5A8E3A / #345F0C)',
    palette: {
      name: 'default',
      desktopBg: '#5a8e3aff',
      barBg: '#101010ff',
      tagActiveBg: '#345f0cff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#d6156cff',
      tagVisibleBg: '#9ca668ff',
      tagVisibleFg: '#141414ff',
      tagOccupiedFg: '#ffffffff',
      tagEmptyFg: '#abababff',
      sepFg: '#345f0cff',
      titleFg: '#efefefff',
      dateMidFg: '#909090ff',
      outerActive: '#222222cc',
      innerActive: '#345f0caa',
      outerNormal: '#101010cc',
      innerNormal: '#565656aa',
      outerUrgent: '#9a65b0ee',
      innerUrgent: '#7811a1dd',
      decActiveBg: '#345f0cff',
      decActiveOuter: '#789161ff',
      decActiveFg: '#ffffffff',
      decActTabBg: '#2b4f0aff',
      decActTabOuter: '#6c8257ff',
      decActTabFg: '#abababff',
      decNormalBg: '#323232ff',
      decNormalOuter: '#606060ff',
      decNormalFg: '#898989ff',
      decNormTabBg: '#1f1f1fff',
      decUrgentBg: '#7811a1ff',
      decUrgentOuter: '#9a65b0ff',
      decMarkDim: '#9ca668ff',
    },
  },
  nord: {
    name: 'nord',
    origin: 'synthesized',
    desc: 'Synthesized Nord polar night & frost blue (#2E3440 / #5E81AC)',
    palette: {
      name: 'nord',
      desktopBg: '#2e3440ff',
      barBg: '#242933ff',
      tagActiveBg: '#5e81acff',
      tagActiveFg: '#eceff4ff',
      tagUrgentBg: '#bf616aff',
      tagVisibleBg: '#81a1c1ff',
      tagVisibleFg: '#2e3440ff',
      tagOccupiedFg: '#e5e9f0ff',
      tagEmptyFg: '#7b88a1ff',
      sepFg: '#5e81acff',
      titleFg: '#eceff4ff',
      dateMidFg: '#81a1c1ff',
      outerActive: '#88c0d0cc',
      innerActive: '#5e81acaa',
      outerNormal: '#1d222bcc',
      innerNormal: '#434c5eaa',
      outerUrgent: '#d08770ee',
      innerUrgent: '#bf616add',
      decActiveBg: '#5e81acff',
      decActiveOuter: '#88c0d0ff',
      decActiveFg: '#eceff4ff',
      decActTabBg: '#4c6a92ff',
      decActTabOuter: '#7ba3bdff',
      decActTabFg: '#d8dee9ff',
      decNormalBg: '#3b4252ff',
      decNormalOuter: '#4c566aff',
      decNormalFg: '#9aa5baff',
      decNormTabBg: '#2e3440ff',
      decUrgentBg: '#bf616aff',
      decUrgentOuter: '#d08770ff',
      decMarkDim: '#88c0d0ff',
    },
  },
  gruvbox: {
    name: 'gruvbox',
    origin: 'synthesized',
    desc: 'Synthesized Gruvbox dark olive & warm charcoal (#282828 / #98971A)',
    palette: {
      name: 'gruvbox',
      desktopBg: '#282828ff',
      barBg: '#1d2021ff',
      tagActiveBg: '#79740eff',
      tagActiveFg: '#fbf1c7ff',
      tagUrgentBg: '#cc241dff',
      tagVisibleBg: '#b8bb26ff',
      tagVisibleFg: '#1d2021ff',
      tagOccupiedFg: '#ebdbb2ff',
      tagEmptyFg: '#928374ff',
      sepFg: '#98971aff',
      titleFg: '#ebdbb2ff',
      dateMidFg: '#a89984ff',
      outerActive: '#b8bb26cc',
      innerActive: '#79740eaa',
      outerNormal: '#1d2021cc',
      innerNormal: '#504945aa',
      outerUrgent: '#fb4934ee',
      innerUrgent: '#cc241ddd',
      decActiveBg: '#79740eff',
      decActiveOuter: '#b8bb26ff',
      decActiveFg: '#fbf1c7ff',
      decActTabBg: '#5e5a0bff',
      decActTabOuter: '#98971aff',
      decActTabFg: '#d5c4a1ff',
      decNormalBg: '#3c3836ff',
      decNormalOuter: '#665c54ff',
      decNormalFg: '#a89984ff',
      decNormTabBg: '#282828ff',
      decUrgentBg: '#cc241dff',
      decUrgentOuter: '#fb4934ff',
      decMarkDim: '#fabd2fff',
    },
  },
  dracula: {
    name: 'dracula',
    origin: 'synthesized',
    desc: 'Synthesized Dracula dark purple (#282A36 / #6272A4)',
    palette: {
      name: 'dracula',
      desktopBg: '#282a36ff',
      barBg: '#1e1f29ff',
      tagActiveBg: '#6272a4ff',
      tagActiveFg: '#f8f8f2ff',
      tagUrgentBg: '#ff5555ff',
      tagVisibleBg: '#bd93f9ff',
      tagVisibleFg: '#1e1f29ff',
      tagOccupiedFg: '#f8f8f2ff',
      tagEmptyFg: '#6272a4ff',
      sepFg: '#bd93f9ff',
      titleFg: '#f8f8f2ff',
      dateMidFg: '#8be9fdff',
      outerActive: '#bd93f9cc',
      innerActive: '#6272a4aa',
      outerNormal: '#191a21cc',
      innerNormal: '#44475aaa',
      outerUrgent: '#ff79c6ee',
      innerUrgent: '#ff5555dd',
      decActiveBg: '#6272a4ff',
      decActiveOuter: '#bd93f9ff',
      decActiveFg: '#f8f8f2ff',
      decActTabBg: '#4d5b86ff',
      decActTabOuter: '#9580d8ff',
      decActTabFg: '#d4d4e0ff',
      decNormalBg: '#383a4cff',
      decNormalOuter: '#565a72ff',
      decNormalFg: '#a6adc8ff',
      decNormTabBg: '#282a36ff',
      decUrgentBg: '#cc3344ff',
      decUrgentOuter: '#ff79c6ff',
      decMarkDim: '#50fa7bff',
    },
  },
  solarized: {
    name: 'solarized',
    origin: 'synthesized',
    desc: 'Synthesized Solarized Dark teal & blue (#002B36 / #268BD2)',
    palette: {
      name: 'solarized',
      desktopBg: '#002b36ff',
      barBg: '#00212bff',
      tagActiveBg: '#1c6ea4ff',
      tagActiveFg: '#fdf6e3ff',
      tagUrgentBg: '#dc322fff',
      tagVisibleBg: '#2aa198ff',
      tagVisibleFg: '#002b36ff',
      tagOccupiedFg: '#eee8d5ff',
      tagEmptyFg: '#586e75ff',
      sepFg: '#2aa198ff',
      titleFg: '#eee8d5ff',
      dateMidFg: '#839496ff',
      outerActive: '#2aa198cc',
      innerActive: '#1c6ea4aa',
      outerNormal: '#001c24cc',
      innerNormal: '#073642aa',
      outerUrgent: '#d33682ee',
      innerUrgent: '#dc322fdd',
      decActiveBg: '#1c6ea4ff',
      decActiveOuter: '#2aa198ff',
      decActiveFg: '#fdf6e3ff',
      decActTabBg: '#14527aff',
      decActTabOuter: '#268bd2ff',
      decActTabFg: '#93a1a1ff',
      decNormalBg: '#073642ff',
      decNormalOuter: '#586e75ff',
      decNormalFg: '#839496ff',
      decNormTabBg: '#002b36ff',
      decUrgentBg: '#cb4b16ff',
      decUrgentOuter: '#dc322fff',
      decMarkDim: '#b58900ff',
    },
  },
  amber: {
    name: 'amber',
    origin: 'synthesized',
    desc: 'Synthesized warm dark amber (#1C1917 / #B45309)',
    palette: {
      name: 'amber',
      desktopBg: '#1c1917ff',
      barBg: '#141210ff',
      tagActiveBg: '#b45309ff',
      tagActiveFg: '#fffbebff',
      tagUrgentBg: '#dc2626ff',
      tagVisibleBg: '#d97706ff',
      tagVisibleFg: '#1c1917ff',
      tagOccupiedFg: '#f5f5f4ff',
      tagEmptyFg: '#78716cff',
      sepFg: '#d97706ff',
      titleFg: '#f5f5f4ff',
      dateMidFg: '#a8a29eff',
      outerActive: '#f59e0bcc',
      innerActive: '#b45309aa',
      outerNormal: '#141210cc',
      innerNormal: '#44403caa',
      outerUrgent: '#f87171ee',
      innerUrgent: '#dc2626dd',
      decActiveBg: '#b45309ff',
      decActiveOuter: '#f59e0bff',
      decActiveFg: '#fffbebff',
      decActTabBg: '#8c3f08ff',
      decActTabOuter: '#d97706ff',
      decActTabFg: '#e7e5e4ff',
      decNormalBg: '#292524ff',
      decNormalOuter: '#57534eff',
      decNormalFg: '#a8a29eff',
      decNormTabBg: '#1c1917ff',
      decUrgentBg: '#b91c1cff',
      decUrgentOuter: '#f87171ff',
      decMarkDim: '#fbbf24ff',
    },
  },
  monochrome: {
    name: 'monochrome',
    origin: 'synthesized',
    desc: 'Synthesized neutral monochrome (#181818 / #525252)',
    palette: {
      name: 'monochrome',
      desktopBg: '#181818ff',
      barBg: '#0f0f0fff',
      tagActiveBg: '#525252ff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#b91c1cff',
      tagVisibleBg: '#a3a3a3ff',
      tagVisibleFg: '#121212ff',
      tagOccupiedFg: '#e5e5e5ff',
      tagEmptyFg: '#737373ff',
      sepFg: '#737373ff',
      titleFg: '#f5f5f5ff',
      dateMidFg: '#8a8a8aff',
      outerActive: '#a3a3a3cc',
      innerActive: '#525252aa',
      outerNormal: '#0a0a0acc',
      innerNormal: '#333333aa',
      outerUrgent: '#ef4444ee',
      innerUrgent: '#b91c1cdd',
      decActiveBg: '#525252ff',
      decActiveOuter: '#a3a3a3ff',
      decActiveFg: '#ffffffff',
      decActTabBg: '#3d3d3dff',
      decActTabOuter: '#737373ff',
      decActTabFg: '#d4d4d4ff',
      decNormalBg: '#262626ff',
      decNormalOuter: '#4a4a4aff',
      decNormalFg: '#8a8a8aff',
      decNormTabBg: '#171717ff',
      decUrgentBg: '#991b1bff',
      decUrgentOuter: '#ef4444ff',
      decMarkDim: '#d4d4d4ff',
    },
  },
};

export const FNWM_THEMES: Record<StaticFnwmThemeName, ThemeMeta<StaticFnwmThemeName>> = {
  newviolet: {
    name: 'newviolet',
    origin: 'official',
    desc: 'Official NotionWM look_newviolet (#666699 violet / #1C1C22 dark)',
    palette: {
      name: 'newviolet',
      desktopBg: '#1c1c22ff',
      frameBg: '#14141aff',
      barBg: '#1c1c22ff',
      tagActiveBg: '#666699ff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#901010ff',
      tagVisibleBg: '#484868ff',
      tagVisibleFg: '#e0e0f0ff',
      tagOccupiedFg: '#ffffffff',
      tagEmptyFg: '#7a7a8cff',
      sepFg: '#666699ff',
      titleFg: '#e8e8f4ff',
      dateMidFg: '#8888a0ff',
      activeHi: '#9999ccff',
      activeMid: '#666699ff',
      activeLo: '#333366ff',
      activeFg: '#ffffffff',
      normalHi: '#555566ff',
      normalMid: '#363644ff',
      normalLo: '#1e1e26ff',
      tabActInactBg: '#3f3f52ff',
      tabActInactHi: '#5c5c78ff',
      tabActInactLo: '#262633ff',
      tabActInactFg: '#d6d6e6ff',
      tabUnfActBg: '#46465cff',
      tabUnfActHi: '#666680ff',
      tabUnfActLo: '#2a2a38ff',
      tabUnfActFg: '#c2c2d4ff',
      tabUnfInactBg: '#282832ff',
      tabUnfInactHi: '#3e3e4eff',
      tabUnfInactLo: '#181820ff',
      tabUnfInactFg: '#8e8ea4ff',
      tabEmptyActBg: '#48486cff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
  brownsteel: {
    name: 'brownsteel',
    origin: 'official',
    desc: 'Official NotionWM look_brownsteel (#506070 steel blue / #505050 charcoal)',
    palette: {
      name: 'brownsteel',
      desktopBg: '#262626ff',
      frameBg: '#101010ff',
      barBg: '#2a2a2aff',
      tagActiveBg: '#506070ff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#901010ff',
      tagVisibleBg: '#405060ff',
      tagVisibleFg: '#e0e6ecff',
      tagOccupiedFg: '#e0e0e0ff',
      tagEmptyFg: '#808080ff',
      sepFg: '#708090ff',
      titleFg: '#ffffffff',
      dateMidFg: '#a0a0a0ff',
      activeHi: '#708090ff',
      activeMid: '#506070ff',
      activeLo: '#304050ff',
      activeFg: '#ffffffff',
      normalHi: '#707070ff',
      normalMid: '#505050ff',
      normalLo: '#404040ff',
      tabActInactBg: '#405060ff',
      tabActInactHi: '#607080ff',
      tabActInactLo: '#203040ff',
      tabActInactFg: '#c8d0d8ff',
      tabUnfActBg: '#606060ff',
      tabUnfActHi: '#909090ff',
      tabUnfActLo: '#404040ff',
      tabUnfActFg: '#d0d0d0ff',
      tabUnfInactBg: '#505050ff',
      tabUnfInactHi: '#707070ff',
      tabUnfInactLo: '#404040ff',
      tabUnfInactFg: '#a0a0a0ff',
      tabEmptyActBg: '#405060ff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
  clean: {
    name: 'clean',
    origin: 'official',
    desc: 'Official NotionWM look_clean (#8A999E slate / #545D75)',
    palette: {
      name: 'clean',
      desktopBg: '#363d4fff',
      frameBg: '#252a36ff',
      barBg: '#3e465aff',
      tagActiveBg: '#8a999eff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#a02020ff',
      tagVisibleBg: '#68768eff',
      tagVisibleFg: '#ffffffff',
      tagOccupiedFg: '#e6ebf0ff',
      tagEmptyFg: '#9aa4b4ff',
      sepFg: '#8a999eff',
      titleFg: '#ffffffff',
      dateMidFg: '#c0c8d2ff',
      activeHi: '#ffffffff',
      activeMid: '#8a999eff',
      activeLo: '#5f6d72ff',
      activeFg: '#ffffffff',
      normalHi: '#8a92a4ff',
      normalMid: '#545d75ff',
      normalLo: '#3a4154ff',
      tabActInactBg: '#545d75ff',
      tabActInactHi: '#80889aff',
      tabActInactLo: '#3a4154ff',
      tabActInactFg: '#d0d6e0ff',
      tabUnfActBg: '#66718cff',
      tabUnfActHi: '#9098aaff',
      tabUnfActLo: '#434b5eff',
      tabUnfActFg: '#dfe4ecff',
      tabUnfInactBg: '#485066ff',
      tabUnfInactHi: '#6b7388ff',
      tabUnfInactLo: '#323848ff',
      tabUnfInactFg: '#b0b8c6ff',
      tabEmptyActBg: '#6c7a84ff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#d04040ff',
    },
  },
  cleanios: {
    name: 'cleanios',
    origin: 'official',
    desc: 'Official NotionWM look_cleanios (#F0C000 gold / #D8D8D8 light)',
    palette: {
      name: 'cleanios',
      desktopBg: '#c8c8c8ff',
      frameBg: '#202020ff',
      barBg: '#d8d8d8ff',
      tagActiveBg: '#f0c000ff',
      tagActiveFg: '#000000ff',
      tagUrgentBg: '#c02020ff',
      tagVisibleBg: '#a8a8a8ff',
      tagVisibleFg: '#000000ff',
      tagOccupiedFg: '#141414ff',
      tagEmptyFg: '#686868ff',
      sepFg: '#808080ff',
      titleFg: '#000000ff',
      dateMidFg: '#505050ff',
      activeHi: '#ffffffff',
      activeMid: '#f0c000ff',
      activeLo: '#c09800ff',
      activeFg: '#000000ff',
      normalHi: '#ffffffff',
      normalMid: '#d8d8d8ff',
      normalLo: '#909090ff',
      tabActInactBg: '#d8d8d8ff',
      tabActInactHi: '#ffffffff',
      tabActInactLo: '#a0a0a0ff',
      tabActInactFg: '#181818ff',
      tabUnfActBg: '#a8a8a8ff',
      tabUnfActHi: '#e0e0e0ff',
      tabUnfActLo: '#787878ff',
      tabUnfActFg: '#000000ff',
      tabUnfInactBg: '#ccccccff',
      tabUnfInactHi: '#f0f0f0ff',
      tabUnfInactLo: '#989898ff',
      tabUnfInactFg: '#404040ff',
      tabEmptyActBg: '#e0b820ff',
      urgentTabSelBg: '#d03030ff',
      urgentTabUnselBg: '#a01818ff',
      urgentTabBorder: '#e04040ff',
    },
  },
  cleanviolet: {
    name: 'cleanviolet',
    origin: 'official',
    desc: 'Official NotionWM look_cleanviolet (#666699 violet / #AAAAAA light grey)',
    palette: {
      name: 'cleanviolet',
      desktopBg: '#8e8e96ff',
      frameBg: '#1c1c20ff',
      barBg: '#9999aaff',
      tagActiveBg: '#666699ff',
      tagActiveFg: '#eeeeeeff',
      tagUrgentBg: '#a02020ff',
      tagVisibleBg: '#777799ff',
      tagVisibleFg: '#ffffffff',
      tagOccupiedFg: '#141414ff',
      tagEmptyFg: '#484854ff',
      sepFg: '#666699ff',
      titleFg: '#000000ff',
      dateMidFg: '#3a3a48ff',
      activeHi: '#aaaaccff',
      activeMid: '#666699ff',
      activeLo: '#444477ff',
      activeFg: '#eeeeeeff',
      normalHi: '#eeeeeeff',
      normalMid: '#aaaaaaff',
      normalLo: '#777777ff',
      tabActInactBg: '#9999aaff',
      tabActInactHi: '#eeeeffff',
      tabActInactLo: '#6e6e82ff',
      tabActInactFg: '#101018ff',
      tabUnfActBg: '#9999aaff',
      tabUnfActHi: '#eeeeffff',
      tabUnfActLo: '#6e6e82ff',
      tabUnfActFg: '#000000ff',
      tabUnfInactBg: '#aaaaaaff',
      tabUnfInactHi: '#eeeeeeff',
      tabUnfInactLo: '#777777ff',
      tabUnfInactFg: '#333333ff',
      tabEmptyActBg: '#7777a8ff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
  dusky: {
    name: 'dusky',
    origin: 'official',
    desc: 'Official NotionWM look_dusky (#664848 maroon / #505050 charcoal)',
    palette: {
      name: 'dusky',
      desktopBg: '#262222ff',
      frameBg: '#121010ff',
      barBg: '#2a2626ff',
      tagActiveBg: '#664848ff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#a02020ff',
      tagVisibleBg: '#563838ff',
      tagVisibleFg: '#e8dcdcff',
      tagOccupiedFg: '#e8e0e0ff',
      tagEmptyFg: '#887c7cff',
      sepFg: '#866868ff',
      titleFg: '#ffffffff',
      dateMidFg: '#a89a9aff',
      activeHi: '#866868ff',
      activeMid: '#664848ff',
      activeLo: '#452727ff',
      activeFg: '#ffffffff',
      normalHi: '#707070ff',
      normalMid: '#505050ff',
      normalLo: '#404040ff',
      tabActInactBg: '#563838ff',
      tabActInactHi: '#765858ff',
      tabActInactLo: '#351818ff',
      tabActInactFg: '#d0c0c0ff',
      tabUnfActBg: '#606060ff',
      tabUnfActHi: '#909090ff',
      tabUnfActLo: '#404040ff',
      tabUnfActFg: '#d0d0d0ff',
      tabUnfInactBg: '#505050ff',
      tabUnfInactHi: '#707070ff',
      tabUnfInactLo: '#404040ff',
      tabUnfInactFg: '#a0a0a0ff',
      tabEmptyActBg: '#563838ff',
      urgentTabSelBg: '#b83030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#d04848ff',
    },
  },
  greenlight: {
    name: 'greenlight',
    origin: 'official',
    desc: 'Official NotionWM look_greenlight (#354743 forest / #8AC267 green)',
    palette: {
      name: 'greenlight',
      desktopBg: '#222624ff',
      frameBg: '#101210ff',
      barBg: '#262928ff',
      tagActiveBg: '#354743ff',
      tagActiveFg: '#e8f5e2ff',
      tagUrgentBg: '#a02020ff',
      tagVisibleBg: '#6aa247ff',
      tagVisibleFg: '#141a14ff',
      tagOccupiedFg: '#d4dcd4ff',
      tagEmptyFg: '#7c8880ff',
      sepFg: '#8ac267ff',
      titleFg: '#e0e8e0ff',
      dateMidFg: '#96a89cff',
      activeHi: '#8ac267ff',
      activeMid: '#354743ff',
      activeLo: '#22302cff',
      activeFg: '#e8f5e2ff',
      normalHi: '#666666ff',
      normalMid: '#333333ff',
      normalLo: '#1c1c1cff',
      tabActInactBg: '#2c3a36ff',
      tabActInactHi: '#6aa247ff',
      tabActInactLo: '#1c2623ff',
      tabActInactFg: '#b8ccb8ff',
      tabUnfActBg: '#3f4744ff',
      tabUnfActHi: '#6aa247ff',
      tabUnfActLo: '#252a28ff',
      tabUnfActFg: '#ccccccff',
      tabUnfInactBg: '#333333ff',
      tabUnfInactHi: '#555555ff',
      tabUnfInactLo: '#1c1c1cff',
      tabUnfInactFg: '#999999ff',
      tabEmptyActBg: '#2f403cff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
  greyviolet: {
    name: 'greyviolet',
    origin: 'official',
    desc: 'Official NotionWM look_greyviolet (#666699 violet / #AAAAAA embossed grey)',
    palette: {
      name: 'greyviolet',
      desktopBg: '#7c7c84ff',
      frameBg: '#18181cff',
      barBg: '#aaaaaaff',
      tagActiveBg: '#666699ff',
      tagActiveFg: '#eeeeeeff',
      tagUrgentBg: '#a02020ff',
      tagVisibleBg: '#9999aaff',
      tagVisibleFg: '#000000ff',
      tagOccupiedFg: '#000000ff',
      tagEmptyFg: '#4c4c56ff',
      sepFg: '#666699ff',
      titleFg: '#000000ff',
      dateMidFg: '#3e3e48ff',
      activeHi: '#aaaaccff',
      activeMid: '#666699ff',
      activeLo: '#333366ff',
      activeFg: '#eeeeeeff',
      normalHi: '#eeeeeeff',
      normalMid: '#aaaaaaff',
      normalLo: '#777777ff',
      tabActInactBg: '#9999aaff',
      tabActInactHi: '#eeeeffff',
      tabActInactLo: '#777788ff',
      tabActInactFg: '#000000ff',
      tabUnfActBg: '#9999aaff',
      tabUnfActHi: '#eeeeffff',
      tabUnfActLo: '#777788ff',
      tabUnfActFg: '#000000ff',
      tabUnfInactBg: '#aaaaaaff',
      tabUnfInactHi: '#eeeeeeff',
      tabUnfInactLo: '#777777ff',
      tabUnfInactFg: '#333333ff',
      tabEmptyActBg: '#7474a4ff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
  ios: {
    name: 'ios',
    origin: 'official',
    desc: 'Official NotionWM look_ios (#F0C000 embossed gold / #D8D8D8 grey)',
    palette: {
      name: 'ios',
      desktopBg: '#c0c0c0ff',
      frameBg: '#181818ff',
      barBg: '#d8d8d8ff',
      tagActiveBg: '#f0c000ff',
      tagActiveFg: '#000000ff',
      tagUrgentBg: '#c02020ff',
      tagVisibleBg: '#a8a8a8ff',
      tagVisibleFg: '#000000ff',
      tagOccupiedFg: '#000000ff',
      tagEmptyFg: '#606060ff',
      sepFg: '#606060ff',
      titleFg: '#000000ff',
      dateMidFg: '#4c4c4cff',
      activeHi: '#f0f066ff',
      activeMid: '#f0c000ff',
      activeLo: '#f09000ff',
      activeFg: '#000000ff',
      normalHi: '#ffffffff',
      normalMid: '#d8d8d8ff',
      normalLo: '#606060ff',
      tabActInactBg: '#d8d8d8ff',
      tabActInactHi: '#ffffffff',
      tabActInactLo: '#606060ff',
      tabActInactFg: '#000000ff',
      tabUnfActBg: '#a8a8a8ff',
      tabUnfActHi: '#efefefff',
      tabUnfActLo: '#606060ff',
      tabUnfActFg: '#000000ff',
      tabUnfInactBg: '#d8d8d8ff',
      tabUnfInactHi: '#ffffffff',
      tabUnfInactLo: '#606060ff',
      tabUnfInactFg: '#383838ff',
      tabEmptyActBg: '#e0b400ff',
      urgentTabSelBg: '#d03030ff',
      urgentTabUnselBg: '#a01818ff',
      urgentTabBorder: '#e04040ff',
    },
  },
  paper: {
    name: 'paper',
    origin: 'official',
    desc: 'Official NotionWM look_paper (#5D4D7A plum / #212026 dark flat)',
    palette: {
      name: 'paper',
      desktopBg: '#212026ff',
      frameBg: '#19181dff',
      barBg: '#212026ff',
      tagActiveBg: '#5d4d7aff',
      tagActiveFg: '#ffffffff',
      tagUrgentBg: '#b03030ff',
      tagVisibleBg: '#4e4b59ff',
      tagVisibleFg: '#ffffffff',
      tagOccupiedFg: '#eeeeeeff',
      tagEmptyFg: '#6c7260ff',
      sepFg: '#5d4d7aff',
      titleFg: '#eeeeeeff',
      dateMidFg: '#9aa28bff',
      activeHi: '#7b689eff',
      activeMid: '#5d4d7aff',
      activeLo: '#3e3354ff',
      activeFg: '#ffffffff',
      normalHi: '#3d3c47ff',
      normalMid: '#212026ff',
      normalLo: '#16151aff',
      tabActInactBg: '#4e4b59ff',
      tabActInactHi: '#6b677aff',
      tabActInactLo: '#35323dff',
      tabActInactFg: '#d0d0d8ff',
      tabUnfActBg: '#36343fff',
      tabUnfActHi: '#4e4b59ff',
      tabUnfActLo: '#212026ff',
      tabUnfActFg: '#eeeeeeff',
      tabUnfInactBg: '#212026ff',
      tabUnfInactHi: '#36343fff',
      tabUnfInactLo: '#16151aff',
      tabUnfInactFg: '#9aa28bff',
      tabEmptyActBg: '#4e4b59ff',
      urgentTabSelBg: '#fe0f0fff',
      urgentTabUnselBg: '#b03030ff',
      urgentTabBorder: '#fe0f0fff',
    },
  },
  simpleblue: {
    name: 'simpleblue',
    origin: 'official',
    desc: 'Official NotionWM look_simpleblue (#3F3F3F active / #0F1F4F navy)',
    palette: {
      name: 'simpleblue',
      desktopBg: '#0a1433ff',
      frameBg: '#060c20ff',
      barBg: '#0f1f4fff',
      tagActiveBg: '#3f3f3fff',
      tagActiveFg: '#e0e0e0ff',
      tagUrgentBg: '#901818ff',
      tagVisibleBg: '#1f2f4fff',
      tagVisibleFg: '#bfbfbfff',
      tagOccupiedFg: '#d0d8e8ff',
      tagEmptyFg: '#6c7c9cff',
      sepFg: '#4c5c8cff',
      titleFg: '#d8e0f0ff',
      dateMidFg: '#9f9f9fff',
      activeHi: '#666666ff',
      activeMid: '#3f3f3fff',
      activeLo: '#1a1a1aff',
      activeFg: '#e0e0e0ff',
      normalHi: '#2a3c6eff',
      normalMid: '#0f1f4fff',
      normalLo: '#08102aff',
      tabActInactBg: '#1f2f4fff',
      tabActInactHi: '#344874ff',
      tabActInactLo: '#0c1632ff',
      tabActInactFg: '#bfbfbfff',
      tabUnfActBg: '#1f2f4fff',
      tabUnfActHi: '#344874ff',
      tabUnfActLo: '#0c1632ff',
      tabUnfActFg: '#bfbfbfff',
      tabUnfInactBg: '#0f1f4fff',
      tabUnfInactHi: '#203468ff',
      tabUnfInactLo: '#08102aff',
      tabUnfInactFg: '#9f9f9fff',
      tabEmptyActBg: '#2c3c5cff',
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    },
  },
};

export const HLWM_THEME_NAMES: HlwmThemeName[] = [
  ...(Object.keys(HLWM_THEMES) as StaticHlwmThemeName[]),
  'dynamic',
];
export const FNWM_THEME_NAMES: FnwmThemeName[] = [
  ...(Object.keys(FNWM_THEMES) as StaticFnwmThemeName[]),
  'dynamic',
];

export function isValidHlwmTheme(v: unknown): v is HlwmThemeName {
  return v === 'dynamic' || (typeof v === 'string' && Object.prototype.hasOwnProperty.call(HLWM_THEMES, v));
}

export function isValidFnwmTheme(v: unknown): v is FnwmThemeName {
  return v === 'dynamic' || (typeof v === 'string' && Object.prototype.hasOwnProperty.call(FNWM_THEMES, v));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hexByte(v: number): string {
  const n = Math.max(0, Math.min(255, Math.round(v)));
  return n < 16 ? '0' + n.toString(16) : n.toString(16);
}

export function parseRgbHex(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const s = raw.trim().replace(/^#/, '');
  const rgb = s.length === 8 ? s.slice(0, 6) : s;
  if (!/^[0-9a-fA-F]{6}$/.test(rgb)) return null;
  const n = parseInt(rgb, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rf) h = (gf - bf) / d + (gf < bf ? 6 : 0);
  else if (max === gf) h = (bf - rf) / d + 2;
  else h = (rf - gf) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 1) + 1) % 1;
  const ss = clamp01(s);
  const ll = clamp01(l);
  if (ss === 0) {
    const v = Math.round(ll * 255);
    return [v, v, v];
  }
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const hue2rgb = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hh + 1 / 3) * 255),
    Math.round(hue2rgb(hh) * 255),
    Math.round(hue2rgb(hh - 1 / 3) * 255),
  ];
}

function hslHex(h: number, s: number, l: number, alpha = 0xff): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}${hexByte(alpha)}`;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const l2 = relativeLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function bestContrastFg(
  bgRgb: [number, number, number],
  lightHex = '#ffffffff',
  darkHex = '#111111ff'
): string {
  const lightRgb = parseRgbHex(lightHex) || [255, 255, 255];
  const darkRgb = parseRgbHex(darkHex) || [17, 17, 17];
  return contrastRatio(bgRgb, darkRgb) >= contrastRatio(bgRgb, lightRgb) ? darkHex : lightHex;
}

function contrastFgHex(h: number, s: number, l: number): string {
  return bestContrastFg(hslToRgb(h, s, l));
}

function withBarButtonColors(palette: LiveHudThemePayload): LiveHudThemePayload {
  const barRgb = parseRgbHex(palette.barBg) || [0x10, 0x10, 0x10];
  const [bh, bs, bl] = rgbToHsl(barRgb[0], barRgb[1], barRgb[2]);
  const barLum = relativeLuminance(barRgb[0], barRgb[1], barRgb[2]);

  // Derive panel button fill from barBg: lifted slightly on dark bars, recessed on light/mid bars
  let btnL: number;
  if (barLum < 0.22) {
    btnL = clamp01(Math.max(0.15, Math.min(0.30, bl + 0.09)));
  } else if (bl > 0.55) {
    btnL = clamp01(Math.max(0.62, Math.min(0.82, bl - 0.12)));
  } else {
    btnL = clamp01(Math.max(0.28, bl - 0.10));
  }
  const panelBtnBg = palette.panelBtnBg || hslHex(bh, Math.min(0.32, bs * 0.9), btnL);
  const btnRgb = parseRgbHex(panelBtnBg) || barRgb;

  // Guarantee WCAG AA (>= 4.5:1) legibility for bar panel button labels
  let panelBtnFg = palette.panelBtnFg;
  if (!panelBtnFg) {
    const dateRgb = parseRgbHex(palette.dateMidFg);
    const titleRgb = parseRgbHex(palette.titleFg);
    if (dateRgb && contrastRatio(btnRgb, dateRgb) >= 4.5) {
      panelBtnFg = palette.dateMidFg;
    } else if (titleRgb && contrastRatio(btnRgb, titleRgb) >= 4.5) {
      panelBtnFg = palette.titleFg;
    } else {
      panelBtnFg = bestContrastFg(btnRgb, '#f0f0f0ff', '#141414ff');
    }
  }

  // Also ensure active tag / highlighted button foreground has >= 4.5:1 contrast against tagActiveBg
  let tagActiveFg = palette.tagActiveFg;
  const actBgRgb = parseRgbHex(palette.tagActiveBg);
  const actFgRgb = parseRgbHex(tagActiveFg);
  if (actBgRgb && (!actFgRgb || contrastRatio(actBgRgb, actFgRgb) < 4.5)) {
    tagActiveFg = bestContrastFg(actBgRgb, '#ffffffff', '#111111ff');
  }

  return {
    ...palette,
    tagActiveFg,
    panelBtnBg,
    panelBtnFg,
  };
}

/**
 * Generates a cohesive, WCAG-legible `hlwm` or `fnwm` theme palette from a single
 * sampled accent seed (`#RRGGBB`) and light/dark polarity.
 */
export function generateDynamicPalette(
  seedHex: string,
  isDark: boolean,
  isNotion: boolean
): LiveHudThemePayload {
  const parsed = parseRgbHex(seedHex) || (isNotion ? [0x66, 0x66, 0x99] : [0x34, 0x5f, 0x0c]);
  const [h, rawS, rawL] = rgbToHsl(parsed[0], parsed[1], parsed[2]);
  const normHex = `#${hexByte(parsed[0])}${hexByte(parsed[1])}${hexByte(parsed[2])}`;
  const themeKey = `dynamic:${normHex}:${isDark ? 'd' : 'l'}`;

  // Normalize accent saturation/lightness so very dark or neon samples stay harmonious
  const accS = rawS < 0.08 ? rawS : clamp01(Math.max(0.28, Math.min(0.74, rawS)));
  const accL = isDark
    ? clamp01(Math.max(0.32, Math.min(0.56, rawL)))
    : clamp01(Math.max(0.34, Math.min(0.58, rawL)));
  const neutS = Math.min(0.18, accS * 0.35);

  if (isNotion) {
    const activeMid = hslHex(h, accS, accL);
    const activeHi = hslHex(h, Math.min(1, accS * 0.9), Math.min(0.9, accL + 0.18));
    const activeLo = hslHex(h, accS, Math.max(0.08, accL - 0.18));
    const activeFg = contrastFgHex(h, accS, accL);

    if (isDark) {
      return {
        name: themeKey,
        desktopBg: hslHex(h, neutS, 0.12),
        frameBg: hslHex(h, neutS, 0.08),
        barBg: hslHex(h, neutS, 0.11),
        tagActiveBg: activeMid,
        tagActiveFg: activeFg,
        tagUrgentBg: '#901010ff',
        tagVisibleBg: hslHex(h, accS * 0.55, 0.34),
        tagVisibleFg: '#e8e8f2ff',
        tagOccupiedFg: '#f0f0f6ff',
        tagEmptyFg: hslHex(h, neutS, 0.52),
        sepFg: activeMid,
        titleFg: '#ececf4ff',
        dateMidFg: hslHex(h, neutS, 0.60),
        activeHi,
        activeMid,
        activeLo,
        activeFg,
        normalHi: hslHex(h, neutS, 0.36),
        normalMid: hslHex(h, neutS, 0.24),
        normalLo: hslHex(h, neutS, 0.12),
        tabActInactBg: hslHex(h, neutS * 1.1, 0.25),
        tabActInactHi: hslHex(h, neutS * 1.1, 0.38),
        tabActInactLo: hslHex(h, neutS * 1.1, 0.15),
        tabActInactFg: '#d0d0deff',
        tabUnfActBg: hslHex(h, neutS * 1.15, 0.29),
        tabUnfActHi: hslHex(h, neutS * 1.15, 0.42),
        tabUnfActLo: hslHex(h, neutS * 1.15, 0.17),
        tabUnfActFg: '#e4e4f0ff',
        tabUnfInactBg: hslHex(h, neutS, 0.17),
        tabUnfInactHi: hslHex(h, neutS, 0.27),
        tabUnfInactLo: hslHex(h, neutS, 0.10),
        tabUnfInactFg: hslHex(h, neutS, 0.58),
        tabEmptyActBg: hslHex(h, accS * 0.5, 0.32),
        urgentTabSelBg: '#b03030ff',
        urgentTabUnselBg: '#901010ff',
        urgentTabBorder: '#c04040ff',
      };
    }

    // Light Notion palette
    return {
      name: themeKey,
      desktopBg: hslHex(h, neutS, 0.86),
      frameBg: hslHex(h, neutS, 0.92),
      barBg: hslHex(h, neutS, 0.84),
      tagActiveBg: activeMid,
      tagActiveFg: activeFg,
      tagUrgentBg: '#b02020ff',
      tagVisibleBg: hslHex(h, accS * 0.45, 0.72),
      tagVisibleFg: '#141414ff',
      tagOccupiedFg: '#181818ff',
      tagEmptyFg: hslHex(h, neutS, 0.46),
      sepFg: activeMid,
      titleFg: '#18181cff',
      dateMidFg: hslHex(h, neutS, 0.40),
      activeHi,
      activeMid,
      activeLo,
      activeFg,
      normalHi: hslHex(h, neutS, 0.96),
      normalMid: hslHex(h, neutS, 0.78),
      normalLo: hslHex(h, neutS, 0.56),
      tabActInactBg: hslHex(h, neutS, 0.76),
      tabActInactHi: hslHex(h, neutS, 0.90),
      tabActInactLo: hslHex(h, neutS, 0.58),
      tabActInactFg: '#1c1c20ff',
      tabUnfActBg: hslHex(h, neutS, 0.72),
      tabUnfActHi: hslHex(h, neutS, 0.86),
      tabUnfActLo: hslHex(h, neutS, 0.54),
      tabUnfActFg: '#18181cff',
      tabUnfInactBg: hslHex(h, neutS, 0.82),
      tabUnfInactHi: hslHex(h, neutS, 0.94),
      tabUnfInactLo: hslHex(h, neutS, 0.64),
      tabUnfInactFg: '#44444cff',
      tabEmptyActBg: hslHex(h, accS * 0.4, 0.74),
      urgentTabSelBg: '#b03030ff',
      urgentTabUnselBg: '#901010ff',
      urgentTabBorder: '#c04040ff',
    };
  }

  // herbstluftwm dynamic palette
  const decActiveBg = hslHex(h, accS, accL);
  const decActiveFg = contrastFgHex(h, accS, accL);
  const decActiveOuter = hslHex(h, Math.min(1, accS * 0.75), isDark ? Math.min(0.82, accL + 0.22) : Math.max(0.18, accL - 0.18));
  const visL = isDark ? 0.62 : 0.72;
  const visBg = hslHex(h, Math.min(0.5, accS * 0.6), visL);
  const visFg = contrastFgHex(h, Math.min(0.5, accS * 0.6), visL);

  if (isDark) {
    return {
      name: themeKey,
      desktopBg: hslHex(h, Math.min(0.42, accS * 0.65), 0.24),
      barBg: hslHex(h, neutS * 0.8, 0.08),
      tagActiveBg: decActiveBg,
      tagActiveFg: decActiveFg,
      tagUrgentBg: '#d6156cff',
      tagVisibleBg: visBg,
      tagVisibleFg: visFg,
      tagOccupiedFg: '#f2f2f2ff',
      tagEmptyFg: '#a8a8a8ff',
      sepFg: decActiveBg,
      titleFg: '#efefefff',
      dateMidFg: '#969696ff',
      outerActive: hslHex(h, neutS, 0.16, 0xcc),
      innerActive: hslHex(h, accS, accL, 0xaa),
      outerNormal: hslHex(h, neutS, 0.08, 0xcc),
      innerNormal: hslHex(h, neutS, 0.34, 0xaa),
      outerUrgent: '#9a65b0ee',
      innerUrgent: '#7811a1dd',
      decActiveBg,
      decActiveOuter,
      decActiveFg,
      decActTabBg: hslHex(h, accS * 0.85, Math.max(0.16, accL - 0.10)),
      decActTabOuter: hslHex(h, accS * 0.6, Math.min(0.75, accL + 0.14)),
      decActTabFg: '#c4c4c4ff',
      decNormalBg: hslHex(h, neutS, 0.20),
      decNormalOuter: hslHex(h, neutS, 0.38),
      decNormalFg: '#909090ff',
      decNormTabBg: hslHex(h, neutS, 0.13),
      decUrgentBg: '#7811a1ff',
      decUrgentOuter: '#9a65b0ff',
      decMarkDim: visBg,
    };
  }

  // Light hlwm palette
  return {
    name: themeKey,
    desktopBg: hslHex(h, Math.min(0.32, accS * 0.5), 0.78),
    barBg: hslHex(h, neutS, 0.90),
    tagActiveBg: decActiveBg,
    tagActiveFg: decActiveFg,
    tagUrgentBg: '#d6156cff',
    tagVisibleBg: visBg,
    tagVisibleFg: visFg,
    tagOccupiedFg: '#161616ff',
    tagEmptyFg: '#666666ff',
    sepFg: decActiveBg,
    titleFg: '#181818ff',
    dateMidFg: '#585858ff',
    outerActive: hslHex(h, neutS, 0.45, 0xcc),
    innerActive: hslHex(h, accS, accL, 0xaa),
    outerNormal: hslHex(h, neutS, 0.55, 0xcc),
    innerNormal: hslHex(h, neutS, 0.70, 0xaa),
    outerUrgent: '#9a65b0ee',
    innerUrgent: '#7811a1dd',
    decActiveBg,
    decActiveOuter,
    decActiveFg,
    decActTabBg: hslHex(h, accS * 0.5, 0.74),
    decActTabOuter: hslHex(h, accS * 0.5, 0.56),
    decActTabFg: '#222222ff',
    decNormalBg: hslHex(h, neutS, 0.80),
    decNormalOuter: hslHex(h, neutS, 0.58),
    decNormalFg: '#444444ff',
    decNormTabBg: hslHex(h, neutS, 0.86),
    decUrgentBg: '#7811a1ff',
    decUrgentOuter: '#9a65b0ff',
    decMarkDim: visBg,
  };
}

export function resolveActiveThemePalette(
  isNotion: boolean,
  hlwmName: HlwmThemeName,
  fnwmName: FnwmThemeName,
  dynamicSeedHex?: string,
  dynamicIsDark = true
): LiveHudThemePayload {
  let base: LiveHudThemePayload;
  if (isNotion) {
    if (fnwmName === 'dynamic') {
      base = generateDynamicPalette(dynamicSeedHex || '#666699', dynamicIsDark, true);
    } else {
      base = (FNWM_THEMES[fnwmName] || FNWM_THEMES.newviolet).palette;
    }
  } else if (hlwmName === 'dynamic') {
    base = generateDynamicPalette(dynamicSeedHex || '#345f0c', dynamicIsDark, false);
  } else {
    base = (HLWM_THEMES[hlwmName] || HLWM_THEMES.default).palette;
  }
  return withBarButtonColors(base);
}
