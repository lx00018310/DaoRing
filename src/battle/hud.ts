// ============================================================
// 斗法模式 · DOM HUD、本世总修为滚动、道韵升阶过关弹窗与连击/特写控制层
// （已移除参悟天赋面板与连携账本）
// ============================================================
import { BOARD, getRelicConfig } from '../config';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, formatQi, shortName } from './daoVisual';
import { FOE_CUTIN_FILES, FOE_CUTIN_STYLE } from './foes';
import { getHeroArtStyle } from './heroArts';
import { artifactSvg, triggerFoeCounterFx } from './render';
import { sfx } from './sfx';
import {
  applyFoeCounterDamage,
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
} from './state';
import type { ClashResult } from './opponent';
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
  $('btn-zoom').textContent = zoomIn ? '🔭 拉远全境' : '🔍 拉近布阵';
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

  $('stage-title').textContent = `第 ${rule.stageNumber} 关 · ${rule.stageTitle}`;
  const coreBadge = $('core-badge');
  coreBadge.textContent = rule.coreName
    ? `${rule.coreName}已凝（锁 ${rule.lockedRings} 环）`
    : `${rule.realmName} · ${rule.activeRingCount} 环`;

  // 唯一核心数值：我方修为（血条 + 货币）
  const cultPct = Math.max(0, Math.min(100, (st.cultivation / Math.max(1, st.maxQi)) * 100));
  $('qi-fill').style.width = `${cultPct.toFixed(1)}%`;
  $('qi-txt').textContent = `${formatQi(st.cultivation)}`;
  const turnSpend = Math.round(rule.turnCost * 0.5);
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
  $('foe-ring-badge').textContent = `领先 1 环 · ${foe.unlockedRings} 环 · 估威 ${formatQi(foe.estimatedPower)}`;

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

  $('calc-base').textContent = formatQi(base);
  $('calc-mult').textContent = `×${mult.toFixed(2)}`;
  $('total-qi').textContent = formatQi(total);

  const drainPct = Math.round(Math.min(60, (0.35 + (ev.modifiers.drainRatioBonus ?? 0)) * 100));
  const activeSlots = rule.activeRingCount * SLOTS_PER_RING;
  $('window-tip').textContent = `活跃 ${rule.activeRingCount} 环（${activeSlots} 位）· 胜出吸纳魔修 ${drainPct}% 修为 · 修为兼作坊市货币`;

  const locked = !!st.playback || st.runStatus !== 'PLAYING';
  $<HTMLButtonElement>('btn-run').disabled = locked;
  $<HTMLButtonElement>('btn-fuse').disabled = locked || !findTripleFusion();
  $<HTMLButtonElement>('btn-autofill').disabled = locked || st.hand.length === 0;
  $<HTMLButtonElement>('btn-spy').disabled = !!st.playback;
  const fleeBtn = $<HTMLButtonElement>('btn-flee');
  fleeBtn.textContent = `💨 遁走(-${st.fleeCost}修为)`;
  fleeBtn.disabled = locked || st.cultivation <= st.fleeCost;
}

