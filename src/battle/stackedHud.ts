import { formatQi, shortName } from './daoVisual';
import {
  buyStackedDaoArt, claimStackedItem, commitStackedWash, currentRule, drawStackedShop, getBattleState, inspectStackedItem,
  isStackedWashing, revealOpeningDaoArts, setStackedLayer, setStackedWashDraft, stackedNextBoard, stackedWashPreview, toggleStackedItem,
} from './state';
import {
  compareDaoArtPaths, daoArtDescription, daoArtLimit, daoArtShopPrice, forecastDaoArts, getDaoArt, pathIndex,
  RING_LAYER_NAMES, simulateStackedRings, stackedStageRule, SUITS, type DaoArtMatch,
} from './stackedRings';
import type { DaoRhyme, RingTrack, SimulationResult } from '../types';

function matchText(matches: DaoArtMatch[]): string {
  if (!matches.length) return '本阵暂无精纯';
  const { end, bonus } = matches[0];
  return `${RING_LAYER_NAMES[end.ring]}${end.slot + 1}眼 +${bonus}%${matches.length > 1 ? ` · 共 ${matches.length} 处` : ''}`;
}

function mainReleasePowers(board: readonly RingTrack[], simulation: SimulationResult): Map<number, number> {
  const powers = new Map<number, number>();
  for (const log of simulation.logs) {
    if (log.action !== 'RELEASE' || log.pulseId !== 'P0'
      || board[log.ringIdx]?.slots[log.slotIdx]?.category !== 'RELEASE') continue;
    const eye = pathIndex({ ring: log.ringIdx, slot: log.slotIdx });
    if (!powers.has(eye)) powers.set(eye, log.qiDelta ?? 0);
  }
  return powers;
}

