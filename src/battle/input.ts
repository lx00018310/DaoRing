// ============================================================
// 斗法模式 · 指针交互、缩放、拖拽平移与阵眼点击判定
// ============================================================
import { CATEGORY_HEX, CATEGORY_RGB, describeBattleDao } from './daoVisual';
import { STAGE_H, STAGE_W, slotPos, spawnPlaceRipple } from './render';
import { sfx } from './sfx';
import {
  currentRule,
  getBattleState,
  inspectStackedItem,
  isStackedWashing,
  placeSelectedOnSlot,
  recallSlotToHand,
  setCameraTarget,
  setHoveredSlot,
  setInspectedSlot,
  setStackedLayer,
  setStackedWashDraft,
  type Pt,
} from './state';
import type { SlotRef } from './timeline';
import { SLOTS_PER_RING, isRingLocked } from './twelveStages';
import { describeStackedDao, SUITS } from './stackedRings';

export interface InputCallbacks {
  onZoomLabel: (zoomIn: boolean) => void;
  onRenderHand: () => void;
  onHint: (html: string) => void;
  onToast: (msg: string) => void;
  onWashTarget: () => void;
}

export function stageToWorld(sx: number, sy: number): Pt {
  const cam = getBattleState().camera;
  const cx = STAGE_W * 0.5;
  const cy = STAGE_H * 0.56;
  return { x: (sx - cx - cam.panX) / cam.zoom + cx, y: (sy - cy) / cam.zoom + cy };
}

export function hitTest(sx: number, sy: number): SlotRef | null {
  const rule = currentRule();
  const stacked = getBattleState().stacked;
  const washing = isStackedWashing();
  const wp = stageToWorld(sx, sy);
  let best: { ref: SlotRef; dist: number } | null = null;
  const start = rule.lockedRings;
  const end = rule.unlockedRings;
  for (let r = start; r < end; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const p = slotPos(r, s);
      const condensed = stacked && r !== stacked.layer;
      const iconOffset = condensed || washing ? 0 : 16;
      const d = Math.hypot(wp.x - p.x, wp.y - (p.y - iconOffset));
      const radius = washing ? 10 : condensed ? 7 : 25;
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
    cb.onHint(rune?.suit
      ? `第 ${hit.ring + 1} 环 · ${hit.slot + 1}眼 · ${SUITS[rune.suit].mark} ${SUITS[rune.suit].name}纹·${rune.name} · ${describeStackedDao(rune)}`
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
        if (isStackedWashing()) return;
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

  canvas.addEventListener('click', (e) => {
    const st = getBattleState();
    const washing = isStackedWashing();
    if (dragMoved || st.playback || (st.runStatus !== 'PLAYING' && !washing)) return;
    const p = toCanvas(e);
    const hit = hitTest(p.x, p.y);
    if (!hit) {
      setInspectedSlot(null);
      return;
    }
    if (st.stacked) {
      if (washing) {
        const draft = st.stacked.reward?.draft;
        if (draft?.mode === 'swap') {
          const sameAsFrom = draft.swapFrom && draft.swapFrom.ring === hit.ring && draft.swapFrom.slot === hit.slot;
          if (!draft.swapFrom) {
            setStackedWashDraft({ swapFrom: hit, target: null });
          } else if (sameAsFrom) {
            setStackedWashDraft({ swapFrom: null, target: null });
          } else if (!draft.target) {
            setStackedWashDraft({ target: hit });
          } else {
            setStackedWashDraft({ swapFrom: hit, target: null });
          }
          setInspectedSlot(hit);
          cb.onWashTarget();
          return;
        }
        if (setStackedWashDraft({ target: hit })) {
          setInspectedSlot(hit);
          cb.onWashTarget();
        }
        return;
      }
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
