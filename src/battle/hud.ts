// ============================================================
// 斗法模式 · DOM HUD、本世总修为滚动、道韵升阶过关弹窗与连击/特写控制层
// （已移除参悟天赋面板与连携账本）
// ============================================================
import { BOARD, getRelicConfig } from '../config';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, describeBattleDao, formatQi, shortName } from './daoVisual';
import { FOE_CUTIN_FILES, FOE_CUTIN_STYLE } from './foes';
import { getHeroArtStyle } from './heroArts';
import { artifactSvg } from './render';
import { sfx } from './sfx';
import {
  claimStackedReward,
  buyExtraLootTreasure,
  buyLootCharmUpgrade,
  buyLootMysteryTreasure,
  claimFreeLootTreasure,
  currentRule,
  findTripleFusion,
  getBattleState,
  proceedToNextStageAfterLoot,
  setInspectedSlot,
  setSelectedCardUid,
  settleCurrentRunKarma,
  type BufferedAttack,
  type RunHighlights,
} from './state';
import { stackedInitialPower, stackedRuneLabel, stackedStageRule } from './stackedRings';
import { SUITS } from './daoDeck';
import { rankFoeDeckSpectrum } from './divination';
import { renderStackedControls } from './stackedHud';
import type { ClashResult, OpponentProfile, OpponentTurnSim } from './opponent';
import {
  findCraftableRecipesForCandidate,
  getTreasureConfig,
  type RecipeConfig,
} from './treasures';
import { SLOTS_PER_RING, getStageRule } from './twelveStages';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

let toastTimer = 0;
let cultAnimRaf = 0;
let displayedCult = 0;

export function toast(msg: string, ms = 2500): void {
  const toastEl = $('toast');
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

export function setHint(html: string): void {
  $('hint').innerHTML = html;
}

export function updateZoomButtonLabel(zoomIn: boolean): void {
  $('btn-zoom').textContent = zoomIn ? '🔭 拉远全境' : '🔍 拉近阵盘';
}

export function animateTotalCultivation(prev: number, next: number, crossedMilestone: number | null): void {
  window.cancelAnimationFrame(cultAnimRaf);
  const el = $('cult-val');
  const start = performance.now();
  const dur = 320;
  const from = Math.max(displayedCult, prev);

  if (crossedMilestone) {
    sfx.chime(4);
    el.classList.remove('milestone');
    void el.offsetWidth;
    el.classList.add('milestone');
    toast(`本世总修为突破 ${formatQi(crossedMilestone)}！`, 2600);
  }

  const tick = (now: number) => {
    const u = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - u, 3);
    displayedCult = Math.round(from + (next - from) * eased);
    el.textContent = formatQi(displayedCult);
    if (u < 1) {
      cultAnimRaf = requestAnimationFrame(tick);
    } else {
      displayedCult = next;
      el.textContent = formatQi(next);
    }
  };
  cultAnimRaf = requestAnimationFrame(tick);
}

export function resetDisplayedCultivation(): void {
  window.cancelAnimationFrame(cultAnimRaf);
  displayedCult = 0;
  $('cult-val').textContent = '0';
  $('cult-val').classList.remove('milestone');
}

