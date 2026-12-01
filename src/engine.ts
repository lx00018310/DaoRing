// ============================================================
// 运转结算仿真器 (Tick Simulation Engine)
// 严格实现方案文档第 3 节，并整合肉鸽深化机制：
// 1. 先天灵宝被动挂钩 (Relic Modifiers)
// 2. 阵盘灵脉同相共鸣 (Mono-Ring Resonance) 与道法连携 (Sequence Flow Synergy)
// 3. 天劫异象动态干预 (Tribulations)
// 4. 濒死免死逆天改命 (Rebirth Hook)
// ============================================================
import {
  BOARD,
  calcQiCost,
  getDaoConfig,
  getLevelParams,
  getRelicConfig,
  getStageConfig,
} from './config';
import type {
  DaoCategory,
  DaoRhyme,
  EnergyPulse,
  GameState,
  RelicModifiers,
  RingTrack,
  SimulationLogEntry,
  SimulationResult,
  TreasureModifiers,
  TribulationConfig,
} from './types';

import { findConfluence, PALACES, type QiStamp, type SealIntent } from './battle/bagua';

type Rng = () => number;

export interface SimulationOptions {
  relics?: string[];
  tribulation?: TribulationConfig | null;
  /** 周天全环模式：每环必走完一周天，回到起点若有上一环自动升维，释放道韵不中断传导 */
  fullCycleMode?: boolean;
  /** 天材地宝与双层组合汇总加成（玩家与对称魔修共享） */
  treasureMods?: TreasureModifiers;
  /** 金丹演武，共用逻辑拍。无封宫预告时可模拟魔修自身阵盘。 */
  goldenCore?: { intent?: SealIntent };
}

/** 汇总所装配灵宝的加成系数 */
export function aggregateRelicModifiers(relicIds: string[] = []): RelicModifiers {
  const merged: RelicModifiers = {};
  for (const id of relicIds) {
    const cfg = getRelicConfig(id);
    const m = cfg.modifiers;
    if (m.ttlBonus) merged.ttlBonus = (merged.ttlBonus ?? 0) + m.ttlBonus;
    if (m.initialQiPerTurnBonus) merged.initialQiPerTurnBonus = (merged.initialQiPerTurnBonus ?? 0) + m.initialQiPerTurnBonus;
    if (m.releaseFactorBonus) merged.releaseFactorBonus = (merged.releaseFactorBonus ?? 0) + m.releaseFactorBonus;
    if (m.freeCruiseChance) merged.freeCruiseChance = (merged.freeCruiseChance ?? 0) + m.freeCruiseChance;
    if (m.ascendBaseQiBonus) merged.ascendBaseQiBonus = (merged.ascendBaseQiBonus ?? 0) + m.ascendBaseQiBonus;
    if (m.critChanceBonus) merged.critChanceBonus = (merged.critChanceBonus ?? 0) + m.critChanceBonus;
    if (m.critFactorBonus) merged.critFactorBonus = (merged.critFactorBonus ?? 0) + m.critFactorBonus;
    if (m.jumpCloneChance) merged.jumpCloneChance = Math.max(merged.jumpCloneChance ?? 0, m.jumpCloneChance);
    if (m.hasRebirth) merged.hasRebirth = true;
  }
  return merged;
}

/** 检测某环是否处于“同相纯色共鸣”（至少有 2 个非空道韵，且全部为同一类别） */
export function checkRingResonance(ring: RingTrack): { isMono: boolean; category?: DaoCategory } {
  const activeNodes = ring.slots.filter((n) => n !== null);
  if (activeNodes.length < 2) return { isMono: false };
  const firstCat = activeNodes[0]!.category;
  const isMono = activeNodes.every((n) => n!.category === firstCat);
  return { isMono, category: isMono ? firstCat : undefined };
}

/** 创建初始能量束注入 Ring 0 / Slot 0 */
function makeInitialPulse(relicMods: RelicModifiers, tribulation?: TribulationConfig | null): EnergyPulse {
  let ttl = BOARD.initialTtl + (relicMods.ttlBonus ?? 0);
  if (tribulation?.modifiers.ttlPenalty) {
    ttl = Math.max(1, ttl - tribulation.modifiers.ttlPenalty);
  }

  return {
    id: 'P0',
    baseQi: BOARD.initialBaseQi,
    multiplier: BOARD.initialMultiplier,
    ringIdx: 0,
    slotIdx: 0,
    ttl,
    stepsInCurrentRing: 0,
    jumpCount: 0,
    reverseCount: 0,
  };
}

