// ============================================================
// DaoRing · 108 节点道运网络 + 道法卡组/洗髓/坊市 HUD 交互层
// ============================================================
import { formatQi, shortName } from './daoVisual';
import {
  buyStackedDaoArt,
  claimStackedItem,
  commitStackedWash,
  currentRule,
  drawStackedShop,
  getActiveStackedCards,
  getBattleState,
  inspectStackedItem,
  isStackedWashing,
  mulliganStackedHand,
  removeStackedDeckCard,
  rerollStackedMarket,
  revealOpeningDaoArts,
  setStackedLayer,
  setStackedWashDraft,
  stackedNextBoard,
  stackedWashPreview,
  toggleStackedItem,
  upgradeStackedDeckCard,
} from './state';
import {
  compareDaoArtPaths,
  daoArtDescription,
  daoArtLimit,
  daoArtShopPrice,
  forecastDaoArts,
  getDaoArt,
  pathIndex,
  RING_LAYER_NAMES,
  simulateStackedRings,
  stackedStageRule,
  SUITS,
  traceBoardNetwork,
  type DaoArtMatch,
} from './stackedRings';
import {
  ARCHETYPE_LABELS,
  getCardByUid,
  marketCardPrice,
  marketRemovePrice,
  marketRerollPrice,
  marketUpgradePrice,
  type DaoArtCard,
} from './daoDeck';
import { classifyNodeRole, NODE_ROLE_META } from './daoNetwork';
import type { DaoRhyme, RingTrack, SimulationResult } from '../types';

function matchText(matches: DaoArtMatch[]): string {
  if (!matches.length) return '本阵暂未触发';
  const totalBonus = matches.reduce((sum, m) => sum + m.bonus, 0);
  const { end, bonus, reason } = matches[0];
  return `${RING_LAYER_NAMES[end.ring]}${end.slot + 1}眼 ${reason} +${bonus}%${
    matches.length > 1 ? ` · 共 ${matches.length} 处 (累计 +${totalBonus}%)` : ''
  }`;
}

function mainReleasePowers(board: readonly RingTrack[], simulation: SimulationResult): Map<number, number> {
  const powers = new Map<number, number>();
  for (const log of simulation.logs) {
    if (
      log.action !== 'RELEASE' ||
      log.pulseId !== 'P0' ||
      board[log.ringIdx]?.slots[log.slotIdx]?.category !== 'RELEASE'
    ) {
      continue;
    }
    const eye = pathIndex({ ring: log.ringIdx, slot: log.slotIdx });
    if (!powers.has(eye)) powers.set(eye, log.qiDelta ?? 0);
  }
  return powers;
}

export function openDeckInspectorModal(): void {
  const modal = document.getElementById('modal');
  const st = getBattleState();
  const formation = st.stacked;
  if (!modal || !formation) return;
  const ds = formation.deckState;
  const handSet = new Set(ds.hand);
  const drawSet = new Set(ds.drawPile);
  const activeSet = new Set(ds.active);

  const rows = ds.deck
    .map(card => {
      const art = getDaoArt(card.artId);
      const arch = ARCHETYPE_LABELS[art.archetype];
      const zone = activeSet.has(card.uid)
        ? '运用中'
        : handSet.has(card.uid)
          ? '手牌'
          : drawSet.has(card.uid)
            ? '牌库'
            : '弃牌堆';
      return `<div class="deck-inspect-card${card.level === 2 ? ' upgraded' : ''}">
        <div class="deck-card-head">
          <span><b style="color:${art.color}">${art.glyph} ${art.name}</b>${card.level === 2 ? ' <em class="lv-badge">精进</em>' : ''}</span>
          <span class="arch-pill" style="color:${arch.color};border-color:${arch.color}66">${art.tag}</span>
        </div>
        <p>${daoArtDescription(art, card.level)}</p>
        <div class="deck-card-zone">${zone}</div>
      </div>`;
    })
    .join('');

  modal.innerHTML = `<div class="modal-card stack-reward">
    <div class="modal-head-row">
      <h2>道法卡组（共 ${ds.deck.length} 卷）</h2>
      <span class="core-badge">牌库 ${ds.drawPile.length} · 手牌 ${ds.hand.length} · 弃牌 ${ds.discardPile.length}</span>
    </div>
    <p>每回合从牌库抽取道法入手，可挑选至多 ${daoArtLimit(currentRule().realmIndex)} 门「运用」；回合结束后手牌入弃牌堆，牌库抽空自动重洗。</p>
    <div class="deck-inspect-grid">${rows}</div>
    <button type="button" class="primary-btn" id="close-deck-modal">关闭</button>
  </div>`;
  modal.querySelector<HTMLButtonElement>('#close-deck-modal')!.onclick = () => {
    modal.hidden = true;
  };
  modal.hidden = false;
}