export function updateHud(base: number, mult: number, total: number): void {
  const st = getBattleState();
  const rule = currentRule();
  const foe = st.opponent;
  const ev = st.treasureEval;

  const retreat = st.stacked && (st.runStatus === 'REWARD' || st.runStatus === 'ASCENDED');
  $('stage').classList.toggle('retreat', !!retreat);
  $('stage').classList.toggle('in-playback', !!st.playback);
  $('stage-title').textContent = `第 ${rule.stageNumber} 关 · ${rule.stageTitle}`;
  const coreBadge = $('core-badge');
  coreBadge.textContent = rule.coreName && !st.stacked
    ? `${rule.coreName}已凝（锁 ${rule.lockedRings} 环）`
    : `${rule.realmName} · ${rule.activeRingCount} 环`;

  // 唯一核心数值：我方修为（血条 + 货币）
  const cultPct = Math.max(0, Math.min(100, (st.cultivation / Math.max(1, st.maxQi)) * 100));
  $('qi-fill').style.width = `${cultPct.toFixed(1)}%`;
  $('qi-txt').textContent = `${formatQi(st.cultivation)}`;
  const turnSpend = Math.min(rule.turnCost, Math.max(0, st.cultivation - 1));
  $('cost-txt').hidden = !!st.stacked;
  $('cost-txt').textContent = `运阵耗 ${turnSpend}`;

  // 我方天材地宝 + 激活标签羁绊 + 本命仙宝
  const trBar = $('treasures-bar');
  const chips: HTMLElement[] = [];
  for (const rec of ev.forgedRecipes) {
    const c = document.createElement('span');
    c.className = 'tr-chip forged';
    c.textContent = `✦ ${rec.name.replace('本命·', '')}`;
    c.title = `${rec.name}：${rec.description}`;
    chips.push(c);
  }
  for (const syn of ev.activeSynergies) {
    const c = document.createElement('span');
    c.className = 'tr-chip syn';
    c.textContent = `${syn.tag}×${syn.count} ${syn.name}`;
    c.title = `${syn.name}（${syn.count}件）：${syn.desc}`;
    chips.push(c);
  }
  for (const t of ev.treasures) {
    const c = document.createElement('span');
    c.className = 'tr-chip';
    c.textContent = `${t.glyph}·${t.name}`;
    c.title = `${t.name} [${t.tags.join('/')}]：${t.description}`;
    chips.push(c);
  }
  trBar.replaceChildren(...chips);
  $('cult-label').textContent = st.stacked ? '天赋' : '天材地宝';
  if (st.stacked) {
    const { label, strong, scores } = st.stacked.physique;
    const chip = document.createElement('span');
    chip.className = 'tr-chip';
    const strengths = strong.map(({ suit }) => SUITS[suit].name).join('、');
    chip.textContent = strengths ? `${label} · ${strengths}` : label;
    chip.title = scores.map(({ suit, score }) => `${SUITS[suit].name} ${formatQi(Math.round(score))}`).join(' · ');
    trBar.append(chip);
  }

  const relicBox = $('relics-bar');
  relicBox.replaceChildren(
    ...st.relics.map((id) => {
      const cfg = getRelicConfig(id);
      const chip = document.createElement('span');
      chip.className = 'relic-chip';
      chip.textContent = cfg.name.slice(0, 1);
      chip.title = `${cfg.name}：${cfg.description}`;
      return chip;
    }),
  );

  // 魔修修为与高一环天材地宝预览（可炼化项自动金光闪烁）
  $('foe-name').textContent = foe.name;
  $('th-txt').textContent = `魔修修为 ${formatQi(foe.cultivation)}/${formatQi(foe.maxCultivation)}`;
  const foePct = Math.max(0, Math.min(100, (foe.cultivation / Math.max(1, foe.maxCultivation)) * 100));
  $('foe-fill').style.width = `${foePct.toFixed(1)}%`;
  const ringLead = foe.unlockedRings > rule.unlockedRings ? '领先 1 环' : '双方同环';
  $('foe-ring-badge').hidden = !!foe.stacked;
  $('foe-ring-badge').textContent = `${ringLead} · ${foe.unlockedRings} 环 · 估威 ${formatQi(foe.estimatedPower)}`;

  const foeTrBar = $('foe-treasures-bar');
  foeTrBar.replaceChildren(
    ...foe.treasures.map((id) => {
      const t = getTreasureConfig(id);
      const craftable = findCraftableRecipesForCandidate(st.treasures, id);
      const chip = document.createElement('span');
      chip.className = `tr-chip${craftable.length > 0 ? ' craftable' : ''}`;
      chip.textContent = craftable.length > 0 ? `✦ ${t.name}(可炼化)` : `${t.glyph}·${t.name}`;
      chip.title = craftable.length > 0
        ? `夺取「${t.name}」可立刻炼化【${craftable[0].name}】！
${t.description}`
        : `${t.name} [${t.tags.join('/')}]：${t.description}`;
      chip.onclick = () => openSpyModal();
      return chip;
    }),
  );
  if (foe.stacked) {
    const ranked = rankFoeDeckSpectrum(foe.stacked.deck.deck, foe.stacked.deck.discardPile, foe.stacked.trace);
    const unseenCount = foe.stacked.deck.drawPile.length + foe.stacked.deck.hand.length;
    const header = document.createElement('span');
    header.className = 'foe-deck-kicker';
    header.textContent = `魔修12张牌库(未发${unseenCount}) · 红攻→蓝守：`;
    foeTrBar.append(header);
    for (const item of ranked) {
      const suit = SUITS[item.art.suit];
      const role = item.art.role === 'attack' ? '攻' : '守';
      const chip = document.createElement('span');
      chip.className = `tr-chip foe-spectrum-chip${item.played ? ' is-played' : ''}`;
      chip.style.borderColor = item.color;
      chip.style.color = item.played ? '#7f9894' : item.color;
      chip.textContent = `${suit.mark}${item.art.name}[${role}]${item.played ? '·已出' : ''}`;
      chip.title = `[${item.art.tag}] ${item.art.desc} · 估威 ${formatQi(item.power)}${item.played ? '（本轮前已出）' : '（仍在未发牌堆）'}`;
      foeTrBar.append(chip);
    }
  }

  updateBattleScore(base, mult, total);

  const drainPct = Math.round(Math.min(60, (0.35 + (ev.modifiers.drainRatioBonus ?? 0)) * 100));
  const activeSlots = rule.activeRingCount * SLOTS_PER_RING;
  $('window-tip').textContent = `活跃 ${rule.activeRingCount} 环（${activeSlots} 位）· 先攻吸纳实际伤害的 ${drainPct}% · 魔修存活则反攻`;
  if (st.stacked) $('window-tip').textContent = `已开放 ${rule.activeRingCount} 环 · ${activeSlots} / 108 眼`;

  const locked = !!st.playback || st.runStatus !== 'PLAYING';
  $<HTMLButtonElement>('btn-run').disabled = locked || (!!st.stacked && (!st.stacked.selectedSlots[0] || !st.stacked.selectedSlots[1]));
  $<HTMLButtonElement>('btn-fuse').disabled = locked || !findTripleFusion();
  $<HTMLButtonElement>('btn-autofill').disabled = locked || st.hand.length === 0;
  $('btn-fuse').hidden = $('btn-autofill').hidden = !!st.stacked;
  $('btn-ledger').hidden = !st.stacked;
  $<HTMLButtonElement>('btn-ledger').disabled = locked || st.ledger.length === 0;
  $<HTMLSelectElement>('jump-stage').disabled = locked;
  $<HTMLButtonElement>('btn-spy').disabled = locked;
  const fleeBtn = $<HTMLButtonElement>('btn-flee');
  fleeBtn.hidden = !!st.stacked;
  fleeBtn.textContent = `💨 遁走(-${formatQi(st.fleeCost)}修为)`;
  fleeBtn.disabled = locked || st.cultivation <= st.fleeCost;
}

export function openStackedLedger(): void {
  const st = getBattleState();
  const modal = $('modal');
  if (!st.stacked || st.playback || st.runStatus !== 'PLAYING' || !st.ledger.length || !modal.hidden) return;
  modal.innerHTML = `<div class="modal-card">
    <div class="modal-head-row"><h2>逐眼战报</h2><button class="cam-btn" id="close-ledger">返回阵盘</button></div>
    <p>本轮道法威力 ${formatQi(st.lastTurnSummary?.totalQi ?? 0)}</p>
    <ol class="stack-ledger">${st.ledger.map(entry => `<li><span>${entry.label}</span><strong>${entry.delta}</strong></li>`).join('')}</ol>
  </div>`;
  const close = modal.querySelector<HTMLButtonElement>('#close-ledger')!;
  close.onclick = () => { modal.hidden = true; $('btn-ledger').focus(); };
  modal.hidden = false;
  close.focus();
}

export function updateBattleScore(base: number, mult: number, total: number): void {
  $('calc-base').textContent = formatQi(base);
  $('calc-mult').textContent = `×${mult.toFixed(2)}`;
  $('total-qi').textContent = formatQi(total);
}