/** 空仿真结果 */
function emptyResult(): SimulationResult {
  return { turnQiGenerated: 0, logs: [], totalSpawned: 0, releasedCount: 0, expiredCount: 0 };
}

/**
 * 阵盘传导仿真
 */
export function simulateBoardTick(
  board: RingTrack[],
  rng: Rng = Math.random,
  options: SimulationOptions = {},
): SimulationResult {
  const logs: SimulationLogEntry[] = [];
  let seq = 0;
  let tick = 0;
  const goldenCore = options.goldenCore;
  const intent = goldenCore?.intent;
  let broken = false;
  let sealed = false;
  let combined = false;
  let stamps: QiStamp[] = [];
  const usedGates = new Set<string>();

  const relicMods = aggregateRelicModifiers(options.relics);
  const tMods: TreasureModifiers = options.treasureMods ?? {};
  const trib = options.tribulation;

  const log = (
    p: EnergyPulse,
    action: string,
    detail: string,
    extra?: Partial<SimulationLogEntry>,
  ): void => {
    logs.push({
      seq: seq++,
      ...(goldenCore && { beat: tick }),
      pulseId: p.id,
      ringIdx: p.ringIdx,
      slotIdx: p.slotIdx,
      action,
      detail,
      ...extra,
    });
  };

  const fullCycle = !!(options.fullCycleMode || goldenCore);
  const maxPulsesLimit = fullCycle ? 10 : BOARD.maxPulses;
  const unlockedRings = board.filter((r) => r.unlocked).length;
  const initPulse = makeInitialPulse(relicMods, trib);
  if (tMods.initialBaseQiBonus) initPulse.baseQi += tMods.initialBaseQiBonus;
  if (tMods.initialMultBonus) initPulse.multiplier += tMods.initialMultBonus;
  if (fullCycle) {
    initPulse.ttl = Math.max(initPulse.ttl, unlockedRings * 18 + 32);
  }
  const activeQueue: EnergyPulse[] = [initPulse];
  let totalSpawned = 1;
  let turnQiGenerated = 0;
  let releasedCount = 0;
  let expiredCount = 0;

  function release(node: DaoRhyme, pulse: EnergyPulse, contributions?: [number, number]): void {
    const effect = getDaoConfig(node.configId).effect;
    const params = getLevelParams(node.configId, node.level);
    const isMono = checkRingResonance(board[pulse.ringIdx]).isMono;
    const resonanceFactor = isMono ? 1.25 : 1;
    const power = contributions ? contributions[0] + contributions[1] : pulse.baseQi * pulse.multiplier;
    let factor =
      (params.releaseFactor ?? 1) +
      (relicMods.releaseFactorBonus ?? 0) +
      (tMods.releaseFactorBonus ?? 0) +
      (effect === 'RELEASE_SWORD' ? (tMods.swordFactorBonus ?? 0) : (tMods.burstFactorBonus ?? 0));
    if (effect === 'RELEASE_SWORD') {
      const effTtl = fullCycle ? Math.min(pulse.ttl, BOARD.initialTtl + (relicMods.ttlBonus ?? 0)) : pulse.ttl;
      factor *= 1 + (params.ttlBonusFactor ?? 0) * effTtl;
    }
    // 极尽升华连携：上一步若是增幅，释放系数额外 +0.2
    if (pulse.lastCategory === 'AMPLIFY') {
      factor += 0.2;
      log(pulse, 'SYNERGY', `【道法连携·极尽升华】增幅直入释放，系数+0.2`, {
        releaseFactorDelta: 0.2,
      });
    }
    // 天劫释放加成
    if (trib?.modifiers.releaseMultiplierBonus) {
      factor *= 1 + trib.modifiers.releaseMultiplierBonus;
    }
    // 同环纯色共鸣与天材地宝总威压倍率
    factor *= resonanceFactor * (tMods.flatPowerMult ?? 1);

    const qi = Math.floor(power * factor);
    turnQiGenerated += qi;
    releasedCount += 1;
    log(
      pulse,
      'RELEASE',
      `${node.name}(LV${node.level})${isMono ? '【共鸣】' : ''} · ${contributions ? '(' + contributions.join(' + ') + ')' : pulse.baseQi + ' × ' + pulse.multiplier.toFixed(2)} × ${factor.toFixed(2)}`,
      { qiDelta: qi, ...(contributions && { contributions }) },
    );
    if (intent && !broken && tick < intent.beat && pulse.slotIdx === intent.slot) {
      broken = true;
      log(pulse, 'BREAK_SEAL', `第${tick}拍于${PALACES[intent.slot]}宫出手，封招已破`);
    }
  }

  function visit(pulse: EnergyPulse): void {
    const arrivalRing = pulse.ringIdx;
    const arrivalSlot = pulse.slotIdx;
    const ring = board[pulse.ringIdx];

    let forcedCrossRing = false;
    let skipTtlDecay = false;

    // ---------- 步骤 A：触发当前槽位道韵 ----------
    const silenced = sealed && arrivalRing === 2 && arrivalSlot === intent?.slot;
    const node = silenced ? null : ring.slots[arrivalSlot];
    if (goldenCore) log(pulse, 'ARRIVAL', '气束抵达');
    if (silenced && ring.slots[arrivalSlot]) log(pulse, 'SILENCED', '封宫，阵眼未能发动');
    if (node !== null) {
      const cfg = getDaoConfig(node.configId);
      const params = getLevelParams(node.configId, node.level);
      const ringResonance = checkRingResonance(ring);

      // 1. 同环共鸣加成倍率 (1.25x)
      const resonanceFactor = ringResonance.isMono ? 1.25 : 1.0;

      // 2. 道法连携检查 (Sequence Synergy)
      if (pulse.lastCategory === 'AMPLIFY' && node.category === 'AMPLIFY') {
        pulse.multiplier += 0.3;
        log(pulse, 'SYNERGY', `【道法连携·聚气生锋】连续增幅，倍率+0.3→${pulse.multiplier.toFixed(2)}`, {
          multiplierDelta: 0.3,
        });
      } else if (pulse.lastCategory === 'CONDUCT' && node.category === 'CONDUCT') {
        pulse.ttl += 1;
        log(pulse, 'SYNERGY', `【道法连携·虚空借道】连续传导，TTL+1→${pulse.ttl}`, { ttlDelta: 1 });
      }

      switch (cfg.effect) {
        // ---- 释放类 ----
        case 'RELEASE_BURST':
        case 'RELEASE_SWORD': {
          release(node, pulse);
          if (fullCycle) break; // 全环模式下释放后继续走完本环并升维
          return; // 经典模式能量束终结
        }

        // ---- 增幅类 ----
        case 'GATHER': {
          const add = Math.round((params.baseQiAdd ?? 0) * resonanceFactor);
          pulse.baseQi += add;
          log(pulse, 'AMPLIFY', `${node.name}${ringResonance.isMono ? '【共鸣】' : ''} · baseQi+${add}→${pulse.baseQi}`, {
            baseQiDelta: add,
          });
          break;
        }
        case 'CRIT': {
          const multAdd = (params.multiplierAdd ?? 0) * resonanceFactor;
          pulse.multiplier += multAdd;

          const critChance = Math.min(0.95, (params.critChance ?? 0) + (relicMods.critChanceBonus ?? 0) + (tMods.critChanceBonus ?? 0));
          const critFactor = (params.critFactor ?? 1) + (relicMods.critFactorBonus ?? 0) + (tMods.critFactorBonus ?? 0);

          let detail = `${node.name}${ringResonance.isMono ? '【共鸣】' : ''} · 倍率+${multAdd.toFixed(2)}→${pulse.multiplier.toFixed(2)}`;
          const isCrit = rng() < critChance;
          let critGain: number | undefined;
          if (isCrit) {
            if (fullCycle) {
              // 全环模式防指数核爆：暴击改为基于当前倍率平方根的高额增幅（上限 +2.8）
              critGain = Math.min(2.8, Number(((critFactor - 1) * Math.max(1.2, Math.sqrt(pulse.multiplier))).toFixed(2)));
              pulse.multiplier += critGain;
              detail += ` · 暴击+${critGain.toFixed(2)}→${pulse.multiplier.toFixed(2)}`;
            } else {
              pulse.multiplier *= critFactor;
              detail += ` · 暴击×${critFactor.toFixed(2)}→${pulse.multiplier.toFixed(2)}`;
            }
          }
          log(pulse, 'AMPLIFY', detail, {
            multiplierDelta: multAdd,
            isCrit,
            critFactor: isCrit && !fullCycle ? critFactor : undefined,
            critMultiplierDelta: critGain,
          });
          break;
        }
        case 'RESONANCE': {
          const gain = (params.multiplierPerJump ?? 0) * pulse.jumpCount * resonanceFactor;
          pulse.multiplier += gain;
          log(pulse, 'AMPLIFY', `${node.name}${ringResonance.isMono ? '【共鸣】' : ''} · 升环${pulse.jumpCount}次 · 倍率+${gain.toFixed(2)}→${pulse.multiplier.toFixed(2)}`, {
            multiplierDelta: gain,
          });
          break;
        }

        // ---- 传导类 ----
        case 'FORCE_JUMP': {
          pulse.baseQi += params.baseQiBonus ?? 0;
          const jumpChance = Math.min(0.95, (params.jumpChance ?? 1) + (tMods.jumpChanceBonus ?? 0));
          const jumpMult = (params.jumpMultFactor ?? 1) + (tMods.jumpMultBonus ?? 0);
          const canJump = pulse.ringIdx + 1 < unlockedRings;
          if (canJump && (goldenCore ? !usedGates.has(node.uid) : rng() < jumpChance)) {
            if (goldenCore) usedGates.add(node.uid);
            const nextRing = board[pulse.ringIdx + 1];
            let jumpGain: number | undefined;
            if (fullCycle) {
              // 全环模式防多环连乘上天：概率升维改为高额倍率增幅（上限 +3.2）
              jumpGain = Math.min(3.2, Number(((jumpMult - 1) * Math.max(1.3, Math.sqrt(pulse.multiplier))).toFixed(2)));
              pulse.multiplier += jumpGain;
            } else {
              pulse.multiplier *= jumpMult;
            }

            // 太虚神行灵宝：升维跃迁时克隆衍生能量束（顺位偏移下一格）
            if (relicMods.jumpCloneChance && rng() < relicMods.jumpCloneChance && totalSpawned < maxPulsesLimit) {
              const cloneId = `P${totalSpawned}`;
              const clone: EnergyPulse = {
                ...pulse,
                id: cloneId,
                slotIdx: (pulse.slotIdx + 1) % ring.maxSlots,
              };
              activeQueue.push(clone);
              totalSpawned += 1;
              log(pulse, 'RELIC_CLONE', `【太虚神行】跃迁克隆衍生出 1 股新能量至 Slot${clone.slotIdx}`, {
                spawnedPulseIds: [cloneId],
                spawnedSlots: [clone.slotIdx],
                spawnedPower: { baseQi: clone.baseQi, multiplier: clone.multiplier },
              });
            }

            const fromR = pulse.ringIdx;
            const fromS = pulse.slotIdx;
            pulse.slotIdx = goldenCore ? (fromS + 1) % nextRing.maxSlots : Math.floor((fromS * nextRing.maxSlots) / ring.maxSlots);
            pulse.ringIdx += 1;
            pulse.stepsInCurrentRing = 0;
            pulse.jumpCount += 1;
            forcedCrossRing = true;
            skipTtlDecay = true;
            const jumpEffect = jumpGain === undefined ? `×${jumpMult.toFixed(2)}` : `+${jumpGain.toFixed(2)}`;
            log(
              pulse,
              'FORCE_JUMP',
              `${node.name} · ${goldenCore ? '首束升维' : '概率跃迁成功'}→Ring${pulse.ringIdx} Slot${pulse.slotIdx} · 倍率${jumpEffect}→${pulse.multiplier.toFixed(2)} · baseQi=${pulse.baseQi}（免TTL）`,
              {
                fromRing: fromR,
                fromSlot: fromS,
                toRing: pulse.ringIdx,
                toSlot: pulse.slotIdx,
                baseQiDelta: params.baseQiBonus ?? 0,
                jumpMultFactor: fullCycle ? undefined : jumpMult,
                multiplierDelta: jumpGain,
              },
            );
          } else {
            const reason = !canJump ? '已在最外环·原环顺传' : goldenCore ? '本眼已引渡首束·原环顺传' : '未触发跃迁·原环顺传';
            log(pulse, 'FORCE_JUMP', `${node.name} · ${reason} · baseQi=${pulse.baseQi}`, {
              baseQiDelta: params.baseQiBonus ?? 0,
            });
          }
          break;
        }
        case 'REVERSE_FLOW': {
          if (
            pulse.ringIdx > 0 &&
            pulse.reverseCount < (params.maxTriggers ?? 0) &&
            rng() < (params.reverseChance ?? 0)
          ) {
            const innerRing = board[pulse.ringIdx - 1];
            const fromR = pulse.ringIdx;
            const fromS = pulse.slotIdx;
            pulse.slotIdx = Math.floor((pulse.slotIdx * innerRing.maxSlots) / ring.maxSlots);
            pulse.ringIdx -= 1;
            pulse.stepsInCurrentRing = 0;
            pulse.reverseCount += 1;
            pulse.ttl += params.ttlRestore ?? 0;
            forcedCrossRing = true;
            log(pulse, 'REVERSE_FLOW', `${node.name} · 倒灌→Ring${pulse.ringIdx} Slot${pulse.slotIdx} · TTL+${params.ttlRestore}→${pulse.ttl}（${pulse.reverseCount}/${params.maxTriggers}）`, {
              fromRing: fromR,
              fromSlot: fromS,
              toRing: pulse.ringIdx,
              toSlot: pulse.slotIdx,
            });
          }
          break;
        }
        case 'CHAIN_SPLIT': {
          const guaranteed = params.guaranteedSplits ?? 0;
          const extraChance = Math.min(0.95, (params.extraSplitChance ?? 0) + (tMods.extraSplitChanceBonus ?? 0));
          const extra = rng() < extraChance ? 1 : 0;
          const splitCount = guaranteed + extra;
          const spawnedIds: string[] = [];
          const spawnedSlots: number[] = [];
          const spawnedRings: number[] = [];
          const spawnedPower = fullCycle
            ? {
                baseQi: Math.max(10, Math.round(pulse.baseQi * 0.5)),
                multiplier: Math.max(1, Number((pulse.multiplier * 0.65).toFixed(2))),
              }
            : { baseQi: pulse.baseQi, multiplier: pulse.multiplier };
          for (let i = 0; i < splitCount; i += 1) {
            if (totalSpawned >= maxPulsesLimit) {
              log(pulse, 'SPLIT_LIMIT', `衍生能量已达上限 ${maxPulsesLimit}，停止分裂`);
              break;
            }
            const finishedRing = !!goldenCore && pulse.stepsInCurrentRing + 1 >= ring.maxSlots;
            const childRing = pulse.ringIdx + Number(finishedRing);
            if (finishedRing && childRing >= unlockedRings) break;
            const sIdx = finishedRing ? i % board[childRing].maxSlots : (pulse.slotIdx + 1 + i) % ring.maxSlots;
            const cloneId = `P${totalSpawned}`;
            const clone: EnergyPulse = {
              ...pulse,
              ...spawnedPower,
              id: cloneId,
              ringIdx: childRing,
              slotIdx: sIdx,
              jumpCount: pulse.jumpCount + Number(finishedRing),
              stepsInCurrentRing: finishedRing ? 0 : pulse.stepsInCurrentRing + Number(!!goldenCore),
              ttl: fullCycle ? Math.min(pulse.ttl, 5) : pulse.ttl,
            };
            activeQueue.push(clone);
            totalSpawned += 1;
            spawnedIds.push(cloneId);
            spawnedSlots.push(sIdx);
            spawnedRings.push(childRing);
          }
          log(pulse, 'CHAIN_SPLIT', `${node.name} · 分裂${spawnedIds.length}股（额外${(extraChance * 100).toFixed(0)}%）`, {
            spawnedPulseIds: spawnedIds,
            spawnedSlots,
            ...(goldenCore && { spawnedRings }),
            spawnedPower,
          });
          break;
        }
      }

      pulse.lastCategory = node.category;
    }

    if (goldenCore && !combined && arrivalRing < 2) {
      stamps.push({ beat: tick, pulse: { ...pulse, ringIdx: arrivalRing, slotIdx: arrivalSlot } });
    }

    // ---------- 步骤 B：步数寿命衰减 ----------
    if (!skipTtlDecay) {
      // 天衍神算灵宝：顺时针巡航时概率免扣 TTL
      if (relicMods.freeCruiseChance && rng() < relicMods.freeCruiseChance) {
        log(pulse, 'CRUISE_LUCKY', `【天衍神算】灵光一闪，本次位移免扣 TTL（剩余 ${pulse.ttl}）`);
      } else {
        pulse.ttl -= 1;
        if (pulse.ttl <= 0) {
          expiredCount += 1;
          log(pulse, 'EXPIRE', '步数耗尽消散（得分 0）');
          return;
        }
      }
    }

    // ---------- 步骤 C：默认移动与满圈自动升环 ----------
    if (!forcedCrossRing) {
      const currentRing = board[pulse.ringIdx];
      const fromR = pulse.ringIdx;
      const fromS = pulse.slotIdx;
      pulse.stepsInCurrentRing += 1;
      if (pulse.stepsInCurrentRing >= currentRing.maxSlots) {
        if (pulse.ringIdx + 1 < unlockedRings) {
          const nextRing = board[pulse.ringIdx + 1];
          pulse.slotIdx = fullCycle ? 0 : Math.floor((pulse.slotIdx * nextRing.maxSlots) / currentRing.maxSlots);
          pulse.ringIdx += 1;
          pulse.stepsInCurrentRing = 0;
          pulse.jumpCount += 1;

          // 五行转轮灵宝：升环增加 baseQi
          if (relicMods.ascendBaseQiBonus) {
            pulse.baseQi += relicMods.ascendBaseQiBonus;
            log(pulse, 'AUTO_ASCEND', `走满一圈 · 自动升环→Ring${pulse.ringIdx} Slot${pulse.slotIdx} · 【五行转轮】baseQi+${relicMods.ascendBaseQiBonus}→${pulse.baseQi}`, {
              fromRing: fromR,
              fromSlot: fromS,
              toRing: pulse.ringIdx,
              toSlot: pulse.slotIdx,
              baseQiDelta: relicMods.ascendBaseQiBonus,
            });
          } else {
            log(pulse, 'AUTO_ASCEND', `走满一圈 · 自动升环→Ring${pulse.ringIdx} Slot${pulse.slotIdx}`, {
              fromRing: fromR,
              fromSlot: fromS,
              toRing: pulse.ringIdx,
              toSlot: pulse.slotIdx,
            });
          }
        } else if (fullCycle) {
          expiredCount += 1;
          log(pulse, 'EXPIRE', '周天全环圆满归元');
          return;
        } else {
          pulse.slotIdx = (pulse.slotIdx + 1) % currentRing.maxSlots;
          log(pulse, 'OUTER_LOOP', `最外环巡航→Slot${pulse.slotIdx}`, {
            fromRing: fromR,
            fromSlot: fromS,
            toRing: fromR,
            toSlot: pulse.slotIdx,
          });
        }
      } else {
        pulse.slotIdx = (pulse.slotIdx + 1) % currentRing.maxSlots;
        log(pulse, 'MOVE', `顺时针→Slot${pulse.slotIdx}（${pulse.stepsInCurrentRing}/${currentRing.maxSlots}）`, {
          fromRing: fromR,
          fromSlot: fromS,
          toRing: fromR,
          toSlot: pulse.slotIdx,
        });
      }
    }

    activeQueue.push(pulse);
  }

  while ((activeQueue.length || (intent && !broken && !sealed)) && tick < BOARD.maxTicksPerTurn) {
    tick++;
    if (!goldenCore) {
      visit(activeQueue.shift()!);
      continue;
    }
    if (intent && tick === intent.beat && !broken) {
      sealed = true;
      log({ ...initPulse, ringIdx: 2, slotIdx: intent.slot }, 'SEAL', `第${tick}拍封外${PALACES[intent.slot]}`);
    }
    // 冻结本拍到达者。访问途中生成的气束只参与下一拍。
    const arrivals = activeQueue.splice(0).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    stamps = stamps.filter(s => s.beat === tick - 1);
    for (const pulse of arrivals) visit(pulse);
    if (combined) continue;
    const pair = findConfluence(stamps, tick, board, sealed ? intent?.slot : undefined);
    if (!pair) continue;
    combined = true;
    const [inner, middle] = pair.map(s => s.pulse);
    const powers: [number, number] = [inner.baseQi * inner.multiplier, middle.baseQi * middle.multiplier];
    const strongest = powers[0] === powers[1]
      ? (Number(inner.id.slice(1)) < Number(middle.id.slice(1)) ? inner : middle)
      : (powers[0] > powers[1] ? inner : middle);
    const target = { ...strongest, ringIdx: 2 };
    release(board[2].slots[target.slotIdx]!, target, powers);
  }

  if (tick >= BOARD.maxTicksPerTurn && activeQueue.length > 0) {
    log(makeInitialPulse(relicMods, trib), 'TICK_LIMIT', `达到步数上限 ${BOARD.maxTicksPerTurn}，剩余 ${activeQueue.length} 股能量强制回收`);
  }

  return { turnQiGenerated, logs, totalSpawned, releasedCount, expiredCount };
}

