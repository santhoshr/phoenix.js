import { CONFIG } from './config';
import { dlog } from './debug';
import { STATE } from './state';
import type { FrameNode, LayoutNode, SplitDirection, SplitNode } from './types/wm';

export function getLeafFrames(node: LayoutNode | null | undefined, list?: FrameNode[]): FrameNode[] {
  const out = list || [];
  if (!node) return out;
  if (node.type === 'frame') {
    out.push(node);
  } else if (node.type === 'split') {
    getLeafFrames(node.first, out);
    getLeafFrames(node.second, out);
  }
  return out;
}

export function findNodeById(root: LayoutNode | null | undefined, id: string | null | undefined): LayoutNode | null {
  if (!root || !id) return null;
  if (root.id === id) return root;
  if (root.type === 'split') {
    return findNodeById(root.first, id) || findNodeById(root.second, id);
  }
  return null;
}

export function findFrameById(root: LayoutNode | null | undefined, id: string | null | undefined): FrameNode | null {
  const node = findNodeById(root, id);
  return node && node.type === 'frame' ? node : null;
}

export function findParentOfNode(
  root: LayoutNode | null | undefined,
  targetId: string | null | undefined,
  parent?: SplitNode | null
): SplitNode | null {
  if (!root || !targetId) return null;
  if (root.id === targetId) return parent || null;
  if (root.type === 'split') {
    return (
      findParentOfNode(root.first, targetId, root) ||
      findParentOfNode(root.second, targetId, root)
    );
  }
  return null;
}

export function findNearestAncestorSplit(
  root: LayoutNode,
  frameId: string,
  dirFilter: SplitDirection | null
): { split: SplitNode; childId: string } | null {
  let currId: string | null = frameId;
  let lastMatch: { split: SplitNode; childId: string } | null = null;
  while (currId) {
    const parent = findParentOfNode(root, currId, null);
    if (!parent) break;
    if (!dirFilter || parent.dir === dirFilter) {
      return { split: parent, childId: currId };
    }
    lastMatch = { split: parent, childId: currId };
    currId = parent.id;
  }
  return lastMatch;
}

/**
 * Ensures frame.activeTab is a valid index in [0, frame.tabs.length - 1]
 * and scrolls frame.tabScrollOffset horizontally vim-style so activeTab is inside the visible window.
 */
export function normalizeFrameTabsAndScroll(
  frame: FrameNode | null | undefined,
  visibleCount?: number,
  keepActiveVisible = true
): void {
  if (!frame) return;
  const preLen = frame.tabs.length;
  const pruned = frame.tabs.filter((h) => !(STATE.windows[h] && STATE.windows[h].win));
  frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
  if (pruned.length > 0) {
    dlog('route', () => `tabs-pruned ${frame.id}: dropped [${pruned.join(',')}] (${preLen}→${frame.tabs.length})`);
  }
  const len = frame.tabs.length;
  if (len === 0) {
    frame.activeTab = 0;
    frame.tabScrollOffset = 0;
    return;
  }

  let active = Number(frame.activeTab);
  if (isNaN(active) || active < 0) active = 0;
  if (active >= len) active = len - 1;
  frame.activeTab = active;

  const vis = visibleCount || CONFIG.HUD_VISIBLE_TABS;
  let offset = Number(frame.tabScrollOffset) || 0;
  if (keepActiveVisible) {
    if (active < offset) {
      offset = active;
    } else if (active >= offset + vis) {
      offset = active - vis + 1;
    }
  }
  const maxOffset = Math.max(0, len - vis);
  frame.tabScrollOffset = Math.max(0, Math.min(maxOffset, offset));
}

export function computeFrameRects(
  node: LayoutNode | null | undefined,
  bounds: Rectangle,
  gap?: number,
  outMap?: Record<string, Rectangle>
): Record<string, Rectangle> {
  const map = outMap || {};
  if (!node) return map;
  const g = gap !== undefined ? gap : CONFIG.GAP;

  if (node.type === 'frame') {
    map[node.id] = {
      x: Math.round(bounds.x + g),
      y: Math.round(bounds.y + g),
      width: Math.max(120, Math.round(bounds.width - g * 2)),
      height: Math.max(80, Math.round(bounds.height - g * 2)),
    };
    return map;
  }

  const ratio = Math.min(0.9, Math.max(0.1, node.ratio || 0.5));
  if (node.dir === 'v') {
    const firstW = Math.round(bounds.width * ratio);
    const secondW = bounds.width - firstW;
    computeFrameRects(
      node.first,
      { x: bounds.x, y: bounds.y, width: firstW, height: bounds.height },
      g,
      map
    );
    computeFrameRects(
      node.second,
      { x: bounds.x + firstW, y: bounds.y, width: secondW, height: bounds.height },
      g,
      map
    );
  } else {
    const firstH = Math.round(bounds.height * ratio);
    const secondH = bounds.height - firstH;
    computeFrameRects(
      node.first,
      { x: bounds.x, y: bounds.y, width: bounds.width, height: firstH },
      g,
      map
    );
    computeFrameRects(
      node.second,
      { x: bounds.x, y: bounds.y + firstH, width: bounds.width, height: secondH },
      g,
      map
    );
  }
  return map;
}

export function getEffectiveFrameRect(
  frame: FrameNode | null | undefined,
  baseRect: Rectangle,
  containerBounds?: Rectangle,
  gap?: number
): Rectangle {
  if (!frame || !baseRect) return baseRect;
  const g = gap !== undefined ? gap : CONFIG.GAP;
  const r: Rectangle = { ...baseRect };
  if (frame.maxH && containerBounds) {
    r.x = Math.round(containerBounds.x + g);
    r.width = Math.max(120, Math.round(containerBounds.width - g * 2));
  }
  if (frame.maxV && containerBounds) {
    r.y = Math.round(containerBounds.y + g);
    r.height = Math.max(80, Math.round(containerBounds.height - g * 2));
  }
  return r;
}

export function rectAlmostEqual(a: Rectangle | null | undefined, b: Rectangle | null | undefined, tol?: number): boolean {
  if (!a || !b) return false;
  const t = tol !== undefined ? tol : 6;
  return (
    Math.abs(a.x - b.x) <= t &&
    Math.abs(a.y - b.y) <= t &&
    Math.abs(a.width - b.width) <= t &&
    Math.abs(a.height - b.height) <= t
  );
}