export function renderHand(): void {
  const st = getBattleState();
  const handEl = $('hand');
  $('stage').classList.toggle('in-playback', !!st.playback);
  $('stack-details').hidden = !st.stacked;
  handEl.classList.toggle('stack-hand', !!st.stacked);
  if (st.stacked) {
    renderStackedControls(handEl, $('ring-controls'), $('ring-description'), () => {
      const power = stackedInitialPower;
      updateHud(power.base, power.mult, 0);
      renderHand();
    });
    return;
  }
  if (st.hand.length === 0) {
    handEl.innerHTML = '<span style="font-size:13px;color:#9cc4c0;padding:0 12px;">手牌已空 · 可连续点击同一阵眼收回道韵，或直接运转周天</span>';
    updateHud(Number($('calc-base').textContent) || 10, 1.0, 0);
    return;
  }
  handEl.replaceChildren(
    ...st.hand.map((card) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `orb-card${card.uid === st.selectedCardUid ? ' sel' : ''}`;
      b.style.setProperty('--c-rgb', CATEGORY_RGB[card.category]);
      b.style.setProperty('--c-hex', CATEGORY_HEX[card.category]);
      b.innerHTML = `
        <span class="art-icon-wrap">${artifactSvg(card.configId)}</span>
        <span class="lv">${ROMAN[card.level] ?? card.level}</span>
        <span class="nm">${shortName(card)}</span>
      `;
      const description = describeBattleDao(card);
      b.title = `${card.name} ${ROMAN[card.level]}阶：${description}`;
      b.onclick = () => {
        const cur = getBattleState();
        if (cur.playback || cur.runStatus !== 'PLAYING') return;
        sfx.unlock();
        if (cur.selectedCardUid === card.uid) {
          setSelectedCardUid(null);
          setHint('已取消选中。点阵中已放道韵可收回手牌，点「周天」破障。');
        } else {
          setSelectedCardUid(card.uid);
          setInspectedSlot(null);
          sfx.chime(1);
          setHint(`已执 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b>（${description}）· 点击星位布入。`);
        }
        renderHand();
      };
      return b;
    }),
  );
  $<HTMLButtonElement>('btn-fuse').disabled = !!st.playback || st.runStatus !== 'PLAYING' || !findTripleFusion();
  $<HTMLButtonElement>('btn-autofill').disabled = !!st.playback || st.runStatus !== 'PLAYING' || st.hand.length === 0;
}

