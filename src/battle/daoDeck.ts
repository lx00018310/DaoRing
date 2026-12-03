import type { DaoSuit } from '../types';
import type { DaoNetworkTrace } from './daoNetwork';

export const SUITS = {
  mountain: { name: '山', mark: '▲', color: '#e8bd7f', generates: 'star', counters: 'moon' },
  river: { name: '川', mark: '≋', color: '#82e3c3', generates: 'thunder', counters: 'flame' },
  star: { name: '星', mark: '✦', color: '#bcb2ff', generates: 'moon', counters: 'river' },
  moon: { name: '月', mark: '☾', color: '#b4deff', generates: 'river', counters: 'thunder' },
  thunder: { name: '雷', mark: 'ϟ', color: '#fff291', generates: 'flame', counters: 'mountain' },
  flame: { name: '焰', mark: '◆', color: '#ff986e', generates: 'mountain', counters: 'star' },
} as const satisfies Record<DaoSuit, { name: string; mark: string; color: string; generates: DaoSuit; counters: DaoSuit }>;

export const DAO_SUITS = Object.keys(SUITS) as DaoSuit[];

export interface DaoArt {
  name: string;
  suit: DaoSuit;
  form: 'steady' | 'linked' | 'counter';
  kind: 'sword' | 'burst';
}

const artNames = {
  mountain: ['藏锋剑诀', '叠嶂镇岳印', '裂岩破阵式'],
  river: ['引川剑法', '惊涛诀', '断浪式'],
  star: ['点星掠剑', '坠星诀', '穿星指'],
  moon: ['映月剑诀', '落月诀', '蚀月破光式'],
  thunder: ['引雷剑诀', '九霄连雷', '霹雳破法式'],
  flame: ['流焰剑诀', '燎原诀', '离火破法式'],
} as const satisfies Record<DaoSuit, readonly [string, string, string]>;

export const DAO_ARTS: readonly DaoArt[] = DAO_SUITS.flatMap(suit => {
  const [steady, linked, counter] = artNames[suit];
  return [
    { name: steady, suit, form: 'steady', kind: 'sword' },
    { name: linked, suit, form: 'linked', kind: 'burst' },
    { name: counter, suit, form: 'counter', kind: 'sword' },
  ] satisfies DaoArt[];
});

export const ART_FORM_LABELS: Record<DaoArt['form'], string> = {
  steady: '稳势 · 威力 +15%',
  linked: '连脉 · 每多连一眼 +20%，最多 +60%',
  counter: '破法 · 基础威力 −10%，克制时 +60%',
};

export function shuffle<T>(values: readonly T[], rng: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface DaoDeckState {
  drawPile: DaoArt[];
  hand: DaoArt[];
  discardPile: DaoArt[];
}

export function createDaoDeck(rng: () => number): DaoDeckState {
  return { drawPile: shuffle(DAO_ARTS, rng), hand: [], discardPile: [] };
}

export function drawDaoHand(deck: DaoDeckState, size: number, rng: () => number): void {
  const hand = deck.drawPile.splice(0, size);
  if (hand.length < size) {
    deck.drawPile = shuffle(deck.discardPile, rng);
    deck.discardPile = [];
    hand.push(...deck.drawPile.splice(0, size - hand.length));
  }
  deck.discardPile.push(...deck.hand);
  deck.hand = hand;
}

export function artPath(trace: DaoNetworkTrace, suit: DaoSuit) {
  return trace.sameSuitPaths[suit];
}

export function elementMatchup(art: DaoArt, opposingSuit: DaoSuit | null) {
  if (opposingSuit === null) return { label: '', bonus: 0 };
  if (SUITS[art.suit].counters === opposingSuit) return { label: '克制', bonus: art.form === 'counter' ? 60 : 30 };
  if (SUITS[opposingSuit].counters === art.suit) return { label: '被克', bonus: -20 };
  if (SUITS[opposingSuit].generates === art.suit) return { label: '受生', bonus: 15 };
  if (SUITS[art.suit].generates === opposingSuit) return { label: '助敌', bonus: 0 };
  return { label: '', bonus: 0 };
}

export function artBoardBonus(art: DaoArt, trace: DaoNetworkTrace): number {
  const extraEyes = Math.min(3, Math.max(0, artPath(trace, art.suit).length - 1));
  const formBonus = art.form === 'steady' ? 15 : art.form === 'counter' ? -10 : 15 * extraEyes;
  return 5 * extraEyes + formBonus;
}

export function daoArtPower(art: DaoArt, opposingSuit: DaoSuit | null, trace: DaoNetworkTrace): number {
  const bonus = artBoardBonus(art, trace) + elementMatchup(art, opposingSuit).bonus;
  return Math.max(0, Math.round(trace.charge[art.suit] * (1 + bonus / 100)));
}
