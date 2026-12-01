import type { EnergyPulse, RingTrack } from '../types';

export const PALACES = ['坎', '艮', '震', '巽', '离', '坤', '兑', '乾'] as const;
export const RINGS = ['内', '中', '外'] as const;
export interface SealIntent { slot: number; beat: number }
export interface QiStamp { beat: number; pulse: EnergyPulse }

export function baguaBoard(): RingTrack[] {
  return RINGS.map((_, ringIdx) => ({
    ringIdx, maxSlots: PALACES.length, unlocked: true, slots: Array(PALACES.length).fill(null),
  }));
}

export function palaceName(ring: number, slot: number): string {
  return RINGS[ring] + PALACES[slot];
}

/** 同拍优先，再按宫位和来源编号裁决。气印最多保留到下一拍。 */
export function findConfluence(
  stamps: QiStamp[], beat: number, board: RingTrack[], sealedSlot?: number,
): [QiStamp, QiStamp] | undefined {
  if (!board[2]?.unlocked) return;
  const recent = stamps.filter(s => s.beat >= beat - 1 && s.beat <= beat)
    .sort((a, b) => Number(a.pulse.id.slice(1)) - Number(b.pulse.id.slice(1)));
  for (const gap of [0, 1]) {
    for (let slot = 0; slot < PALACES.length; slot++) {
      if (slot === sealedSlot || board[2].slots[slot]?.category !== 'RELEASE') continue;
      const here = recent.filter(s => s.pulse.slotIdx === slot);
      for (const inner of here.filter(s => s.pulse.ringIdx === 0)) {
        const middle = here.find(s => s.pulse.ringIdx === 1 && s.pulse.id !== inner.pulse.id
          && Math.max(s.beat, inner.beat) === beat && Math.abs(s.beat - inner.beat) === gap);
        if (middle) return [inner, middle];
      }
    }
  }
}