export function renderHand(): void {
  const st = getBattleState();
  const handEl = $('hand');
  if (st.hand.length === 0) {
    handEl.innerHTML = '<span style="font-size:13px;color:#9cc4c0;padding:0 12px;">手牌已空 · 可点击阵中道韵收回，或直接运转周天</span>';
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
      b.title = `${card.name} ${ROMAN[card.level]}阶：${card.description}`;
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
          setHint(`已执 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b>（${card.description}）· 点击星位布入。`);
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
            ? `<span class="spy-slot" style="color:${CATEGORY_HEX[n.category]};border-color:rgba(${CATEGORY_RGB[n.category]},0.5)">${idx + 1}.${shortName(n)}${ROMAN[n.level]}</span>`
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
        对称高一环魔修（共 <b>${foe.unlockedRings}</b> 环）· 当前修为 <b>${formatQi(foe.cultivation)}</b> · 预估单轮威压 <b>${formatQi(foe.estimatedPower)}</b>
      </div>
      ${forgedBanner}
      <div class="loot-sec-title">一、魔修携带的天材地宝（斩杀后可直接掠夺）</div>
      <div class="loot-grid">${trHtml}</div>
      <div class="loot-sec-title">二、魔修阵盘实况（半随机瑕疵排布，可针对性优化己方动线反杀）</div>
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

    const foeTrCards = loot.foeTreasureOptions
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
          下一关：<b>${nextRule.stageTitle}</b> · 解锁新环 <b>9 个道韵位</b> · 选完免费天材地宝即可踏入下一关（也可压修为加购）
        </div>
        ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}

        <div class="loot-sec-title">一、免费杀人夺宝（任选 1 件魔修天材地宝，并同时掠夺下方 ${loot.freeDaos.length} 枚魔修道韵）</div>
        <div class="loot-grid">${foeTrCards}</div>
        <div class="loot-daos-strip">${daoStrip}</div>

        <div class="loot-sec-title">二、修为坊市（可选压血加购 · 始终保留至少 1 点修为）</div>
        <div class="shop-grid">
          <button type="button" class="shop-card" id="shop-extra" ${!loot.claimedFreeTreasureId || !extraTr || loot.boughtExtraSteal || st.cultivation <= loot.extraStealPrice ? 'disabled' : ''}>
            <b>强夺遗宝：${extraTr ? extraTr.name : '无可夺余宝'}</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">${extraTr ? extraTr.description : '请先在上方任选 1 件免费宝物'}</div>
            ${extraCraft.length > 0 ? `<div class="craft-badge">✦ 可炼化：${extraCraft[0].name}</div>` : ''}
            <div class="shop-price">${loot.boughtExtraSteal ? '已购' : `消耗 ${loot.extraStealPrice} 修为`}</div>
          </button>

          <button type="button" class="shop-card" id="shop-upg" ${loot.boughtCharmUpgrade || st.cultivation <= loot.charmUpgradePrice ? 'disabled' : ''}>
            <b>灵火淬炼 · 道韵 +1 阶</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">将当前最低阶的一枚已拥有道韵直接淬炼升 1 阶</div>
            <div class="shop-price">${loot.boughtCharmUpgrade ? '已淬炼' : `消耗 ${loot.charmUpgradePrice} 修为`}</div>
          </button>

          <button type="button" class="shop-card" id="shop-mystery" ${!mysteryTr || loot.boughtMysteryTreasure || st.cultivation <= loot.mysteryTreasurePrice ? 'disabled' : ''}>
            <b>秘境奇珍：${mysteryTr ? mysteryTr.name : '已售罄'}</b>
            <div style="font-size:11px;color:#c6bdb2;margin-top:4px;">${mysteryTr ? mysteryTr.description : '所有天材地宝均已收入囊中'}</div>
            ${mysteryCraft.length > 0 ? `<div class="craft-badge">✦ 可炼化：${mysteryCraft[0].name}</div>` : ''}
            <div class="shop-price">${loot.boughtMysteryTreasure ? '已购' : `消耗 ${loot.mysteryTreasurePrice} 修为`}</div>
          </button>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:14px;">
          <button type="button" class="primary-btn" id="btn-next-stage" style="margin-top:0;" ${!loot.claimedFreeTreasureId ? 'disabled' : ''}>
            ${loot.claimedFreeTreasureId ? `踏入第 ${nextRule.stageNumber} 关 →` : '请先免费选择 1 件天材地宝'}
          </button>
        </div>
      </div>
    `;

    modalEl.querySelectorAll<HTMLButtonElement>('[data-free-tr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.freeTr!;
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
      sfx.win();
      const nr = proceedToNextStageAfterLoot();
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
        最高单次周天产气：<b style="color:#ffe494">${formatQi(st.maxSingleQi)}</b>
      </p>
      <button type="button" class="primary-btn" id="btn-again">再修一世</button>
    </div>
  `;
  modalEl.querySelector('#btn-again')!.addEventListener('click', onRestart);
  modalEl.hidden = false;
}

export async function playFoeCounterCutIn(totalQi: number, onRestart: () => void): Promise<void> {
  const rule = currentRule();
  const counter = Math.round(rule.turnCost * 0.85);
  const style = FOE_CUTIN_STYLE[rule.foeArt];
  const cutinEl = $('cutin');
  const img = $<HTMLImageElement>('cutin-img');
  img.src = `assets/battle/${FOE_CUTIN_FILES[rule.foeArt]}`;
  $('cutin-foe').textContent = rule.foeName;
  $('cutin-skill').textContent = style.skill;
  cutinEl.style.setProperty('--cutin-rgb', style.rgb);
  cutinEl.style.setProperty('--cutin-accent', style.accent);
  cutinEl.hidden = false;
  $<HTMLButtonElement>('btn-run').disabled = true;
  sfx.thunder();

  await new Promise((r) => setTimeout(r, 760));
  cutinEl.hidden = true;

  triggerFoeCounterFx(style.rgb, counter);
  const fallen = applyFoeCounterDamage(counter);
  sfx.fail();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, totalQi);

  if (fallen) {
    openEndModal(false, onRestart);
  } else {
    toast(`未能破障（${formatQi(totalQi)} / ${formatQi(rule.threshold)}），${rule.foeName}施展「${style.skill}」扣真气 ${counter}！`, 3400);
    setHint('可调整活跃环道韵位置或收回重排，再次催动「周天」破障！');
  }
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