export function renderStackedControls(
  hand: HTMLElement, layers: HTMLElement, description: HTMLElement,
  onMessage: (message: string) => void, onChange: () => void,
): void {
  const st = getBattleState();
  const formation = st.stacked;
  layers.hidden = !formation;
  if (!formation) return;
  const rule = currentRule();
  const names = RING_LAYER_NAMES.slice(0, st.board.length);
  const washing = isStackedWashing();
  const isReady = !st.playback && st.runStatus === 'PLAYING';
  const inspected = formation.inspectedItem;
  const namesHighFirst = washing ? [] : names.map((name, layer) => ({ name, layer })).reverse();
  layers.replaceChildren(...namesHighFirst.map(({ name, layer }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cam-btn';
    button.textContent = String(layer + 1);
    button.title = name;
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-pressed', String(layer === formation.layer));
    button.disabled = !isReady;
    button.onclick = () => { if (setStackedLayer(layer)) onChange(); };
    return button;
  }));
  const legend = document.createElement('span');
  legend.className = 'suit-legend';
  legend.innerHTML = Object.values(SUITS).map(suit => `<span style="color:${suit.color}">${suit.mark} ${suit.name}</span>`).join('');
  layers.append(legend);

  const opening = formation.opening.length > 0;
  const inspectText = (id: string) => {
    const item = getDaoArt(id);
    const ids = formation.equipped.includes(id) ? formation.equipped : [id];
    const matches = forecastDaoArts(st.board, ids, rule.realmIndex).filter(match => match.art.id === id);
    return `${item.name} · ${daoArtDescription(item)} · ${matchText(matches)}`;
  };
  description.textContent = st.playback
    ? '光晕从首环跑到末环 · 分光各自触发 · 收束后齐射'
    : washing ? '淡线是周天顺序 · 金线是原阵 · 青线是洗髓后'
    : inspected
      ? inspectText(inspected)
      : opening ? '抽一道法，悬停可见它会强化哪些阵眼。'
        : '悬停道法可查看精纯脉络';

  const title = document.createElement('span');
  title.className = 'stack-hand-title';
  title.textContent = opening ? '开局参悟' : `运用 ${formation.equipped.length}/${daoArtLimit(rule.realmIndex)}`;
  if (opening && !formation.openingRevealed) {
    const draw = document.createElement('button');
    draw.className = 'stack-item';
    draw.type = 'button';
    draw.textContent = '抽取起始道法';
    draw.disabled = !isReady;
    draw.onclick = () => { if (revealOpeningDaoArts()) onChange(); };
    hand.replaceChildren(title, draw);
    return;
  }
  const ids = opening ? formation.opening : [...formation.equipped, ...formation.owned.filter(id => !formation.equipped.includes(id))];
  const matching = new Set(forecastDaoArts(st.board, ids).map(match => match.art.id));
  hand.replaceChildren(title, ...ids.map(id => {
    const item = getDaoArt(id);
    const equipped = formation.equipped.includes(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `stack-item${equipped ? ' equipped' : ''}${matching.has(id) ? '' : ' dormant'}`;
    button.disabled = !isReady;
    button.innerHTML = `<i>${item.glyph}</i><b>${item.name}</b><small>${
      opening ? (matching.has(id) ? '可触发' : '待配合') : equipped ? `运用中 · ${formation.equipped.indexOf(id) + 1}` : '已习得'
    }</small>`;
    if (!opening) button.setAttribute('aria-pressed', String(equipped));
    button.title = daoArtDescription(item);
    const inspect = () => {
      if (!isReady) return;
      inspectStackedItem(id);
      description.textContent = inspectText(id);
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onclick = () => {
      if (opening ? claimStackedItem(id) : toggleStackedItem(id)) {
        inspectStackedItem(id);
        onChange();
        hand.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
      } else {
        onMessage('运用位已满，先停用一门道法。');
      }
    };
    button.dataset.item = id;
    return button;
  }));
}

function runeText(dao: DaoRhyme | null): string {
  return dao?.suit ? `${SUITS[dao.suit].mark} ${SUITS[dao.suit].name}纹·${shortName(dao)} ${dao.level}阶` : '空眼';
}

export function renderStackedWash(panel: HTMLElement, onFinish: () => void): void {
  const st = getBattleState();
  const formation = st.stacked;
  const reward = formation?.reward;
  if (!isStackedWashing() || !formation || !reward) { panel.hidden = true; return; }
  const { offerId, target } = reward.draft;
  const preview = stackedWashPreview();
  let comparison = '';
  if (preview) {
    const ids = formation.equipped;
    const realm = currentRule().realmIndex;
    const changes = compareDaoArtPaths(forecastDaoArts(st.board, ids, realm),
      forecastDaoArts(preview.board, ids, realm), preview.target);
    const before = simulateStackedRings(st.board, ids, st.stageIndex, () => 0.999);
    const after = simulateStackedRings(preview.board, ids, st.stageIndex, () => 0.999);
    const oldPowers = mainReleasePowers(st.board, before);
    const newPowers = mainReleasePowers(preview.board, after);
    const number = (value: number) => value.toLocaleString('zh-CN');
    const delta = after.turnQiGenerated - before.turnQiGenerated;
    comparison = `
      <div class="wash-total">本阵伤害（未计暴击）<strong>${number(before.turnQiGenerated)} → ${number(after.turnQiGenerated)}</strong>
      <span class="${delta < 0 ? 'loss' : ''}">${delta > 0 ? '+' : ''}${number(delta)}</span></div>
      ${changes.length ? `<ul class="wash-comparison">${changes.map(change => {
        const match = (change.after ?? change.before)!;
        const { ring, slot } = match.end;
        const oldPower = oldPowers.get(change.index);
        const newPower = newPowers.get(change.index);
        return `<li><b>${RING_LAYER_NAMES[ring]}${slot + 1}眼 · ${match.art.name}</b>
          <span>精纯 ${change.before?.bonus ?? 0}% → ${change.after?.bonus ?? 0}% · 单击 ${oldPower === undefined ? '—' : number(oldPower)} → ${newPower === undefined ? '—' : number(newPower)}</span></li>`;
      }).join('')}</ul>` : '<p class="wash-no-change">这一眼未改变在用道法的精纯脉络。</p>'}`;
  }
  panel.innerHTML = `
    <h2>过关洗髓</h2>
    <p>选一枚新道韵，直接点击任意一环的阵眼。连成同花色脉络可强化终点的出招。</p>
    <div class="wash-choices">${reward.washOffers.map(offer =>
      `<button type="button" class="cam-btn" data-wash-dao="${offer.id}" aria-pressed="${offer.id === offerId}">${runeText(offer.dao)}</button>`).join('')}</div>
    <p class="wash-location">${target ? `${RING_LAYER_NAMES[target.ring]}${target.slot + 1}眼 · ${runeText(st.board[target.ring].slots[target.slot])}${preview ? ` → ${runeText(preview.offer.dao)}` : ''}` : '等待选择阵眼'}</p>
    ${comparison}
    <button type="button" class="primary-btn" id="confirm-wash" ${preview ? '' : 'disabled'}>确认洗髓</button>
  `;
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
  const draw = () => {
    const st = getBattleState();
    const reward = st.stacked?.reward;
    if (!reward?.washed || reward.final) return;
    const next = stackedStageRule(st.stageIndex + 1);
    const board = stackedNextBoard();
    const choices = reward.shop?.map(id => {
      const art = getDaoArt(id);
      const matches = forecastDaoArts(board, [id]);
      const price = daoArtShopPrice(st.stageIndex);
      const unavailable = !!reward.purchased || st.qi <= price;
      return `<button type="button" class="loot-card${reward.purchased === id ? ' picked' : ''}" data-shop-art="${id}" ${unavailable ? 'disabled' : ''}>
        <b>${art.glyph} · ${art.name}</b>
        <p>${daoArtDescription(art)}</p>
        <span class="stack-match${matches.length ? ' active' : ''}">${matchText(matches)}</span>
        <div class="shop-price">${reward.purchased === id ? '已习得' : `${formatQi(price)} 修为`}</div>
      </button>`;
    }).join('') ?? '';
    modal.innerHTML = `<div class="modal-card stack-reward">
      <div class="modal-head-row"><h2>道法坊市 · 试行</h2><span class="core-badge">可用修为 ${formatQi(st.qi)}</span></div>
      <p>${next.condenseNotice}。每次进阶可免费抽三卷，至多用修为买一门。预览包含即将开放的新环。</p>
      ${reward.shop ? `<div class="loot-grid">${choices || '道法已学尽。'}</div>`
        : '<button type="button" class="primary-btn" id="draw-shop-arts">抽取三卷道法</button>'}
      <button type="button" class="primary-btn" id="shop-advance">${reward.purchased ? '踏入' : '离开坊市 · 踏入'}第 ${next.stageNumber} 关</button>
    </div>`;
    modal.querySelector<HTMLButtonElement>('#draw-shop-arts')?.addEventListener('click', () => { if (drawStackedShop()) draw(); });
    modal.querySelectorAll<HTMLButtonElement>('[data-shop-art]').forEach(button => {
      button.onclick = () => {
        if (!buyStackedDaoArt(button.dataset.shopArt!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelector<HTMLButtonElement>('#shop-advance')!.onclick = onAdvance;
    modal.hidden = false;
  };
  draw();
}