export function renderStackedControls(
  hand: HTMLElement,
  layers: HTMLElement,
  description: HTMLElement,
  onMessage: (message: string) => void,
  onChange: () => void,
): void {
  const st = getBattleState();
  const formation = st.stacked;
  layers.hidden = !formation;
  if (!formation) return;
  const rule = currentRule();
  const ds = formation.deckState;
  const names = RING_LAYER_NAMES.slice(0, st.board.length);
  const washing = isStackedWashing();
  const isReady = !st.playback && st.runStatus === 'PLAYING';
  const inspected = formation.inspectedItem;
  const trace = traceBoardNetwork(st.board);

  const namesHighFirst = washing ? [] : names.map((name, layer) => ({ name, layer })).reverse();
  layers.replaceChildren(
    ...namesHighFirst.map(({ name, layer }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cam-btn';
      button.textContent = String(layer + 1);
      button.title = name;
      button.setAttribute('aria-label', name);
      button.setAttribute('aria-pressed', String(layer === formation.layer));
      button.disabled = !isReady;
      button.onclick = () => {
        if (setStackedLayer(layer)) onChange();
      };
      return button;
    }),
  );

  const legend = document.createElement('span');
  legend.className = 'suit-legend';
  legend.innerHTML =
    Object.values(SUITS)
      .map(suit => `<span style="color:${suit.color}">${suit.mark}${suit.name}</span>`)
      .join('') +
    `<span class="net-stat" title="当前 108 节点动态网络拓扑统计">跃${trace.summary.totalLeaps}·分${trace.summary.totalBranches}·鸣${trace.summary.totalResonances}·跨${trace.summary.suitSwitches}</span>`;
  layers.append(legend);

  const opening = formation.opening.length > 0;
  const activeCards = getActiveStackedCards();

  const inspectText = (idOrUid: string): string => {
    const card = getCardByUid(ds, idOrUid);
    const art = getDaoArt(card ? card.artId : idOrUid);
    const lv: 1 | 2 = card?.level ?? 1;
    const evalList: (DaoArtCard | string)[] = card
      ? ds.active.includes(card.uid)
        ? activeCards
        : [card]
      : [idOrUid];
    const matches = forecastDaoArts(st.board, evalList, rule.realmIndex).filter(m =>
      card ? m.cardUid === card.uid || m.art.id === art.id : m.art.id === art.id,
    );
    return `[${art.tag}] ${art.name}${lv === 2 ? '·精进' : ''} · ${daoArtDescription(art, lv)} · ${matchText(matches)}`;
  };

  description.textContent = st.playback
    ? '光晕沿动态道运网络跃迁与分光 · 诸道法协同叠加 · 收束后齐射'
    : washing
      ? '青线为跃迁/分光动态脉络 · 金线为原阵协同 · 碧线为洗髓后新协同'
      : inspected
        ? inspectText(inspected)
        : opening
          ? '开局额外参悟 1 卷道法加入卡组（已有 6 卷基础卡组），悬停预览脉络。'
          : '点击手牌切换「运用」道法，悬停查看同脉 / 跨脉 / 跃迁 / 共鸣连线。';

  const title = document.createElement('span');
  title.className = 'stack-hand-title';
  title.textContent = opening
    ? '开局参悟 (+1卷)'
    : `运用 ${ds.active.length}/${daoArtLimit(rule.realmIndex)} · 牌库 ${ds.drawPile.length}/${ds.deck.length}`;

  if (opening && !formation.openingRevealed) {
    const draw = document.createElement('button');
    draw.className = 'stack-item';
    draw.type = 'button';
    draw.textContent = '参悟起始道法';
    draw.disabled = !isReady;
    draw.onclick = () => {
      if (revealOpeningDaoArts()) onChange();
    };
    hand.replaceChildren(title, draw);
    return;
  }

  if (opening) {
    const ids = formation.opening;
    const matching = new Set(forecastDaoArts(st.board, ids, rule.realmIndex).map(m => m.art.id));
    hand.replaceChildren(
      title,
      ...ids.map(id => {
        const item = getDaoArt(id);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `stack-item${matching.has(id) ? '' : ' dormant'}`;
        button.disabled = !isReady;
        button.innerHTML = `<i style="color:${item.color}">${item.glyph}</i><b>${item.name}</b><small>${item.tag} · ${
          matching.has(id) ? '可触发' : '待构筑'
        }</small>`;
        button.title = daoArtDescription(item, 1);
        const inspect = () => {
          if (!isReady) return;
          inspectStackedItem(id);
          description.textContent = inspectText(id);
        };
        button.onmouseenter = button.onfocus = inspect;
        button.onclick = () => {
          if (claimStackedItem(id)) {
            onChange();
          }
        };
        button.dataset.item = id;
        return button;
      }),
    );
    return;
  }

  // 正常战斗手牌区：展示本回合抽到的手牌 + 调息换牌 + 查看卡组
  const handCards = ds.hand
    .map(uid => getCardByUid(ds, uid))
    .filter((c): c is DaoArtCard => !!c);

  const cardButtons = handCards.map(card => {
    const item = getDaoArt(card.artId);
    const equipped = ds.active.includes(card.uid);
    const cardMatches = forecastDaoArts(st.board, [card], rule.realmIndex);
    const totalBonus = cardMatches.reduce((s, m) => s + m.bonus, 0);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `stack-item${equipped ? ' equipped' : ''}${cardMatches.length ? '' : ' dormant'}${
      card.level === 2 ? ' upgraded' : ''
    }`;
    button.disabled = !isReady;
    button.innerHTML = `<i style="color:${item.color}">${item.glyph}</i><b>${item.name}${
      card.level === 2 ? '★' : ''
    }</b><small>${item.tag} · ${
      equipped
        ? `运用${ds.active.indexOf(card.uid) + 1}${totalBonus > 0 ? ` +${totalBonus}%` : ''}`
        : totalBonus > 0
          ? `可 +${totalBonus}%`
          : '待配合'
    }</small>`;
    button.setAttribute('aria-pressed', String(equipped));
    button.title = daoArtDescription(item, card.level);
    const inspect = () => {
      if (!isReady) return;
      inspectStackedItem(card.uid);
      description.textContent = inspectText(card.uid);
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onclick = () => {
      if (toggleStackedItem(card.uid)) {
        inspectStackedItem(card.uid);
        onChange();
        hand.querySelector<HTMLButtonElement>(`[data-item="${card.uid}"]`)?.focus({ preventScroll: true });
      } else {
        onMessage(`运用位已满（上限 ${daoArtLimit(rule.realmIndex)}），先点停一门手牌道法。`);
      }
    };
    button.dataset.item = card.uid;
    return button;
  });

  const deckTools = document.createElement('div');
  deckTools.className = 'deck-mini-tools';

  const mulliganBtn = document.createElement('button');
  mulliganBtn.type = 'button';
  mulliganBtn.className = 'cam-btn deck-tool-btn';
  mulliganBtn.textContent = `换牌(${ds.mulligansLeft})`;
  mulliganBtn.title = '弃置当前手牌并重抽一轮（每关免费 1 次）';
  mulliganBtn.disabled = !isReady || ds.mulligansLeft <= 0 || ds.deck.length <= ds.hand.length;
  mulliganBtn.onclick = () => {
    if (mulliganStackedHand()) {
      onMessage('调息换牌：已重抽本回合道法手牌！');
      onChange();
    }
  };

  const inspectDeckBtn = document.createElement('button');
  inspectDeckBtn.type = 'button';
  inspectDeckBtn.className = 'cam-btn deck-tool-btn';
  inspectDeckBtn.textContent = `卡组(${ds.deck.length})`;
  inspectDeckBtn.title = `牌库 ${ds.drawPile.length} · 弃牌 ${ds.discardPile.length} · 点击查看完整道法卡组`;
  inspectDeckBtn.disabled = !isReady;
  inspectDeckBtn.onclick = openDeckInspectorModal;

  deckTools.append(mulliganBtn, inspectDeckBtn);
  hand.replaceChildren(title, ...cardButtons, deckTools);
}

function runeText(dao: DaoRhyme | null): string {
  if (!dao) return '空眼';
  const role = NODE_ROLE_META[classifyNodeRole(dao)].label;
  return dao.suit
    ? `${SUITS[dao.suit].mark} ${SUITS[dao.suit].name}纹·${shortName(dao)}[${role}] ${dao.level}阶`
    : `${shortName(dao)}[${role}] ${dao.level}阶`;
}

export function renderStackedWash(panel: HTMLElement, onFinish: () => void): void {
  const st = getBattleState();
  const formation = st.stacked;
  const reward = formation?.reward;
  if (!isStackedWashing() || !formation || !reward) {
    panel.hidden = true;
    return;
  }
  const { mode, offerId, target, swapFrom } = reward.draft;
  const preview = stackedWashPreview();
  const activeCards = getActiveStackedCards();
  let comparison = '';

  if (preview) {
    const realm = currentRule().realmIndex;
    const beforeTrace = traceBoardNetwork(st.board);
    const afterTrace = traceBoardNetwork(preview.board);
    const changes = compareDaoArtPaths(
      forecastDaoArts(st.board, activeCards, realm),
      forecastDaoArts(preview.board, activeCards, realm),
      preview.target,
    );
    const before = simulateStackedRings(st.board, activeCards, st.stageIndex, () => 0.999);
    const after = simulateStackedRings(preview.board, activeCards, st.stageIndex, () => 0.999);
    const oldPowers = mainReleasePowers(st.board, before);
    const newPowers = mainReleasePowers(preview.board, after);
    const number = (value: number) => value.toLocaleString('zh-CN');
    const delta = after.turnQiGenerated - before.turnQiGenerated;

    comparison = `
      <div class="wash-net-diff">
        <span>跃迁 ${beforeTrace.summary.totalLeaps}→${afterTrace.summary.totalLeaps}</span>
        <span>分光 ${beforeTrace.summary.totalBranches}→${afterTrace.summary.totalBranches}</span>
        <span>共鸣 ${beforeTrace.summary.totalResonanceLinks}→${afterTrace.summary.totalResonanceLinks}</span>
        <span>跨脉 ${beforeTrace.summary.suitSwitches}→${afterTrace.summary.suitSwitches}</span>
      </div>
      <div class="wash-total">本阵伤害（未计暴击）<strong>${number(before.turnQiGenerated)} → ${number(after.turnQiGenerated)}</strong>
      <span class="${delta < 0 ? 'loss' : ''}">${delta > 0 ? '+' : ''}${number(delta)}</span></div>
      ${
        changes.length
          ? `<ul class="wash-comparison">${changes
              .slice(0, 5)
              .map(change => {
                const match = (change.after ?? change.before)!;
                const { ring, slot } = match.end;
                const oldPower = oldPowers.get(change.index);
                const newPower = newPowers.get(change.index);
                return `<li><b>${RING_LAYER_NAMES[ring]}${slot + 1}眼 · ${match.art.name}</b>
          <span>协同 ${change.before?.bonus ?? 0}% → ${change.after?.bonus ?? 0}% · 单击 ${
            oldPower === undefined ? '—' : number(oldPower)
          } → ${newPower === undefined ? '—' : number(newPower)}</span></li>`;
              })
              .join('')}</ul>`
          : '<p class="wash-no-change">这一眼未改变当前运用道法的协同，可尝试洗出跃迁/分光或目标花色。</p>'
      }`;
  }

  const locationText =
    mode === 'swap'
      ? swapFrom && target
        ? `互换：${RING_LAYER_NAMES[swapFrom.ring]}${swapFrom.slot + 1}眼（${runeText(st.board[swapFrom.ring].slots[swapFrom.slot])}） ⇄ ${RING_LAYER_NAMES[target.ring]}${target.slot + 1}眼（${runeText(st.board[target.ring].slots[target.slot])}）`
        : swapFrom
          ? `已选起点：${RING_LAYER_NAMES[swapFrom.ring]}${swapFrom.slot + 1}眼（${runeText(st.board[swapFrom.ring].slots[swapFrom.slot])}），请再点击第 2 个阵眼`
          : '移位洗髓：依次点击阵盘上任意两个阵眼，互换它们的位置'
      : target
        ? `${RING_LAYER_NAMES[target.ring]}${target.slot + 1}眼 · ${runeText(st.board[target.ring].slots[target.slot])}${
            preview?.offer ? ` → ${runeText(preview.offer.dao)}` : ''
          }`
        : '点击左侧任意环上的阵眼以预览改线效果';

  panel.innerHTML = `
    <h2>过关洗髓 · 重塑道运网络</h2>
    <div class="market-tabs">
      <button type="button" class="cam-btn" data-wash-mode="recast" aria-pressed="${mode === 'recast'}">重塑阵眼（三选一）</button>
      <button type="button" class="cam-btn" data-wash-mode="swap" aria-pressed="${mode === 'swap'}">移位洗髓（双眼互换）</button>
    </div>
    <p>${
      mode === 'swap'
        ? '直接交换阵上任意两枚已有道运的位置（可将跃迁桥/共鸣枢移至关键枢纽位）。'
        : '选 1 枚新道运节点（保底含拓扑改线节点），点击阵上任意阵眼改写脉络走向。'
    }</p>
    ${
      mode === 'recast'
        ? `<div class="wash-choices">${reward.washOffers
            .map(
              offer =>
                `<button type="button" class="cam-btn" data-wash-dao="${offer.id}" aria-pressed="${
                  offer.id === offerId
                }">${runeText(offer.dao)}</button>`,
            )
            .join('')}</div>`
        : ''
    }
    <p class="wash-location">${locationText}</p>
    ${comparison}
    <button type="button" class="primary-btn" id="confirm-wash" ${preview ? '' : 'disabled'}>${
      mode === 'swap' ? '确认移位互换' : '确认重塑洗髓'
    }</button>
  `;

  panel.querySelectorAll<HTMLButtonElement>('[data-wash-mode]').forEach(button => {
    button.onclick = () => {
      setStackedWashDraft({ mode: button.dataset.washMode as 'recast' | 'swap' });
      renderStackedWash(panel, onFinish);
    };
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-wash-dao]').forEach(button => {
    button.onclick = () => {
      setStackedWashDraft({ offerId: button.dataset.washDao! });
      renderStackedWash(panel, onFinish);
      panel.querySelector<HTMLButtonElement>('[data-wash-dao][aria-pressed="true"]')?.focus({ preventScroll: true });
    };
  });
  panel.querySelector<HTMLButtonElement>('#confirm-wash')!.onclick = () => {
    if (!commitStackedWash()) return;
    panel.hidden = true;
    onFinish();
  };
  panel.hidden = false;
}

