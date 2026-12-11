// ============================================================
// 斗法模式 · 指针交互、缩放、拖拽平移与阵眼点击判定
// ============================================================
import { CATEGORY_HEX, CATEGORY_RGB, describeBattleDao } from './daoVisual';
import { STAGE_H, STAGE_W, slotPos, spawnPlaceRipple } from './render';
import { HIT_SCALE, LAYOUT_MODE, ZOOM_PIVOT } from './layout';
import { sfx } from './sfx';
import {
  currentRule,
  getBattleState,
  inspectStackedItem,
  placeSelectedOnSlot,
  recallSlotToHand,
  setCameraTarget,
  setHoveredSlot,
  setInspectedSlot,
  setStackedLayer,
  type Pt,
} from './state';
import type { SlotRef } from './timeline';
import { SLOTS_PER_RING, isRingLocked } from './twelveStages';
import { describeStackedDao } from './stackedRings';
import { SUITS } from './daoDeck';

export interface InputCallbacks {
  onZoomLabel: (zoomIn: boolean) => void;
  onRenderHand: () => void;
  onHint: (html: string) => void;
  onToast: (msg: string) => void;
}

export function stageToWorld(sx: number, sy: number): Pt {
  const cam = getBattleState().camera;
  const cx = ZOOM_PIVOT.x;
  const cy = ZOOM_PIVOT.y;
  return { x: (sx - cx - cam.panX) / cam.zoom + cx, y: (sy - cy) / cam.zoom + cy };
}

export function hitTest(sx: number, sy: number): SlotRef | null {
  const rule = currentRule();
  const stacked = getBattleState().stacked;
  const wp = stageToWorld(sx, sy);
  let best: { ref: SlotRef; dist: number } | null = null;
  const start = rule.lockedRings;
  const end = rule.unlockedRings;
  for (let r = start; r < end; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const p = slotPos(r, s);
      const condensed = stacked && r !== stacked.layer;
      const iconOffset = stacked ? 0 : 16;
      const d = Math.hypot(wp.x - p.x, wp.y - (p.y - iconOffset));
      const radius = (stacked ? (condensed ? 11 : 20) : 25) * HIT_SCALE;
      if (d <= radius && (!best || d < best.dist)) best = { ref: { ring: r, slot: s }, dist: d };
    }
  }
  return best ? best.ref : null;
}

export function setZoom(zoomIn: boolean, onZoomLabel: (z: boolean) => void): void {
  const cam = getBattleState().camera;
  setCameraTarget(zoomIn ? 1.38 : 1.0, zoomIn ? cam.targetPanX : 0, zoomIn);
  onZoomLabel(zoomIn);
}