/** 本轮应付真气。免费次数存在时，预告与扣费均为零。 */
export function getEffectiveQiCost(state: GameState): number {
  return state.freeTurnsLeft > 0 ? 0 : state.nextQiCost;
}

/** 完整运转，依次执行费用判定、仿真与结算。 */
export function runTurn(
  state: GameState,
  rng: Rng = Math.random,
): { result: SimulationResult; charged: number; cleared: boolean } {
  if (state.isGameOver || state.isVictory) return { result: emptyResult(), charged: 0, cleared: false };

  // 灵宝加成解析
  const relicMods = aggregateRelicModifiers(state.relics);

  // 步骤 1：前置检定与扣费
  const effectiveCost = getEffectiveQiCost(state);
  let charged = 0;
  if (state.freeTurnsLeft > 0) {
    // 天劫赋予的免费运转
    charged = 0;
    state.freeTurnsLeft -= 1;
  } else {
    // 检查气池是否足够
    if (state.currentQi < effectiveCost) {
      // 逆天改命免死判定 (天道生机)
      if (relicMods.hasRebirth && !state.rebirthUsed) {
        state.rebirthUsed = true;
        state.currentQi += 30;
      } else {
        state.isGameOver = true;
        return { result: emptyResult(), charged: 0, cleared: false };
      }
    }

    charged = Math.min(state.currentQi, effectiveCost);
    state.currentQi -= charged;
  }

  // 灵宝“混沌青莲”每轮运转额外补助真气
  if (relicMods.initialQiPerTurnBonus) {
    state.currentQi += relicMods.initialQiPerTurnBonus;
  }

  state.turnCountInStage += 1;
  state.runStats.turnsPlayed += 1;

  // 动态指数（九霄神雷可能重载指数）
  const exponent = state.activeTribulation?.modifiers.costExponentOverride ?? BOARD.qiCostExponent;
  state.nextQiCost = calcQiCost(
    getStageConfig(state.realm, state.subStage).baseCost,
    state.turnCountInStage + 1,
    exponent,
  );

  // 步骤 2~3：传导仿真
  const result = simulateBoardTick(state.board, rng, {
    relics: state.relics,
    tribulation: state.activeTribulation,
  });

  // 步骤 4：气池结算与破关判定
  state.currentQi += result.turnQiGenerated;
  state.runStats.totalQiGenerated += result.turnQiGenerated;
  state.runStats.highestSingleQi = Math.max(state.runStats.highestSingleQi, result.turnQiGenerated);

  const cleared = result.turnQiGenerated >= state.stageThreshold;
  if (cleared) {
    state.runStats.stagesCleared += 1;
  }

  return { result, charged, cleared };
}
