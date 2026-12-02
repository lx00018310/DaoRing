import { formatQi, shortName } from './daoVisual';
import {
  claimStackedItem, currentRule, getBattleState, inspectStackedItem, setStackedLayer,
  stackedNextBoard, toggleStackedItem, washStackedRing,
} from './state';
import {
  equipmentLimit, forecastRingItems, getRingItem, RING_LAYER_NAMES, ringItemEffect, ringItemTrigger,
  stackedStageRule, SUITS,
} from './stackedRings';
import type { DaoRhyme, RingTrack } from '../types';

function matchText(board: readonly RingTrack[], id: string, names: string[]): string {
  const match = forecastRingItems(board, [id])[0];
  if (!match) return '本阵暂无触发';
  return match.visits.map(({ ring, slot }) => `${names[ring]}${slot + 1}眼`).join(' → ');
}

function itemDetails(id: string, stage: number): string {
  const item = getRingItem(id);
  return `${ringItemTrigger(item)} · ${ringItemEffect(item, stage)}`;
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
  const isReady = !st.playback && st.runStatus === 'PLAYING';
  const inspected = formation.inspectedItem;
  const namesHighFirst = names.map((name, layer) => ({ name, layer })).reverse();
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
  description.textContent = st.playback
    ? '光晕从首环跑到末环 · 分光各自触发 · 收束后齐射'
    : inspected
      ? `${getRingItem(inspected).name} · ${itemDetails(inspected, st.stageIndex)} · ${matchText(st.board, inspected, names)}`
      : opening ? '先选一件起手道具。指向道具可查看触发位置。'
        : '滚轮或数字切环 · 指向道具点亮触发环与路线';

  const title = document.createElement('span');
  title.className = 'stack-hand-title';
  title.textContent = opening ? '开局择宝' : `装备 ${formation.equipped.length}/${equipmentLimit(rule.realmIndex)}`;
  const ids = opening ? formation.opening : [...formation.equipped, ...formation.owned.filter(id => !formation.equipped.includes(id))];
  const matching = new Set(forecastRingItems(st.board, ids).map(match => match.item.id));
  hand.replaceChildren(title, ...ids.map(id => {
    const item = getRingItem(id);
    const equipped = formation.equipped.includes(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `stack-item${equipped ? ' equipped' : ''}${matching.has(id) ? '' : ' dormant'}`;
    button.disabled = !isReady;
    button.innerHTML = `<i>${item.glyph}</i><b>${item.name}</b><small>${
      opening ? (matching.has(id) ? '可触发' : '待配合') : equipped ? `已装备 · ${formation.equipped.indexOf(id) + 1}` : '在行囊'
    }</small>`;
    if (!opening) button.setAttribute('aria-pressed', String(equipped));
    button.title = itemDetails(id, st.stageIndex);
    const inspect = () => {
      if (!isReady) return;
      inspectStackedItem(id);
      description.textContent = `${item.name} · ${itemDetails(id, st.stageIndex)} · ${matchText(st.board, id, names)}`;
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onclick = () => {
      if (opening ? claimStackedItem(id) : toggleStackedItem(id)) {
        inspectStackedItem(id);
        onChange();
        hand.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
      } else {
        onMessage('装备已满，先卸下一件道具。');
      }
    };
    button.dataset.item = id;
    return button;
  }));
}

function runeText(dao: DaoRhyme | null): string {
  return dao?.suit ? `${SUITS[dao.suit].mark} ${SUITS[dao.suit].name}纹·${shortName(dao)} ${dao.level}阶` : '空眼';
}

export function showStackedReward(modal: HTMLElement, onAdvance: () => void, onChange: () => void): void {
  let selectedOffer: string | null = null;
  let targetRing = 0;
  let targetSlot = 0;
  const draw = () => {
    const st = getBattleState();
    const reward = st.stacked?.reward;
    if (!reward) return;
    const next = stackedStageRule(st.stageIndex + 1);
    const nextBoard = stackedNextBoard();
    const choices = reward.choices.map(id => {
      const item = getRingItem(id);
      const match = forecastRingItems(nextBoard, [id])[0];
      return `<button type="button" class="loot-card${reward.claimed === id ? ' picked' : ''}" data-ring-reward="${id}" ${reward.claimed ? 'disabled' : ''}>
        <b>${item.glyph} · ${item.name}</b>
        <p>${itemDetails(id, next.stageIndex)}</p>
        <span class="stack-match${match ? ' active' : ''}">${matchText(nextBoard, id, RING_LAYER_NAMES)}</span>
      </button>`;
    }).join('');
    const washChoices = reward.washOffers.map(offer => `
      <button type="button" class="loot-card${selectedOffer === offer.id ? ' picked' : ''}" data-wash-offer="${offer.id}"
        aria-pressed="${selectedOffer === offer.id}" ${reward.washed ? 'disabled' : ''}>
        <b>${runeText(offer.dao)}</b><p>以这枚道韵替换指定阵眼</p>
      </button>`).join('');
    modal.innerHTML = `<div class="modal-card stack-reward">
      <div class="modal-head-row"><h2>${reward.final ? '化神圆满' : '斩魔夺宝'}</h2><span class="core-badge">可用修为 ${formatQi(st.qi)}</span></div>
      ${reward.final ? '' : `<p>下一战 · ${next.stageTitle}</p><div class="modal-banner">${next.condenseNotice}</div>
        <div class="loot-sec-title">${reward.claimed ? `已取 ${getRingItem(reward.claimed).name}` : '从三件道具中选一件'} · 下关阵盘预览</div>
        <div class="loot-grid">${choices}</div>`}
      <div class="loot-sec-title">过关洗髓 · 三选一</div>
      <p>选一枚道韵，再指定任意已开环的一眼替换。本次机会也可以跳过。</p>
      <div class="loot-grid stack-wash-offers">${washChoices}</div>
      <div class="stack-wash">
        <label>道韵环 <select id="wash-ring">${st.board.map((_, i) => `<option value="${i}">${i + 1} · ${RING_LAYER_NAMES[i]}</option>`).join('')}</select></label>
        <label>替换位置 <select id="wash-slot"></select></label>
        <button id="wash-buy" class="cam-btn" type="button">${reward.washed ? '已洗髓' : '确认替换'}</button>
      </div>
      <div class="stack-wash-msg" id="wash-status" role="status"></div>
      <button type="button" class="primary-btn" id="stack-next" ${reward.final || reward.claimed ? '' : 'disabled'}>${
        reward.final ? '圆满飞升' : `踏入第 ${next.stageNumber} 关 →`}</button>
    </div>`;
    modal.querySelectorAll<HTMLButtonElement>('[data-ring-reward]').forEach(button => {
      button.onclick = () => {
        if (!claimStackedItem(button.dataset.ringReward!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelectorAll<HTMLButtonElement>('[data-wash-offer]').forEach(button => {
      button.onclick = () => { selectedOffer = button.dataset.washOffer!; draw(); };
    });
    const ring = modal.querySelector<HTMLSelectElement>('#wash-ring')!;
    const slot = modal.querySelector<HTMLSelectElement>('#wash-slot')!;
    const buy = modal.querySelector<HTMLButtonElement>('#wash-buy')!;
    const status = modal.querySelector<HTMLElement>('#wash-status')!;
    const sync = () => {
      const offer = reward.washOffers.find(entry => entry.id === selectedOffer);
      buy.disabled = !!reward.washed || !offer;
      status.textContent = reward.washed ? `已换入 ${runeText(reward.washed.dao)}`
        : offer ? `${runeText(st.board[targetRing].slots[targetSlot])} → ${runeText(offer.dao)}` : '请选择一枚洗髓道韵。';
    };
    const showEyes = () => {
      slot.innerHTML = st.board[targetRing].slots.map((dao, i) =>
        `<option value="${i}">${i + 1}眼 · ${runeText(dao)}` + '</option>').join('');
      slot.value = String(targetSlot);
      sync();
    };
    ring.value = String(targetRing);
    ring.disabled = slot.disabled = !!reward.washed;
    ring.onchange = () => { targetRing = Number(ring.value); showEyes(); };
    slot.onchange = () => { targetSlot = Number(slot.value); sync(); };
    buy.onclick = () => {
      if (selectedOffer && washStackedRing(selectedOffer, targetRing, targetSlot)) {
        onChange();
        draw();
      }
    };
    modal.querySelector<HTMLButtonElement>('#stack-next')!.onclick = onAdvance;
    showEyes();
  };
  draw();
  modal.hidden = false;
}