export function openStackedShop(modal: HTMLElement, onAdvance: () => void, onChange: () => void): void {
  let activeTab: 'buy' | 'upgrade' | 'remove' = 'buy';

  const draw = () => {
    const st = getBattleState();
    const formation = st.stacked;
    const reward = formation?.reward;
    if (!formation || !reward?.washed || reward.final) return;

    // 首次进入坊市自动展开货架
    if (!reward.market) drawStackedShop();
    const market = reward.market;
    if (!market) return;

    const next = stackedStageRule(st.stageIndex + 1);
    const nextBoard = stackedNextBoard();
    const basePrice = daoArtShopPrice(st.stageIndex);
    const rerollCost = marketRerollPrice(basePrice, market.rerollsUsed);
    const upgradeCost = marketUpgradePrice(basePrice);
    const removeCost = marketRemovePrice(basePrice);
    const ds = formation.deckState;

    let bodyHtml = '';
    if (activeTab === 'buy') {
      const choices = market.offers
        .map(id => {
          const art = getDaoArt(id);
          const matches = forecastDaoArts(nextBoard, [id], next.realmIndex);
          const price = marketCardPrice(st.stageIndex, art.rarity, basePrice);
          const bought = market.boughtIds.includes(id);
          const unavailable = bought || st.qi <= price;
          return `<button type="button" class="loot-card${bought ? ' picked' : ''}" data-shop-art="${id}" ${
            unavailable ? 'disabled' : ''
          }>
            <div class="deck-card-head">
              <b style="color:${art.color}">${art.glyph} · ${art.name}</b>
              <span class="arch-pill">${art.tag}</span>
            </div>
            <p>${daoArtDescription(art, 1)}</p>
            <span class="stack-match${matches.length ? ' active' : ''}">${matchText(matches)}</span>
            <div class="shop-price">${bought ? '已入卡组' : `${formatQi(price)} 修为`}</div>
          </button>`;
        })
        .join('');
      bodyHtml = `
        <div class="loot-grid">${choices}</div>
        <div class="market-actions-row">
          <button type="button" class="cam-btn" id="reroll-market" ${
            st.qi <= rerollCost ? 'disabled' : ''
          }>刷新货架（${formatQi(rerollCost)} 修为）</button>
        </div>`;
    } else if (activeTab === 'upgrade') {
      const upgradable = ds.deck.filter(c => c.level < 2);
      bodyHtml = upgradable.length
        ? `<div class="loot-grid">${upgradable
            .map(card => {
              const art = getDaoArt(card.artId);
              const done = !!market.upgradedUid;
              const disabled = done || st.qi <= upgradeCost;
              return `<button type="button" class="loot-card${market.upgradedUid === card.uid ? ' picked' : ''}" data-upgrade-uid="${card.uid}" ${
                disabled ? 'disabled' : ''
              }>
                <div class="deck-card-head">
                  <b style="color:${art.color}">${art.glyph} ${art.name} → 精进★</b>
                  <span class="arch-pill">${art.tag}</span>
                </div>
                <p>${daoArtDescription(art, 2)}</p>
                <div class="shop-price">${market.upgradedUid === card.uid ? '已精进' : `${formatQi(upgradeCost)} 修为`}</div>
              </button>`;
            })
            .join('')}</div>`
        : '<p class="wash-no-change">卡组内所有道法均已精进至圆满。</p>';
    } else {
      const canRemove = ds.deck.length > 3 && !market.removedUid;
      bodyHtml = `<div class="loot-grid">${ds.deck
        .map(card => {
          const art = getDaoArt(card.artId);
          const disabled = !canRemove || st.qi <= removeCost;
          return `<button type="button" class="loot-card" data-remove-uid="${card.uid}" ${disabled ? 'disabled' : ''}>
            <div class="deck-card-head">
              <b style="color:${art.color}">${art.glyph} ${art.name}${card.level === 2 ? '★' : ''}</b>
              <span class="arch-pill">${art.tag}</span>
            </div>
            <p>${daoArtDescription(art, card.level)}</p>
            <div class="shop-price">${
              ds.deck.length <= 3 ? '卡组至少留 3 卷' : market.removedUid ? '本关已除牌' : `炼化移除 · ${formatQi(removeCost)} 修为`
            }</div>
          </button>`;
        })
        .join('')}</div>`;
    }

    modal.innerHTML = `<div class="modal-card stack-reward">
      <div class="modal-head-row">
        <h2>道法坊市 · 卡组构筑</h2>
        <span class="core-badge">修为 ${formatQi(st.qi)} · 卡组 ${ds.deck.length} 卷</span>
      </div>
      <p>${next.condenseNotice}。预览已包含新环脉络，可购入新道法、精进核心卡或除牌精简卡组。</p>
      <div class="market-tabs">
        <button type="button" class="cam-btn" data-market-tab="buy" aria-pressed="${activeTab === 'buy'}">购入道法 (${market.offers.length})</button>
        <button type="button" class="cam-btn" data-market-tab="upgrade" aria-pressed="${activeTab === 'upgrade'}">精进道法${market.upgradedUid ? ' ✓' : ''}</button>
        <button type="button" class="cam-btn" data-market-tab="remove" aria-pressed="${activeTab === 'remove'}">炼化除牌${market.removedUid ? ' ✓' : ''}</button>
      </div>
      ${bodyHtml}
      <button type="button" class="primary-btn" id="shop-advance">离开坊市 · 踏入第 ${next.stageNumber} 关</button>
    </div>`;

    modal.querySelectorAll<HTMLButtonElement>('[data-market-tab]').forEach(btn => {
      btn.onclick = () => {
        activeTab = btn.dataset.marketTab as 'buy' | 'upgrade' | 'remove';
        draw();
      };
    });
    modal.querySelector<HTMLButtonElement>('#reroll-market')?.addEventListener('click', () => {
      if (rerollStackedMarket()) {
        onChange();
        draw();
      }
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-shop-art]').forEach(button => {
      button.onclick = () => {
        if (!buyStackedDaoArt(button.dataset.shopArt!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-upgrade-uid]').forEach(button => {
      button.onclick = () => {
        if (!upgradeStackedDeckCard(button.dataset.upgradeUid!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-remove-uid]').forEach(button => {
      button.onclick = () => {
        if (!removeStackedDeckCard(button.dataset.removeUid!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelector<HTMLButtonElement>('#shop-advance')!.onclick = onAdvance;
    modal.hidden = false;
  };
  draw();
}
