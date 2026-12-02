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

type Rng = () => number;

export interface SimulationOptions {
  relics?: string[];
  tribulation?: TribulationConfig | null;
  /** 周天全环模式：每环必走完一周天，回到起点若有上一环自动升维，释放道韵不中断传导 */
  fullCycleMode?: boolean;
  /** 天材地宝与双层组合汇总加成（玩家与对称魔修共享） */
  treasureMods?: TreasureModifiers;
  /** 主光晕走满每环，升维不跳眼，逆流只回气（接入 networkLeapTargets 后支持动态网络跃迁）。 */
  continuousRings?: boolean;
  /** 动态道运网络：源节点线性索引 -> 跃迁目标 */
  networkLeapTargets?: ReadonlyMap<number, { ring: number; slot: number }>;
  /** 动态道运网络：源节点线性索引 -> 分光支脉目标 */
  networkBranchTargets?: ReadonlyMap<number, { ring: number; slot: number }>;
  /** 动态道运网络：源节点线性索引 -> 共鸣同纹邻接数 */
  networkResonanceCounts?: ReadonlyMap<number, number>;
  mainReleaseBoost?: (pulse: EnergyPulse) => {
    multiplier: number;
    label: string;
    baseQiAdd?: number;
    multAdd?: number;
  } | undefined;
  branchReleaseBoost?: (pulse: EnergyPulse) => { multiplier: number; label: string } | undefined;
  onMainRune?: (
    pulse: EnergyPulse, node: DaoRhyme,
    emit: (action: string, detail: string, fields?: Partial<SimulationLogEntry>) => void,
  ) => void;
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
  board: readonly RingTrack[],
  rng: Rng = Math.random,
  options: SimulationOptions = {},
): SimulationResult {
  const logs: SimulationLogEntry[] = [];
  let seq = 0;
  let tick = 0;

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
      pulseId: p.id,
      ringIdx: p.ringIdx,
      slotIdx: p.slotIdx,
      action,
      detail,
      ...extra,
    });
  };

  const fullCycle = !!options.fullCycleMode;
  const continuous = !!options.continuousRings;
  const maxPulsesLimit = fullCycle ? continuous ? unlockedPulseBudget(board) : 10 : BOARD.maxPulses;
  const unlockedRings = board.filter((r) => r.unlocked).length;
  const initPulse = makeInitialPulse(relicMods, trib);
  if (tMods.initialBaseQiBonus) initPulse.baseQi += tMods.initialBaseQiBonus;
  if (tMods.initialMultBonus) initPulse.multiplier += tMods.initialMultBonus;
  if (fullCycle) {
    initPulse.ttl = Math.max(initPulse.ttl, unlockedRings * 18 + 32);
  }
  const activeQueue: EnergyPulse[] = [initPulse];
  const usedNetworkLeaps = new Set<number>();
  let totalSpawned = 1;
  let turnQiGenerated = 0;
  let releasedCount = 0;
  let expiredCount = 0;

  while (activeQueue.length > 0 && tick < BOARD.maxTicksPerTurn) {
    tick += 1;
    const pulse = activeQueue.shift()!;
    const ring = board[pulse.ringIdx];

    let forcedCrossRing = false;
    let skipTtlDecay = false;

    // ---------- 步骤 A：触发当前槽位道韵 ----------
    const node = ring.slots[pulse.slotIdx];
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
      } else if ((!continuous || pulse.id === 'P0') && pulse.lastCategory === 'CONDUCT' && node.category === 'CONDUCT') {
        pulse.ttl += 1;
        log(pulse, 'SYNERGY', `【道法连携·虚空借道】连续传导，TTL+1→${pulse.ttl}`, { ttlDelta: 1 });
      }

      switch (cfg.effect) {
        // ---- 释放类 ----
        case 'RELEASE_BURST':
        case 'RELEASE_SWORD': {
          let factor =
            (params.releaseFactor ?? 1) +
            (relicMods.releaseFactorBonus ?? 0) +
            (tMods.releaseFactorBonus ?? 0) +
            (cfg.effect === 'RELEASE_SWORD' ? (tMods.swordFactorBonus ?? 0) : (tMods.burstFactorBonus ?? 0));
          if (cfg.effect === 'RELEASE_SWORD') {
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
          const mainBoost = pulse.id === 'P0' ? options.mainReleaseBoost?.(pulse) : undefined;
          const branchBoost = pulse.id !== 'P0' ? options.branchReleaseBoost?.(pulse) : undefined;
          const boost = mainBoost ?? branchBoost;
          const effBaseQi = pulse.baseQi + (mainBoost?.baseQiAdd ?? 0);
          const effMult = pulse.multiplier + (mainBoost?.multAdd ?? 0);
          factor *= boost?.multiplier ?? 1;

          const qi = Math.floor(effBaseQi * effMult * factor);
          turnQiGenerated += qi;
          releasedCount += 1;
          const effectName = boost ? `${node.name} · ${boost.label}` : node.name;
          log(
            pulse,
            'RELEASE',
            `${effectName}(LV${node.level})${ringResonance.isMono ? '【共鸣】' : ''} · ${pulse.baseQi} × ${pulse.multiplier.toFixed(2)} × ${factor.toFixed(2)}`,
            { qiDelta: qi, ...(continuous && { sourceRing: pulse.ringIdx, configId: node.configId, effectName }) },
          );
          if (fullCycle) break; // 全环模式下释放后继续走完本环并升维
          continue; // 经典模式能量束终结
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
          const curLinearIdx = pulse.ringIdx * ring.maxSlots + pulse.slotIdx;
          const netLinks = continuous ? (options.networkResonanceCounts?.get(curLinearIdx) ?? 0) : 0;
          const gain = (params.multiplierPerJump ?? 0) * (pulse.jumpCount + netLinks) * resonanceFactor;
          pulse.multiplier += gain;
          log(pulse, 'AMPLIFY', `${node.name}${ringResonance.isMono ? '【共鸣】' : ''}${netLinks > 0 ? ` · 邻域共鸣${netLinks}眼` : ` · 升环${pulse.jumpCount}次`} · 倍率+${gain.toFixed(2)}→${pulse.multiplier.toFixed(2)}`, {
            multiplierDelta: gain,
            ...(continuous && { sourceRing: pulse.ringIdx, effectName: netLinks > 0 ? `共鸣枢(${netLinks}连)` : node.name, configId: node.configId }),
          });
          break;
        }

        // ---- 传导类 ----
        case 'FORCE_JUMP': {
          pulse.baseQi += params.baseQiBonus ?? 0;
          if (continuous) {
            const gain = Math.min(1.25, (params.jumpMultFactor ?? 1) - 0.85);
            pulse.multiplier += gain;
            const curLinearIdx = pulse.ringIdx * ring.maxSlots + pulse.slotIdx;
            const netTarget = pulse.id === 'P0' ? options.networkLeapTargets?.get(curLinearIdx) : undefined;
            if (netTarget && !usedNetworkLeaps.has(curLinearIdx) && netTarget.ring < unlockedRings) {
              usedNetworkLeaps.add(curLinearIdx);
              const fromR = pulse.ringIdx;
              const fromS = pulse.slotIdx;
              pulse.ringIdx = netTarget.ring;
              pulse.slotIdx = netTarget.slot;
              pulse.stepsInCurrentRing = netTarget.slot;
              pulse.jumpCount += 1;
              forcedCrossRing = true;
              skipTtlDecay = true;
              log(pulse, 'FORCE_JUMP', `跃迁架桥→第${netTarget.ring + 1}环${netTarget.slot + 1}眼 · 倍率+${gain.toFixed(2)}`, {
                fromRing: fromR,
                fromSlot: fromS,
                toRing: netTarget.ring,
                toSlot: netTarget.slot,
                baseQiDelta: params.baseQiBonus ?? 0,
                multiplierDelta: gain,
                sourceRing: fromR,
                effectName: '跃迁架桥',
                configId: node.configId,
              });
              break;
            }
            log(pulse, 'AMPLIFY', '升维蓄势', {
              baseQiDelta: params.baseQiBonus, multiplierDelta: gain,
              sourceRing: pulse.ringIdx, effectName: '升维蓄势', configId: node.configId,
            });
            break;
          }
          const jumpChance = Math.min(0.95, (params.jumpChance ?? 1) + (tMods.jumpChanceBonus ?? 0));
          const jumpMult = (params.jumpMultFactor ?? 1) + (tMods.jumpMultBonus ?? 0);
          const canJump = pulse.ringIdx + 1 < unlockedRings;
          if (canJump && rng() < jumpChance) {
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
            pulse.slotIdx = Math.floor((pulse.slotIdx * nextRing.maxSlots) / ring.maxSlots);
            pulse.ringIdx += 1;
            pulse.stepsInCurrentRing = 0;
            pulse.jumpCount += 1;
            forcedCrossRing = true;
            skipTtlDecay = true;
            const jumpEffect = jumpGain === undefined ? `×${jumpMult.toFixed(2)}` : `+${jumpGain.toFixed(2)}`;
            log(
              pulse,
              'FORCE_JUMP',
              `${node.name} · 概率跃迁成功→Ring${pulse.ringIdx} Slot${pulse.slotIdx} · 倍率${jumpEffect}→${pulse.multiplier.toFixed(2)} · baseQi=${pulse.baseQi}（免TTL）`,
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
            const reason = canJump ? '未触发跃迁·原环顺传' : '已在最外环·原环顺传';
            log(pulse, 'FORCE_JUMP', `${node.name} · ${reason} · baseQi=${pulse.baseQi}`, {
              baseQiDelta: params.baseQiBonus ?? 0,
            });
          }
          break;
        }
        case 'REVERSE_FLOW': {
          if (continuous) {
            const added = 10 + node.level * 5;
            const multGain = Number((0.18 + node.level * 0.08).toFixed(2));
            pulse.baseQi += added;
            pulse.multiplier += multGain;
            log(pulse, 'AMPLIFY', `回溯重鸣 · 气+${added} 倍率+${multGain}`, {
              baseQiDelta: added, multiplierDelta: multGain, sourceRing: pulse.ringIdx, effectName: '回溯重鸣', configId: node.configId,
            });
            break;
          }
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
          const extra = !continuous && rng() < extraChance ? 1 : 0;
          const splitCount = guaranteed + extra;
          const spawnedIds: string[] = [];
          const spawnedSlots: number[] = [];
          const spawnedRings: number[] = [];
          const spawnedPower = fullCycle
            ? {
                baseQi: Math.max(10, Math.round(pulse.baseQi * (continuous ? 0.36 + (node.level - 1) * 0.032 : 0.5))),
                multiplier: Math.max(1, Number((pulse.multiplier * (continuous ? 0.55 : 0.65)).toFixed(2))),
              }
            : { baseQi: pulse.baseQi, multiplier: pulse.multiplier };
          for (let i = 0; i < splitCount; i += 1) {
            if (totalSpawned >= maxPulsesLimit || (continuous && pulse.id !== 'P0')) {
              log(pulse, 'SPLIT_LIMIT', `衍生能量已达上限 ${maxPulsesLimit}，停止分裂`);
              break;
            }
            const offset = 1 + i;
            const curLinearIdx = pulse.ringIdx * ring.maxSlots + pulse.slotIdx;
            const customBranch = continuous && i === 0 ? options.networkBranchTargets?.get(curLinearIdx) : undefined;
            const targetRing = customBranch ? customBranch.ring : (continuous ? pulse.ringIdx + Math.floor((pulse.slotIdx + offset) / ring.maxSlots) : pulse.ringIdx);
            if (continuous && targetRing >= unlockedRings) break;
            const sIdx = customBranch ? customBranch.slot : (pulse.slotIdx + offset) % ring.maxSlots;
            const cloneId = `P${totalSpawned}`;
            const clone: EnergyPulse = {
              ...pulse,
              ...spawnedPower,
              id: cloneId,
              ringIdx: targetRing,
              slotIdx: sIdx,
              ...(continuous && { stepsInCurrentRing: sIdx, jumpCount: pulse.jumpCount + targetRing - pulse.ringIdx }),
              ttl: fullCycle ? Math.min(pulse.ttl, continuous ? ring.maxSlots : 5) : pulse.ttl,
            };
            activeQueue.push(clone);
            totalSpawned += 1;
            spawnedIds.push(cloneId);
            spawnedSlots.push(sIdx);
            spawnedRings.push(targetRing);
          }
          log(pulse, 'CHAIN_SPLIT', continuous ? `${node.name} · 分出一道半速余光`
            : `${node.name} · 分裂${spawnedIds.length}股（额外${(extraChance * 100).toFixed(0)}%）`, {
            spawnedPulseIds: spawnedIds,
            spawnedSlots,
            ...(continuous && { spawnedRings, sourceRing: pulse.ringIdx, effectName: node.name }),
            spawnedPower,
          });
          break;
        }
      }

      pulse.lastCategory = node.category;
      if (options.onMainRune && pulse.id === 'P0') {
        options.onMainRune(pulse, node, (action, detail, fields) => {
          if (action === 'RELEASE') {
            turnQiGenerated += fields?.qiDelta ?? 0;
            releasedCount++;
          }
          log(pulse, action, detail, fields);
        });
      }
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
          continue;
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
          continue;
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

  if (tick >= BOARD.maxTicksPerTurn && activeQueue.length > 0) {
    log(makeInitialPulse(relicMods, trib), 'TICK_LIMIT', `达到步数上限 ${BOARD.maxTicksPerTurn}，剩余 ${activeQueue.length} 股能量强制回收`);
  }

  return { turnQiGenerated, logs, totalSpawned, releasedCount, expiredCount };
}

function unlockedPulseBudget(board: readonly RingTrack[]): number {
  return Math.min(25, 5 + 2 * board.filter(ring => ring.unlocked).length);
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