/** 神识窥探：查看当前对称魔修的高一环阵盘、道韵分布与天材地宝 */
export function openSpyModal(): void {
  const st = getBattleState();
  const foe = st.opponent;
  const modalEl = $('modal');
  if (st.playback || st.runStatus !== 'PLAYING' || !modalEl.hidden) return;

  const trHtml = foe.treasures
    .map((id) => {
      const t = getTreasureConfig(id);
      const craft = findCraftableRecipesForCandidate(st.treasures, id);
      return `<div class="loot-card${craft.length > 0 ? ' craft-hit' : ''}" style="cursor:default;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <b style="color:#ffe494">${t.glyph} · ${t.name}</b>
          <span class="pack-tag">${t.tags.join(' / ')}</span>
        </div>
        <p style="margin:6px 0 0;font-size:12px;color:#b2d4d0;">${t.description}</p>
        ${craft.length > 0 ? `<div class="craft-badge">✦ 斩杀夺取后立刻炼化：${craft[0].name}</div>` : ''}
      </div>`;
    })
    .join('');

  const ringRows = foe.board
    .filter((r) => r.unlocked)
    .map((r) => {
      const slots = r.slots
        .map((n, idx) =>
          n
            ? `<span class="spy-slot" style="color:${n.suit ? SUITS[n.suit].color : CATEGORY_HEX[n.category]};border-color:rgba(${CATEGORY_RGB[n.category]},0.5)">${idx + 1}.${n.suit ? SUITS[n.suit].mark + ' ' : ''}${n.ringEffect ? stackedRuneLabel(n.ringEffect) : shortName(n) + ROMAN[n.level]}</span>`
            : `<span class="spy-slot" style="opacity:0.36">${idx + 1}.空</span>`,
        )
        .join('');
      return `<div class="spy-ring-row"><b style="min-width:54px;color:#ffcab8;">第 ${r.ringIdx + 1} 环</b><div class="spy-slots">${slots}</div></div>`;
    })
    .join('');

  const forgedBanner = foe.evaluation.forgedRecipes.length > 0
    ? `<div class="modal-banner">⚠ 警告：此魔修已炼成本命仙宝【${foe.evaluation.forgedRecipes.map((r) => r.name).join('、')}】，建议仔细布阵或花修为「遁走换敌」！</div>`
    : '';

  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-head-row">
        <h2>神识窥探 · ${foe.name}</h2>
        <button type="button" class="primary-btn" id="btn-close-spy" style="margin-top:0;">收回神识</button>
      </div>
      <div style="font-size:13px;color:#a8d0cc;">
        魔修阵盘（共 <b>${foe.unlockedRings}</b> 环）· 当前修为 <b>${formatQi(foe.cultivation)}</b>${foe.stacked ? '' : ` · 预估单轮威压 <b>${formatQi(foe.estimatedPower)}</b>`}
      </div>
      ${forgedBanner}
      ${foe.stacked
        ? `<p>魔修暗牌隐匿 · 共 ${foe.stacked.deck.deck.length} 张牌库（未发 ${foe.stacked.deck.drawPile.length + foe.stacked.deck.hand.length} 张）</p>`
        : `<div class="loot-sec-title">魔修携带的天材地宝</div><div class="loot-grid">${trHtml}</div>`}
      <div class="loot-sec-title">${foe.stacked ? '道韵阵盘 · 由低层到高层' : '魔修阵盘'}</div>
      <div class="spy-rings">${ringRows}</div>
    </div>
  `;
  modalEl.querySelector('#btn-close-spy')!.addEventListener('click', () => {
    modalEl.hidden = true;
  });
  modalEl.hidden = false;
}

/** 战后一体化弹窗：上半区「免费杀人夺宝」（选 1 件魔修天材地宝 + 4~5 枚魔修道韵），下半区「修为坊市压血加购」（可选） */
export function openRewardModal(): void {
  const modalEl = $('modal');
  const stStacked = getBattleState().stacked;
  if (stStacked) {
    const rule = currentRule();
    const nextRing = stackedStageRule(rule.stageIndex + 1).condenseNotice;
    const options = stStacked.rewardOptions ?? [];
    const cardsHtml = options
      .map(
        opt => `<button type="button" class="loot-card${opt.art?.tier === 'apex' ? ' apex-card' : ''}" data-rew-opt="${opt.id}">
          <b>${opt.title}</b>
          <p>${opt.desc}</p>
        </button>`,
      )
      .join('');
    modalEl.innerHTML = `<div class="modal-card">
      <h2>第 ${rule.stageNumber} 关已破 · 过关机缘（三选一）</h2>
      <p>${nextRing}，修为回满并进入下一关。</p>
      <div class="loot-grid">${cardsHtml}</div>
    </div>`;
    modalEl.querySelectorAll<HTMLButtonElement>('[data-rew-opt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = claimStackedReward(btn.dataset.rewOpt!);
        if (!next) return;
        modalEl.hidden = true;
        $<HTMLSelectElement>('jump-stage').value = String(next.stageIndex);
        const power = stackedInitialPower;
        updateHud(power.base, power.mult, 0);
        resetLiveAttackHud();
        renderHand();
        setHint(`${next.condenseNotice} · 选择先手与后手 2 张道法。`);
      });
    });
    modalEl.hidden = false;
    return;
  }

  const announceForged = (recipes: RecipeConfig[]) => {
    if (recipes.length > 0) {
      sfx.win();
      toast(`✦ 本命仙宝炼化成功：【${recipes.map((r) => r.name).join('、')}】！`, 3800);
    }
  };

  const renderLoot = () => {
    const st = getBattleState();
    const loot = st.pendingLoot;
    const nextRule = getStageRule(st.stageIndex + 1);
    if (!loot) {
      modalEl.hidden = true;
      return;
    }

    const foeTrCards = loot.foeTreasureOptions.length === 0
      ? `<button type="button" class="loot-card" data-free-tr="" ${loot.claimedFreeDaos ? 'disabled' : ''}>
          ${loot.claimedFreeDaos ? '✓ 道韵已领取' : '魔修没有可新增的天材地宝，领取道韵 →'}
        </button>`
      : loot.foeTreasureOptions
      .map((id) => {
        const t = getTreasureConfig(id);
        const craft = findCraftableRecipesForCandidate(st.treasures, id);
        const isClaimed = loot.claimedFreeTreasureId === id;
        const disabled = !!loot.claimedFreeTreasureId && !isClaimed;
        return `
          <button type="button" class="loot-card${isClaimed ? ' claimed' : ''}${craft.length > 0 && !isClaimed ? ' craft-hit' : ''}" data-free-tr="${id}" ${disabled || isClaimed ? 'disabled' : ''}>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <b style="color:#ffe494;font-size:15px;">${t.glyph} · ${t.name}</b>
              <span class="pack-tag">${t.tags.join(' / ')}</span>
            </div>
            <p style="margin:6px 0 0;font-size:12px;color:#b2d4d0;">${t.description}</p>
            ${craft.length > 0 && !isClaimed ? `<div class="craft-badge">✦ 夺此宝立刻炼化：${craft[0].name}</div>` : ''}
            ${isClaimed ? `<div class="craft-badge">✓ 已收入囊中</div>` : ''}
          </button>`;
      })
      .join('');

    const daoStrip = loot.freeDaos
      .map(
        (d) => `<span class="pack-dao-chip" style="--c-rgb:${CATEGORY_RGB[d.category]};--c-hex:${CATEGORY_HEX[d.category]};padding:4px 8px;flex-direction:row;">
          ${artifactSvg(d.configId)}
          <span>${shortName(d)}${ROMAN[d.level]}</span>
        </span>`,
      )
      .join('');

    const extraCandidate = loot.foeTreasureOptions.find((id) => id !== loot.claimedFreeTreasureId) ?? null;
    const extraTr = extraCandidate ? getTreasureConfig(extraCandidate) : null;
    const extraCraft = extraCandidate ? findCraftableRecipesForCandidate(st.treasures, extraCandidate) : [];
    const mysteryTr = loot.mysteryTreasureId ? getTreasureConfig(loot.mysteryTreasureId) : null;
    const mysteryCraft = loot.mysteryTreasureId ? findCraftableRecipesForCandidate(st.treasures, loot.mysteryTreasureId) : [];

    modalEl.innerHTML = `
      <div class="modal-card">
        <div class="modal-head-row">
          <h2>斩杀夺宝 · ${loot.foeName}</h2>
          <span class="core-badge" style="font-size:14px;padding:4px 14px;">当前可用修为：<b>${formatQi(st.cultivation)}</b></span>
        </div>
        <div style="font-size:13px;color:#a8d0cc;">
          下一关：<b>${nextRule.stageTitle}</b> · 解锁新环 <b>9 个道韵位</b>
        </div>
        ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}

        <div class="loot-sec-title">一、免费夺宝（${loot.foeTreasureOptions.length > 0 ? '任选 1 件魔修天材地宝，' : ''}领取 ${loot.freeDaos.length} 枚魔修道韵）</div>
        <div class="loot-grid">${foeTrCards}</div>
        <div class="loot-daos-strip">${daoStrip}</div>

        <div class="loot-sec-title">二、修为坊市（可选压血加购 · 始终保留至少 1 点修为）</div>
        <div class="shop-grid">
          <button type="button" class="shop-card" id="shop-extra" ${!loot.claimedFreeDaos || !extraTr || loot.boughtExtraSteal || st.cultivation <= loot.extraStealPrice ? 'disabled' : ''}>
            <b>强夺遗宝：${extraTr ? extraTr.name : '无可夺余宝'}</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">${extraTr?.description ?? ''}</div>
            ${extraCraft.length > 0 ? `<div class="craft-badge">✦ 可炼化：${extraCraft[0].name}</div>` : ''}
            <div class="shop-price">${loot.boughtExtraSteal ? '已购' : extraTr ? `消耗 ${formatQi(loot.extraStealPrice)} 修为` : '无余宝'}</div>
          </button>

          <button type="button" class="shop-card" id="shop-upg" ${loot.boughtCharmUpgrade || st.cultivation <= loot.charmUpgradePrice ? 'disabled' : ''}>
            <b>灵火淬炼 · 道韵 +1 阶</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">将当前最低阶的一枚已拥有道韵直接淬炼升 1 阶</div>
            <div class="shop-price">${loot.boughtCharmUpgrade ? '已淬炼' : `消耗 ${formatQi(loot.charmUpgradePrice)} 修为`}</div>
          </button>

          <button type="button" class="shop-card" id="shop-mystery" ${!mysteryTr || loot.boughtMysteryTreasure || st.cultivation <= loot.mysteryTreasurePrice ? 'disabled' : ''}>
            <b>秘境奇珍：${mysteryTr ? mysteryTr.name : '已售罄'}</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">${mysteryTr ? mysteryTr.description : '所有天材地宝均已收入囊中'}</div>
            ${mysteryCraft.length > 0 ? `<div class="craft-badge">✦ 可炼化：${mysteryCraft[0].name}</div>` : ''}
            <div class="shop-price">${loot.boughtMysteryTreasure ? '已购' : mysteryTr ? `消耗 ${formatQi(loot.mysteryTreasurePrice)} 修为` : '已售罄'}</div>
          </button>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:14px;">
          <button type="button" class="primary-btn" id="btn-next-stage" style="margin-top:0;" ${!loot.claimedFreeDaos ? 'disabled' : ''}>
            ${loot.claimedFreeDaos ? `踏入第 ${nextRule.stageNumber} 关 →` : '请先领取免费战利品'}
          </button>
        </div>
      </div>
    `;

    modalEl.querySelectorAll<HTMLButtonElement>('[data-free-tr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.freeTr || null;
        const res = claimFreeLootTreasure(id);
        if (!res.ok) return;
        sfx.chime(4);
        announceForged(res.newlyForged);
        updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
        renderHand();
        renderLoot();
      });
    });

    modalEl.querySelector('#shop-extra')?.addEventListener('click', () => {
      if (!extraCandidate) return;
      const res = buyExtraLootTreasure(extraCandidate);
      if (!res.ok) return;
      sfx.chime(5);
      announceForged(res.newlyForged);
      updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
      renderLoot();
    });

    modalEl.querySelector('#shop-upg')?.addEventListener('click', () => {
      const res = buyLootCharmUpgrade();
      if (!res.ok || !res.upgraded) return;
      sfx.chime(4);
      toast(`灵火淬炼成功：${res.upgraded.name} 升至 ${ROMAN[res.upgraded.level]}阶！`);
      updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
      renderHand();
      renderLoot();
    });

    modalEl.querySelector('#shop-mystery')?.addEventListener('click', () => {
      const res = buyLootMysteryTreasure();
      if (!res.ok) return;
      sfx.chime(5);
      announceForged(res.newlyForged);
      updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
      renderLoot();
    });

    modalEl.querySelector('#btn-next-stage')!.addEventListener('click', () => {
      const nr = proceedToNextStageAfterLoot();
      if (!nr) return;
      sfx.win();
      modalEl.hidden = true;
      $<HTMLSelectElement>('jump-stage').value = String(nr.stageIndex);
      updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
      renderHand();
      toast(nr.condenseNotice ?? `已踏入第 ${nr.stageNumber} 关，解锁新环并遭遇新魔修！`, 3200);
      setHint('点「👁 窥探魔修」可先看对手宝物与阵盘，点「⚡ 速布新环」快速填位后开战！');
    });
  };

  renderLoot();
  modalEl.hidden = false;
}

export function openEndModal(ascended: boolean, onRestart: () => void): void {
  const st = getBattleState();
  const rule = currentRule();
  settleCurrentRunKarma(ascended);
  const modalEl = $('modal');
  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>${ascended ? '十二重周天圆满 · 飞升成仙' : '真气枯竭 · 道途陨落'}</h2>
      <p style="font-size:15px;line-height:1.85;color:#d6efec;">
        ${ascended ? '历经炼气、筑基、金丹、元婴、化神五重进阶，终破第 12 关天劫古魔，白日飞升！' : `止步于第 ${rule.stageNumber} 关（${rule.stageTitle}），兵解重修以图来世。`}<br/>
        本世总修为：<b style="color:#8ffce6">${formatQi(st.totalCultivation)}</b> ·
        ${st.stacked ? '最高单次道法威力' : '最高单次周天产气'}：<b style="color:#ffe494">${formatQi(st.maxSingleQi)}</b>
        ${st.isStagePreview ? '<br/>跳关预览 · 功德结算已停用' : ''}
      </p>
      <button type="button" class="primary-btn" id="btn-again">再修一世</button>
    </div>
  `;
  modalEl.querySelector('#btn-again')!.addEventListener('click', onRestart);
  modalEl.hidden = false;
}

