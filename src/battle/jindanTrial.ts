import { createDao } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, RingTrack, SimulationResult } from '../types';
import { baguaBoard, PALACES, palaceName, type SealIntent } from './bagua';
import { resolveFoeStrike, resolvePlayerStrike } from './opponent';
import { getStageRule } from './twelveStages';

export type EnemyPalace = 0 | 4;
export const TRIAL_CARDS = ['dao_chain', 'dao_jump', 'dao_gather', 'dao_sword'] as const;
export const PLAYER_QI = 2200;
export const FOE_QI = 520;
export const TURN_COST = getStageRule(3).turnCost;
const fixedRoll = () => 0.99;

export function trialOpponent(): RingTrack[] {
  const board = baguaBoard();
  board[0].slots[1] = createDao('dao_gather', 5, 'foe-gather');
  board[0].slots[2] = createDao('dao_crit', 3, 'foe-edge');
  board[0].slots[3] = createDao('dao_burst', 3, 'foe-burst');
  return board;
}

export function explainTurn(sim: SimulationResult, intent: SealIntent): string {
  const combo = sim.logs.find(e => e.contributions);
  const broken = sim.logs.find(e => e.action === 'BREAK_SEAL');
  const palace = PALACES[intent.slot];
  const lines: string[] = [];
  if (combo) {
    const slot = PALACES[combo.slotIdx];
    lines.push(`第${combo.beat}拍，内${slot}、中${slot}合气，外${slot}万剑 +${combo.qiDelta}`);
  }
  if (broken) {
    lines.push(`第${broken.beat}拍${palaceName(broken.ringIdx, broken.slotIdx)}出剑，封${palace}已破`);
  } else {
    const early = sim.logs.filter(e => e.action === 'ARRIVAL' && e.slotIdx === intent.slot && e.beat! < intent.beat);
    if (!combo && !early.some(e => e.ringIdx === 1)) lines.push(`封宫前缺少中${palace}气印`);
    lines.push(`第${intent.beat}拍外${palace}被封，反击威压增加 25%`);
  }
  return lines.join('。');
}

/** 独立演武局。仅在齐射时提交结算，试玩、预览及重开均不写轮回档。 */
export class JindanTrial {
  readonly board = baguaBoard();
  readonly cards = TRIAL_CARDS.map(id => createDao(id, 1, id));
  readonly foeBoard = trialOpponent();
  readonly baseCounter = simulateBoardTick(this.foeBoard, fixedRoll, { goldenCore: {} }).turnQiGenerated;
  playerQi = PLAYER_QI;
  foeQi = FOE_QI;
  round = 1;
  active: SimulationResult | null = null;
  constructor(readonly enemy: EnemyPalace = 4) {}

  get intent(): SealIntent { return { slot: this.enemy, beat: 6 }; }
  get ready(): boolean { return !this.active && this.playerQi > 0 && this.foeQi > 0; }

  location(card: DaoRhyme): { ring: number; slot: number } | undefined {
    for (const ring of this.board) {
      const slot = ring.slots.indexOf(card);
      if (slot >= 0) return { ring: ring.ringIdx, slot };
    }
  }

  move(card: DaoRhyme, target?: { ring: number; slot: number }): boolean {
    if (!this.ready || !this.cards.includes(card)) return false;
    if (target && this.board[target.ring]?.slots[target.slot] === undefined) return false;
    const from = this.location(card);
    if (from) this.board[from.ring].slots[from.slot] = null;
    // 卡册持有全部四张牌。覆盖目标时被替换的牌自然回到手中。
    if (target) this.board[target.ring].slots[target.slot] = card;
    return true;
  }

  preview(card?: DaoRhyme, target?: { ring: number; slot: number }): SimulationResult {
    let board = this.board;
    if (card && target) {
      board = this.board.map(r => ({ ...r, slots: r.slots.map(c => c === card ? null : c) }));
      board[target.ring].slots[target.slot] = card;
    }
    return simulateBoardTick(board, fixedRoll, { goldenCore: { intent: this.intent } });
  }

  start(): SimulationResult | null {
    if (!this.ready || !this.cards.some(card => this.location(card))) return null;
    this.active = this.preview();
    this.playerQi -= Math.min(TURN_COST, this.playerQi - 1);
    return this.active;
  }

  settle() {
    if (!this.active) return null;
    const sim = this.active;
    const broken = sim.logs.some(e => e.action === 'BREAK_SEAL');
    const strike = resolvePlayerStrike(sim.turnQiGenerated, this.foeQi);
    this.foeQi -= strike.foeLoss;
    this.playerQi += strike.playerGain;
    const power = Math.round(this.baseCounter * (broken ? 1 : 1.25));
    const loss = strike.foeDefeated ? 0 : resolveFoeStrike(power, this.playerQi).playerLoss;
    this.playerQi -= loss;
    const round = this.round++;
    this.active = null;
    return { round, strike, loss, broken, text: explainTurn(sim, this.intent) };
  }
}
