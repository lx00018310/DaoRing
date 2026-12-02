import { formatQi, shortName } from './daoVisual';
import {
  claimStackedItem, currentRule, getBattleState, inspectStackedItem, setStackedLayer,
  stackedNextBoard, toggleStackedItem, washStackedRing,
} from './state';
import {
  equipmentLimit, forecastRingItems, getRingItem, REALM_LAYERS, ringItemEffect, ringItemTrigger,
  stackedStageRule, SUITS,
} from './stackedRings';
import type { RingTrack } from '../types';

export function layersForRealm(realm: number): string[] {
  return realm <= 2 ? REALM_LAYERS.slice(0, realm + 1) : [REALM_LAYERS[0], REALM_LAYERS[1], REALM_LAYERS[realm]];
}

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
  const names = layersForRealm(rule.realmIndex);
  const isReady = !st.playback && st.runStatus === 'PLAYING';
  const inspected = formation.inspectedItem;
  const namesHighFirst = names.map((name, layer) => ({ name, layer })).reverse();
  layers.replaceChildren(...namesHighFirst.map(({ name, layer }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cam-btn';
    button.textContent = name;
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
    ? '同眼由下至上依次结算 · 道韵与道具的发招都计入齐射'
    : inspected
      ? `${getRingItem(inspected).name} · ${itemDetails(inspected, st.stageIndex)} · ${matchText(st.board, inspected, names)}`
      : opening ? '先选一件起手道具。指向道具可查看触发位置。'
        : '点道具装备或卸下，指向道具查看连携。装备按显示的先后结算。';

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

function eyeOptions(board: readonly RingTrack[], layer: number): string {
  return board[layer].slots.map((dao, slot) =>
    `<option value="${slot}">${slot + 1}眼 · ${dao?.suit ? `${SUITS[dao.suit].name}纹·${shortName(dao)}` : '空眼'}</option>`,
  ).join('');
}

export function showStackedReward(modal: HTMLElement, onAdvance: () => void, onChange: () => void): void {
  const draw = () => {
    const st = getBattleState();
    const reward = st.stacked?.reward;
    if (!reward) return;
    const next = stackedStageRule(st.stageIndex + 1);
    const board = stackedNextBoard();
    const layers = layersForRealm(next.realmIndex);
    const choices = reward.choices.map(id => {
      const item = getRingItem(id);
      const match = forecastRingItems(board, [id])[0];
      return `<button type="button" class="loot-card${reward.claimed === id ? ' picked' : ''}" data-ring-reward="${id}" ${reward.claimed ? 'disabled' : ''}>
        <b>${item.glyph} · ${item.name}</b>
        <p>${itemDetails(id, next.stageIndex)}</p>
        <span class="stack-match${match ? ' active' : ''}">${matchText(board, id, layers)}</span>
      </button>`;
    }).join('');
    modal.innerHTML = `<div class="modal-card stack-reward">
      <div class="modal-head-row"><h2>斩魔夺宝</h2><span class="core-badge">可用修为 ${formatQi(st.qi)}</span></div>
      <p>下一战 · ${next.stageTitle}</p>
      ${next.condenseNotice ? `<div class="modal-banner">${next.condenseNotice}</div>` : ''}
      <div class="loot-sec-title">${reward.claimed ? `已取 ${getRingItem(reward.claimed).name}` : '从三件道具中选一件'} · 下关阵盘预览</div>
      <div class="loot-grid">${choices}</div>
      <div class="loot-sec-title">修为坊市 · 洗髓</div>
      <p>对调同一环的两个眼，保留原来的道韵和花色。每次进坊市可洗髓一次。</p>
      <div class="stack-wash">
        <label>道韵环 <select id="wash-ring">${layers.map((name, i) => `<option value="${i}">${name}</option>`).join('')}</select></label>
        <label>原眼 <select id="wash-from"></select></label>
        <label>对调至 <select id="wash-to"></select></label>
        <button id="wash-buy" class="cam-btn" type="button">${reward.washed ? '已洗髓' : `洗髓 · ${formatQi(reward.washCost)} 修为`}</button>
      </div>
      <div class="stack-wash-msg" id="wash-status" role="status"></div>
      <button type="button" class="primary-btn" id="stack-next" ${reward.claimed ? '' : 'disabled'}>踏入第 ${next.stageNumber} 关 →</button>
    </div>`;
    modal.querySelectorAll<HTMLButtonElement>('[data-ring-reward]').forEach(button => {
      button.onclick = () => {
        if (!claimStackedItem(button.dataset.ringReward!)) return;
        onChange();
        draw();
      };
    });
    const ring = modal.querySelector<HTMLSelectElement>('#wash-ring')!;
    const from = modal.querySelector<HTMLSelectElement>('#wash-from')!;
    const to = modal.querySelector<HTMLSelectElement>('#wash-to')!;
    const buy = modal.querySelector<HTMLButtonElement>('#wash-buy')!;
    const washStatus = modal.querySelector<HTMLElement>('#wash-status')!;
    const sync = () => {
      const slots = board[Number(ring.value)].slots;
      const validPair = from.value !== to.value && slots[Number(from.value)] !== slots[Number(to.value)];
      buy.disabled = reward.washed || st.qi <= reward.washCost || !validPair;
      washStatus.textContent = reward.washed ? '本次坊市已完成洗髓'
        : st.qi <= reward.washCost ? '修为不足'
          : !validPair ? '请选择不同的两眼，其中至少一眼有道韵' : '';
    };
    const fill = () => {
      from.innerHTML = to.innerHTML = eyeOptions(board, Number(ring.value));
      to.selectedIndex = 1;
      sync();
    };
    ring.onchange = fill;
    from.onchange = to.onchange = sync;
    buy.onclick = () => {
      if (washStackedRing(Number(ring.value), Number(from.value), Number(to.value))) {
        onChange();
        draw();
      }
    };
    modal.querySelector<HTMLButtonElement>('#stack-next')!.onclick = onAdvance;
    fill();
  };
  draw();
  modal.hidden = false;
}