let comboFadeTimer = 0;

export function updateComboCounter(releaseStreak: number, bufferedQi = 0): void {
  if (releaseStreak <= 0) return;
  window.clearTimeout(comboFadeTimer);
  const hud = $('combo-hud');
  const num = $('combo-num');
  const fin = $('combo-finisher');
  const lab = $('combo-lab');
  hud.hidden = false;
  hud.classList.remove('fading');
  num.textContent = `${releaseStreak}`;
  num.className = `combo-num ${releaseStreak >= 3 ? 'tier-3' : releaseStreak === 2 ? 'tier-2' : 'tier-1'} pop`;
  void num.offsetWidth;
  lab.textContent = bufferedQi > 0 ? `蓄势 +${formatQi(bufferedQi)}` : '蓄势招数';
  fin.textContent = releaseStreak >= 4 ? '极境齐发！' : '多发蓄满！';
  fin.hidden = releaseStreak < 2;
}

export function finishComboCounter(releaseStreak: number): void {
  const hud = $('combo-hud');
  if (hud.hidden) return;
  window.clearTimeout(comboFadeTimer);
  const delay = releaseStreak >= 3 ? 1500 : 450;
  comboFadeTimer = window.setTimeout(() => {
    hud.classList.add('fading');
    window.setTimeout(() => {
      hud.hidden = true;
      hud.classList.remove('fading');
    }, 360);
  }, delay);
}

export function resetComboCounter(): void {
  window.clearTimeout(comboFadeTimer);
  $('combo-hud').hidden = true;
  $('combo-hud').classList.remove('fading');
  $('combo-finisher').hidden = true;
}

let heroCutInTimer = 0;
export function playHeroCutIn(configId: string): void {
  const style = getHeroArtStyle(configId);
  const cutinEl = $('cutin');
  const img = $<HTMLImageElement>('cutin-img');
  img.src = 'assets/battle/cutin_hero.webp';
  $('cutin-foe').textContent = '道友御剑 · 连携终结';
  $('cutin-skill').textContent = style.skill;
  cutinEl.style.setProperty('--cutin-rgb', style.rgb);
  cutinEl.style.setProperty('--cutin-accent', style.accent);
  cutinEl.hidden = false;
  window.clearTimeout(heroCutInTimer);
  heroCutInTimer = window.setTimeout(() => {
    cutinEl.hidden = true;
  }, 680);
}

function mangaActionSvg(kind: 'sword' | 'burst'): string {
  if (kind === 'sword') {
    return `<svg viewBox="0 0 220 220" class="m-art-bg">
      <g fill="none" stroke="#9effef" stroke-linecap="round">
        <line x1="20" y1="190" x2="205" y2="22" stroke-width="7" opacity="0.95"/>
        <line x1="45" y1="205" x2="215" y2="55" stroke-width="4" stroke="#ffe694" opacity="0.85"/>
        <line x1="10" y1="145" x2="175" y2="12" stroke-width="5" opacity="0.75"/>
        <polygon points="195,24 128,108 112,92" fill="rgba(134,255,232,0.55)" stroke="#ffffff" stroke-width="2"/>
        <polygon points="168,14 96,94 84,82" fill="rgba(255,232,146,0.42)" stroke="#ffe89a" stroke-width="1.5"/>
      </g>
    </svg>`;
  }
  return `<svg viewBox="0 0 220 220" class="m-art-bg">
    <g fill="none" stroke="#ffb066" stroke-linejoin="round" stroke-linecap="round">
      <polyline points="145,8 92,88 134,94 74,208" stroke="#fff4c4" stroke-width="9"/>
      <polyline points="145,8 92,88 134,94 74,208" stroke="#ff7a38" stroke-width="18" opacity="0.35"/>
      <polyline points="185,36 142,102 168,108 126,184" stroke="#ffe27a" stroke-width="5" opacity="0.8"/>
      <circle cx="104" cy="116" r="52" stroke="rgba(255,164,88,0.45)" stroke-width="3" stroke-dasharray="10 8"/>
    </g>
  </svg>`;
}

