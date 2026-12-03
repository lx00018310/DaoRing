import { ART_FORM_LABELS, SUITS, daoArtPower, elementMatchup } from './daoDeck';
import { getBattleState, inspectStackedItem, selectStackedArt, setStackedLayer } from './state';
import { formatQi } from './daoVisual';
import { RING_LAYER_NAMES } from './stackedRings';

export function renderStackedControls(
  hand: HTMLElement, layers: HTMLElement, description: HTMLElement, onSelect: () => void,
): void {
  const state = getBattleState();
  const formation = state.stacked!;
  const foeArt = state.opponent.stacked!.intent;
  const ready = !state.playback && state.runStatus === 'PLAYING';
  layers.replaceChildren(...state.board.map((_, layer) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cam-btn';
    button.textContent = String(layer + 1);
    button.setAttribute('aria-label', RING_LAYER_NAMES[layer]);
    button.setAttribute('aria-pressed', String(formation.layer === layer));
    button.disabled = !ready;
    button.onclick = () => {
      if (!setStackedLayer(layer)) return;
      for (const [i, control] of Array.from(layers.querySelectorAll('button')).entries()) {
        control.setAttribute('aria-pressed', String(i === layer));
      }
    };
    return button;
  }));

  const legend = document.createElement('span');
  legend.className = 'suit-legend';
  legend.innerHTML = Object.values(SUITS).map(suit =>
    `<span style="color:${suit.color}" title="${suit.name}生${SUITS[suit.generates].name}、克${SUITS[suit.counters].name}">${suit.mark}${suit.name}</span>`,
  ).join('');
  layers.append(legend);

  description.textContent = ready ? '选一张道法 · 同纹聚灵翻倍 · 双方同时出手' : '';
  const buttons = formation.deckState.hand.map(art => {
    const suit = SUITS[art.suit];
    const matchup = elementMatchup(art, foeArt.suit);
    const charge = formation.trace.charge[art.suit];
    const attack = daoArtPower(art, foeArt.suit, formation.trace);
    const matchupText = matchup.label === '助敌' ? ' · 助敌 +15%' : matchup.label ? ` · ${matchup.label}` : '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'stack-item';
    button.disabled = !ready;
    button.innerHTML = `<i style="color:${suit.color}">${suit.mark} ${suit.name}</i><b>${art.name}</b><small>威力 ${formatQi(attack)}${matchupText}</small>`;
    button.title = `${ART_FORM_LABELS[art.form]} · ${suit.name}生${SUITS[suit.generates].name}、克${SUITS[suit.counters].name}`;
    const inspect = () => {
      inspectStackedItem(art);
      description.textContent = `${ART_FORM_LABELS[art.form]} · 阵盘蓄势 ${formatQi(Math.round(charge))}${matchupText}`;
    };
    const clear = () => {
      inspectStackedItem(null);
      description.textContent = '选一张道法 · 同纹聚灵翻倍 · 双方同时出手';
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onmouseleave = button.onblur = clear;
    button.onclick = () => {
      if (!selectStackedArt(art)) return;
      buttons.forEach((control, i) => control.setAttribute('aria-pressed', String(formation.deckState.hand[i] === art)));
      onSelect();
    };
    button.setAttribute('aria-pressed', String(formation.selectedArt === art));
    return button;
  });
  hand.replaceChildren(...buttons);
}