export function bindCanvasInput(canvas: HTMLCanvasElement, cb: InputCallbacks): void {
  let dragging = false;
  let dragMoved = false;
  let dragLastX = 0;
  let lastLayerWheel = -Infinity;
  let lastHoverKey = '';

  function showStackedRune(hit: SlotRef): void {
    const rune = getBattleState().board[hit.ring].slots[hit.slot];
    cb.onHint(rune?.suit && rune.ringEffect
      ? `第 ${hit.ring + 1} 环 · ${hit.slot + 1}眼 · ${SUITS[rune.suit].mark} ${SUITS[rune.suit].name}纹 · ${describeStackedDao(rune.ringEffect)}`
      : `第 ${hit.ring + 1} 环 · ${hit.slot + 1}眼 · 顺传`);
  }

  const toCanvas = (e: MouseEvent): Pt => {
    const rect = canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * STAGE_W, y: ((e.clientY - rect.top) / rect.height) * STAGE_H };
  };

  canvas.addEventListener('mousedown', (e) => {
    dragging = true;
    dragMoved = false;
    dragLastX = e.clientX;
  });

  window.addEventListener('mousemove', (e) => {
    const cam = getBattleState().camera;
    if (dragging) {
      const dx = e.clientX - dragLastX;
      if (Math.abs(dx) > 4) dragMoved = true;
      dragLastX = e.clientX;
      if (cam.zoom > 1.04) {
        const nextPan = Math.max(-280, Math.min(280, cam.targetPanX + dx * 1.1));
        setCameraTarget(cam.targetZoom, nextPan, cam.isZoomedIn);
      }
      return;
    }
    const p = toCanvas(e);
    const hit = hitTest(p.x, p.y);
    const state = getBattleState();
    if (state.stacked && !state.playback) {
      const key = hit ? `${hit.ring}:${hit.slot}` : '';
      if (hit && key !== lastHoverKey) {
        inspectStackedItem(null);
        showStackedRune(hit);
      }
      lastHoverKey = key;
    }
    setHoveredSlot(hit);
    canvas.style.cursor = hit ? 'pointer' : cam.zoom > 1.04 ? 'grab' : 'default';
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const state = getBattleState();
      if (state.stacked) {
        if (Math.abs(e.deltaY) < 1 || e.timeStamp - lastLayerWheel < 140) return;
        const layer = state.stacked.layer - Math.sign(e.deltaY);
        if (setStackedLayer(layer)) {
          lastLayerWheel = e.timeStamp;
          cb.onRenderHand();
          cb.onHint(`正在查看第 ${layer + 1} 层 · 点击阵眼查看道韵。`);
        }
        return;
      }
      const cam = state.camera;
      const nextZoom = Math.max(1.0, Math.min(1.58, cam.targetZoom - e.deltaY * 0.0009));
      const nextPan = nextZoom <= 1.04 ? 0 : cam.targetPanX;
      const zoomedIn = nextZoom > 1.15;
      setCameraTarget(nextZoom, nextPan, zoomedIn);
      cb.onZoomLabel(zoomedIn);
    },
    { passive: false },
  );

  // ---------------- 触屏：上下滑动切换叠阵层（替代桌面鼠标滚轮） ----------------
  let touchStartY = 0;
  let touchStartX = 0;
  let touchStartT = 0;
  let suppressClickUntil = 0;
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchStartT = e.timeStamp;
  }, { passive: true });
  canvas.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    const dy = t.clientY - touchStartY;
    const dx = t.clientX - touchStartX;
    const rect = canvas.getBoundingClientRect();
    const minSwipe = Math.max(28, rect.height * 0.035);
    if (Math.abs(dy) < minSwipe || Math.abs(dy) < Math.abs(dx) * 1.2 || e.timeStamp - touchStartT > 700) return;
    const state = getBattleState();
    if (!state.stacked || state.playback || state.runStatus !== 'PLAYING') return;
    // 上滑 → 外层（层号 +1），下滑 → 内层
    const layer = state.stacked.layer + (dy < 0 ? 1 : -1);
    suppressClickUntil = e.timeStamp + 450;
    if (setStackedLayer(layer)) {
      sfx.chime(1);
      cb.onRenderHand();
      cb.onHint(`正在查看第 ${layer + 1} 层 · 点按阵眼查看道韵，上下滑动换层。`);
    }
  }, { passive: true });

  canvas.addEventListener('click', (e) => {
    const st = getBattleState();
    if (e.timeStamp < suppressClickUntil) return;
      if (dragMoved || st.playback || st.runStatus !== 'PLAYING') return;
    const p = toCanvas(e);
    const hit = hitTest(p.x, p.y);
    if (!hit) {
      setInspectedSlot(null);
      if (LAYOUT_MODE === 'portrait') setHoveredSlot(null);
      return;
    }
    if (st.stacked) {
      inspectStackedItem(null);
      if (setStackedLayer(hit.ring)) cb.onRenderHand();
      setInspectedSlot(hit);
      showStackedRune(hit);
      return;
    }
    if (isRingLocked(st.stageIndex, hit.ring)) {
      cb.onToast('该层已凝聚为核心，不可更改');
      return;
    }
    sfx.unlock();

    if (st.selectedCardUid) {
      const res = placeSelectedOnSlot(hit);
      if (res.ok && res.card) {
        spawnPlaceRipple(hit.ring, hit.slot, CATEGORY_RGB[res.card.category]);
        sfx.place();
        sfx.chime(2);
        cb.onRenderHand();
        cb.onHint(`已将 <b style="color:${CATEGORY_HEX[res.card.category]}">${res.card.name}</b> 布入第 ${hit.ring + 1} 环·${hit.slot + 1}号星位！`);
      }
    } else {
      const existing = st.board[hit.ring].slots[hit.slot];
      if (st.inspectedSlot && st.inspectedSlot.ring === hit.ring && st.inspectedSlot.slot === hit.slot && existing) {
        const recalled = recallSlotToHand(hit);
        if (recalled) {
          sfx.whoosh();
          cb.onRenderHand();
          cb.onToast(`已收回 ${recalled.name} 至手牌`);
        }
      } else {
        setInspectedSlot(hit);
        if (existing) {
          cb.onHint(`<b style="color:${CATEGORY_HEX[existing.category]}">${existing.name}</b>（第 ${hit.ring + 1} 环·${hit.slot + 1}号）· ${describeBattleDao(existing)} · 再次点击收回手牌`);
        } else {
          cb.onHint(`第 ${hit.ring + 1} 环·${hit.slot + 1}号默认传导灵点（不放也可传导）· 选下方道韵点击布入`);
        }
      }
    }
  });
}