/** 漫画多格斜切拼接高潮演出：根据蓄势招数动态切换 1 / 2 / 3 / 4 格漫画跨页分镜 */
export function playMangaClimax(attacks: readonly BufferedAttack[], totalQi: number, clash?: ClashResult): void {
  const el = $('manga-climax');
  if (attacks.length === 0 && !clash) {
    el.hidden = true;
    return;
  }
  const st = getBattleState();
  const foe = st.opponent;
  const foeStyle = FOE_CUTIN_STYLE[foe.foeArt];

  const count = attacks.length;
  const sorted = [...attacks].sort((a, b) => b.qi - a.qi);
  const sfxWords = ['斩!!', '轰!!', '破!!', '灭!!'];

  const buildAttackPanel = (att: BufferedAttack, delayMs: number, idx: number, extraBadge?: string): string => {
    const style = getHeroArtStyle(att.configId);
    const sfxText = att.kind === 'sword' ? (idx % 2 === 0 ? '斩!!' : '疾!!') : sfxWords[idx % sfxWords.length];
    return `
      <div class="m-panel" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:${delayMs}ms;">
        <div class="m-halftone"></div>
        <div class="m-speedlines"></div>
        ${mangaActionSvg(att.kind)}
        <div class="m-sfx">${sfxText}</div>
        <div class="m-meta">
          <span class="m-kicker">第 ${att.id} 蓄 · ${att.name}${extraBadge ? ` · ${extraBadge}` : ''}</span>
          <b class="m-skill">${style.skill}</b>
          <span class="m-qi">+${formatQi(att.qi)}</span>
        </div>
      </div>
    `;
  };

  const buildHeroPanel = (delayMs: number, kicker: string, title: string): string => `
    <div class="m-panel" style="--m-rgb:255,218,118;--m-accent:#ffe694;animation-delay:${delayMs}ms;">
      <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
      <div class="m-speedlines"></div>
      <div class="m-vignette"></div>
      <div class="m-sfx">破!!</div>
      <div class="m-meta">
        <span class="m-kicker">${kicker}</span>
        <b class="m-skill">${title}</b>
      </div>
    </div>
  `;

  const buildRivalPanel = (delayMs: number): string => `
    <div class="m-panel rival" style="--m-rgb:${foeStyle.rgb};--m-accent:${foeStyle.accent};animation-delay:${delayMs}ms;">
      <img class="m-hero-img" src="assets/battle/${FOE_CUTIN_FILES[foe.foeArt]}" alt="" draggable="false" />
      <div class="m-speedlines"></div>
      <div class="m-vignette"></div>
      <div class="m-sfx">煞!!</div>
      <div class="m-meta">
        <span class="m-kicker">${foe.name} · 魔阵反击</span>
        <b class="m-skill">${foe.skillName}</b>
        <span class="m-qi">魔威 ${formatQi(clash?.foePower ?? foe.estimatedPower)}</span>
      </div>
    </div>
  `;

  let layoutClass = 'layout-2';
  let panelsHtml = '';
  let sealHtml = '';

  if (clash) {
    const winTag = clash.winner === 'player' ? '破魔吸修!!' : '魔威反扑!!';
    const subLine = `我方 ${formatQi(clash.playerPower)} VS 魔修 ${formatQi(clash.foePower)}`;
    if (count === 0) {
      layoutClass = 'layout-2';
      panelsHtml = buildHeroPanel(0, '周天未成释放', '凝神硬抗') + buildRivalPanel(90);
    } else if (count === 1) {
      layoutClass = 'layout-2';
      panelsHtml = buildAttackPanel(sorted[0], 0, 0) + buildRivalPanel(95);
    } else if (count === 2) {
      layoutClass = 'layout-3';
      panelsHtml = buildRivalPanel(0) + buildAttackPanel(sorted[0], 85, 0) + buildAttackPanel(sorted[1], 165, 1);
    } else {
      layoutClass = 'layout-4';
      const extraCount = count - 2;
      const extraBadge = extraCount > 0 ? `并汇其余 ${extraCount} 招` : undefined;
      panelsHtml =
        buildHeroPanel(0, `极境蓄满 · ${count} 招齐发`, '万法归宗') +
        buildRivalPanel(80) +
        buildAttackPanel(sorted[0], 155, 0) +
        buildAttackPanel(sorted[1], 230, 1, extraBadge);
    }
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">${winTag}</div>
        <div class="seal-sub">${subLine}</div>
      </div>
    `;
  } else if (count === 1) {
    layoutClass = 'layout-1';
    const att = sorted[0];
    const style = getHeroArtStyle(att.configId);
    panelsHtml = `
      <div class="m-panel" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:0ms;">
        <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
        <div class="m-speedlines"></div>
        <div class="m-vignette"></div>
        ${mangaActionSvg(att.kind)}
        <div class="m-sfx">${att.kind === 'sword' ? '斩!!' : '轰!!'}</div>
        <div class="m-meta">
          <span class="m-kicker">道友御剑 · 蓄势一击</span>
          <b class="m-skill">${style.skill}</b>
          <span class="m-qi">+${formatQi(totalQi)}</span>
        </div>
      </div>
    `;
  } else if (count === 2) {
    layoutClass = 'layout-2';
    panelsHtml = buildAttackPanel(sorted[0], 0, 0) + buildAttackPanel(sorted[1], 95, 1);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">双法合击!!</div>
        <div class="seal-sub">总计 +${formatQi(totalQi)}</div>
      </div>
    `;
  } else if (count === 3) {
    layoutClass = 'layout-3';
    panelsHtml =
      buildHeroPanel(0, '周天蓄势 · 三连合璧', '三绝齐发') +
      buildAttackPanel(sorted[0], 90, 0) +
      buildAttackPanel(sorted[1], 175, 1, `含第 ${sorted[2].id} 招共 3 击`);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">三连绝杀!!</div>
        <div class="seal-sub">+${formatQi(totalQi)}</div>
      </div>
    `;
  } else {
    layoutClass = 'layout-4';
    const extraCount = count - 3;
    const extraBadge = extraCount > 0 ? `并汇其余 ${extraCount} 招` : undefined;
    panelsHtml =
      buildHeroPanel(0, `极境蓄满 · ${count} 招齐聚`, '万法归宗') +
      buildAttackPanel(sorted[0], 85, 0) +
      buildAttackPanel(sorted[1], 165, 1) +
      buildAttackPanel(sorted[2], 245, 2, extraBadge);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">万法齐发 · ${count}连绝杀!!</div>
        <div class="seal-sub">破障总威 +${formatQi(totalQi)}</div>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="manga-speedburst"></div>
    <div class="manga-grid ${layoutClass}">
      ${panelsHtml}
      ${sealHtml}
    </div>
  `;
  el.hidden = false;
}

export function hideMangaClimax(): void {
  const el = $('manga-climax');
  el.hidden = true;
}

/** 更新右侧实时攻击值面板：随每次道韵触发持续飙升并亮出暴击/分光/升维/仙宝标签 */
export function updateLiveAttackHud(
  livePower: number,
  base: number,
  mult: number,
  attackCount: number,
  highlights?: Readonly<RunHighlights>,
): void {
  const box = $('live-atk-hud');
  const valEl = $('live-atk-val');
  const formEl = $('live-atk-formula');
  const subEl = $('live-atk-sub');
  const tagsEl = $('live-atk-tags');

  const displayPower = formatQi(livePower);
  if (valEl.textContent !== displayPower) {
    valEl.textContent = displayPower;
    valEl.classList.remove('bump');
    void valEl.offsetWidth;
    valEl.classList.add('bump');
  }

  formEl.textContent = `气 ${formatQi(base)} × ${mult.toFixed(2)}`;
  subEl.textContent = attackCount > 0
    ? (getBattleState().stacked ? `已分出 ${attackCount} 支` : `已蓄 ${attackCount} 招待齐发`)
    : '运转蓄势中…';

  const tier = highlights?.powerTier ?? (livePower >= 800 ? 'mega' : livePower >= 220 ? 'strong' : 'normal');
  box.className = `live-atk-hud tier-${tier}`;

  const badges: string[] = [];
  if (highlights) {
    if (highlights.forgedNames.length > 0) badges.push(`<span class="atk-tag mythic">✦ ${highlights.forgedNames[0].replace('本命·', '')}</span>`);
    if (highlights.critCount > 0) badges.push(`<span class="atk-tag">暴击 ×${highlights.critCount}</span>`);
    if (highlights.splitCount > 0) badges.push(`<span class="atk-tag cyan">分光 ×${highlights.splitCount}</span>`);
    if (highlights.jumpCount > 0) badges.push(`<span class="atk-tag">升维 ×${highlights.jumpCount}</span>`);
    if (highlights.reverseCount > 0) badges.push(`<span class="atk-tag cyan">逆流 ×${highlights.reverseCount}</span>`);
  }
  tagsEl.innerHTML = badges.join('');
}

export function resetLiveAttackHud(): void {
  const st = getBattleState();
  const opening = st.stacked ? stackedInitialPower : { base: BOARD.initialBaseQi, mult: BOARD.initialMultiplier };
  const box = $('live-atk-hud');
  box.className = 'live-atk-hud';
  $('live-atk-val').textContent = '0';
  $('live-atk-formula').textContent = `气 ${formatQi(opening.base)} × ${opening.mult.toFixed(2)}`;
  $('live-atk-sub').textContent = '待催动周天';
  $('live-atk-tags').innerHTML = '';
}

function mangaSpecialSvg(kind: 'crit' | 'split' | 'jump' | 'forged'): string {
  if (kind === 'split') {
    return `<svg viewBox="0 0 220 220" class="m-art-bg"><g fill="none" stroke="#82f6ff" stroke-width="4">
      <polygon points="110,16 172,110 110,204 48,110" fill="rgba(104,242,255,0.22)"/>
      <line x1="20" y1="60" x2="200" y2="160" stroke-width="5"/><line x1="20" y1="160" x2="200" y2="60" stroke-width="5"/>
    </g></svg>`;
  }
  if (kind === 'jump') {
    return `<svg viewBox="0 0 220 220" class="m-art-bg"><g fill="none" stroke="#ffe484" stroke-linecap="round">
      <ellipse cx="110" cy="170" rx="75" ry="22" stroke-width="4" opacity="0.6"/>
      <ellipse cx="110" cy="80" rx="85" ry="24" stroke-width="5"/>
      <line x1="110" y1="180" x2="110" y2="24" stroke="#fff6cc" stroke-width="10"/>
      <polyline points="78,56 110,20 142,56" stroke-width="7"/>
    </g></svg>`;
  }
  return `<svg viewBox="0 0 220 220" class="m-art-bg"><g fill="rgba(255,222,112,0.32)" stroke="#ffe894" stroke-width="4">
    <polygon points="110,10 132,82 208,110 132,138 110,210 88,138 12,110 88,82"/>
    <circle cx="110" cy="110" r="24" fill="#ffffff" stroke="none"/>
  </g></svg>`;
}

/** 顺序第 1 段 · 玩家先攻漫画分镜：画面格数、特殊效果格与色调完全由本轮周天真实触发结果动态拼接 */
export function playPlayerMangaClimax(
  attacks: readonly BufferedAttack[],
  totalQi: number,
  highlights: Readonly<RunHighlights>,
): void {
  const el = $('manga-climax');
  const sorted = [...attacks].sort((a, b) => b.qi - a.qi);

  type PanelSpec = { html: string };
  const panels: PanelSpec[] = [];
  let delay = 0;
  const nextDelay = () => {
    const d = delay;
    delay += 85;
    return d;
  };

  // 1. 若触发本命仙宝共鸣，首位必出神话金格
  if (highlights.forgedNames.length > 0) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:255,216,96;--m-accent:#fff0a8;animation-delay:${nextDelay()}ms;">
        <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
        <div class="m-speedlines"></div><div class="m-vignette"></div>
        ${mangaSpecialSvg('forged')}
        <div class="m-sfx">神!!</div>
        <div class="m-meta">
          <span class="m-kicker">本命仙宝共鸣 · 极境威能</span>
          <b class="m-skill">${highlights.forgedNames[0]}</b>
        </div>
      </div>`,
    });
  } else if (highlights.powerTier === 'mega' || highlights.powerTier === 'mythic' || sorted.length >= 3) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:255,218,118;--m-accent:#ffe694;animation-delay:${nextDelay()}ms;">
        <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
        <div class="m-speedlines"></div><div class="m-vignette"></div>
        <div class="m-sfx">破!!</div>
        <div class="m-meta">
          <span class="m-kicker">我方先手 · 累计触发 ${highlights.totalTriggers} 次道韵</span>
          <b class="m-skill">${highlights.powerTier === 'mythic' ? '万法归宗·极境' : '御阵齐发'}</b>
        </div>
      </div>`,
    });
  }

  // 2. 加入本轮真实蓄势的攻击法术格（触发越多格数越多）
  const maxAttackPanels = highlights.critCount + highlights.splitCount + highlights.jumpCount > 0 ? 2 : 3;
  sorted.slice(0, maxAttackPanels).forEach((att, idx) => {
    const style = getHeroArtStyle(att.configId);
    const sfxText = att.kind === 'sword' ? (idx % 2 === 0 ? '斩!!' : '疾!!') : '轰!!';
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:${nextDelay()}ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaActionSvg(att.kind)}
        <div class="m-sfx">${sfxText}</div>
        <div class="m-meta">
          <span class="m-kicker">第 ${att.id} 蓄 · ${att.name}</span>
          <b class="m-skill">${style.skill}</b>
          <span class="m-qi">+${formatQi(att.qi)}</span>
        </div>
      </div>`,
    });
  });

  // 3. 根据本轮实际触发的特殊效果（暴击 / 分光 / 升维）动态补入专属漫画特写格
  if (highlights.critCount > 0 && panels.length < 4) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:255,204,78;--m-accent:#ffe074;animation-delay:${nextDelay()}ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaSpecialSvg('crit')}
        <div class="m-sfx">暴!!</div>
        <div class="m-meta">
          <span class="m-kicker">锋芒会心 · 暴击触发 ${highlights.critCount} 次</span>
          <b class="m-skill">破妄暴击</b>
        </div>
      </div>`,
    });
  }
  if (highlights.splitCount > 0 && panels.length < 4) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:96,240,255;--m-accent:#88f6ff;animation-delay:${nextDelay()}ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaSpecialSvg('split')}
        <div class="m-sfx">分!!</div>
        <div class="m-meta">
          <span class="m-kicker">一化万千 · 分光触发 ${highlights.splitCount} 次</span>
          <b class="m-skill">分光化影</b>
        </div>
      </div>`,
    });
  }
  if (highlights.jumpCount > 0 && panels.length < 4) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:255,222,110;--m-accent:#ffe88e;animation-delay:${nextDelay()}ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaSpecialSvg('jump')}
        <div class="m-sfx">升!!</div>
        <div class="m-meta">
          <span class="m-kicker">跨环破界 · 升维跃迁 ${highlights.jumpCount} 次</span>
          <b class="m-skill">九霄升维</b>
        </div>
      </div>`,
    });
  }

  // 保底 1 格（当玩家阵盘没有放释放道韵时）
  if (panels.length === 0) {
    panels.push({
      html: `<div class="m-panel" style="--m-rgb:116,255,232;--m-accent:#84ffe8;animation-delay:0ms;">
        <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
        <div class="m-speedlines"></div><div class="m-vignette"></div>
        <div class="m-sfx">聚!!</div>
        <div class="m-meta">
          <span class="m-kicker">周天初成 · 气机凝势</span>
          <b class="m-skill">灵气冲击</b>
          <span class="m-qi">+${formatQi(totalQi)}</span>
        </div>
      </div>`,
    });
  }

  const finalPanels = panels.slice(0, 4);
  const layoutClass = `layout-${finalPanels.length}`;
  const titleMap: Record<RunHighlights['powerTier'], string> = {
    normal: sorted.length >= 2 ? `连发齐射 ×${sorted.length}` : '我方出招！',
    strong: `破障齐发 ×${Math.max(1, sorted.length)}!!`,
    mega: `万法齐鸣 · ${Math.max(1, sorted.length)}连爆发!!`,
    mythic: `天道极境 · 绝杀破魔!!`,
  };
  const sealHtml = finalPanels.length >= 2
    ? `<div class="manga-center-seal">
         <div class="seal-title">${titleMap[highlights.powerTier]}</div>
         <div class="seal-sub">总攻威 ${formatQi(totalQi)}</div>
       </div>`
    : '';

  el.className = `manga-climax tier-${highlights.powerTier}`;
  el.innerHTML = `
    <div class="manga-speedburst"></div>
    <div class="manga-grid ${layoutClass}">
      ${finalPanels.map((p) => p.html).join('')}
      ${sealHtml}
    </div>
  `;
  el.hidden = false;
}

/** 顺序第 2 段 · 魔修存活后的反攻漫画分镜（按魔修真实触发的招数、暴击、仙宝动态增格） */
export function playFoeMangaClimax(foeSim: OpponentTurnSim, foe: OpponentProfile): void {
  const el = $('manga-climax');
  const style = FOE_CUTIN_STYLE[foe.foeArt];
  const panels: string[] = [];

  panels.push(`
    <div class="m-panel rival" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:0ms;">
      <img class="m-hero-img" src="assets/battle/${FOE_CUTIN_FILES[foe.foeArt]}" alt="" draggable="false" />
      <div class="m-speedlines"></div><div class="m-vignette"></div>
      <div class="m-sfx">煞!!</div>
      <div class="m-meta">
        <span class="m-kicker">${foe.name} · 魔阵反攻</span>
        <b class="m-skill">${foeSim.skillName}</b>
        <span class="m-qi">反攻威压 ${formatQi(foeSim.power)}</span>
      </div>
    </div>
  `);

  if (foeSim.evaluation.forgedRecipes.length > 0) {
    panels.push(`
      <div class="m-panel rival" style="--m-rgb:255,148,78;--m-accent:#ffd282;animation-delay:85ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaSpecialSvg('forged')}
        <div class="m-sfx">劫!!</div>
        <div class="m-meta">
          <span class="m-kicker">魔修本命仙宝发动</span>
          <b class="m-skill">${foeSim.evaluation.forgedRecipes[0].name}</b>
        </div>
      </div>
    `);
  } else if (foeSim.attackCount >= 2 || foeSim.critCount > 0 || foeSim.splitCount > 0) {
    const tagDesc = [
      foeSim.attackCount >= 2 ? `${foeSim.attackCount}连魔击` : '',
      foeSim.critCount > 0 ? `魔暴×${foeSim.critCount}` : '',
      foeSim.splitCount > 0 ? `魔分×${foeSim.splitCount}` : '',
    ].filter(Boolean).join(' · ');
    panels.push(`
      <div class="m-panel rival" style="--m-rgb:255,96,86;--m-accent:#ff9e8a;animation-delay:85ms;">
        <div class="m-halftone"></div><div class="m-speedlines"></div>
        ${mangaActionSvg(foeSim.attackKinds[0] ?? 'burst')}
        <div class="m-sfx">轰!!</div>
        <div class="m-meta">
          <span class="m-kicker">${tagDesc || '高一环魔阵反噬'}</span>
          <b class="m-skill">魔威镇压</b>
        </div>
      </div>
    `);
  }

  const layoutClass = `layout-${panels.length}`;
  const sealHtml = panels.length >= 2
    ? `<div class="manga-center-seal">
         <div class="seal-title">魔修反攻!!</div>
         <div class="seal-sub">威压 ${formatQi(foeSim.power)}</div>
       </div>`
    : '';

  el.className = 'manga-climax foe-turn';
  el.innerHTML = `
    <div class="manga-speedburst"></div>
    <div class="manga-grid ${layoutClass}">
      ${panels.join('')}
      ${sealHtml}
    </div>
  `;
  el.hidden = false;
}
