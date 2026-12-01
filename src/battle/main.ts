// ============================================================
// DaoRing · 斗法模式入口（瘦身编排层，< 150 行）
// ============================================================
import { sound } from '../audio';
import { BOARD } from '../config';
import { ROMAN } from './daoVisual';
import {
  animateTotalCultivation,
  finishComboCounter,
  openEndModal,
  playHeroCutIn,
  resetComboCounter,
  updateComboCounter,
  openRewardModal,
  openTalentModal,
  resetDisplayedCultivation,
  toggleLedgerDrawer,
  playFoeCounterCutIn,
  renderHand,
  setHint,
  toast,
  updateHud,
  updateZoomButtonLabel,
} from './hud';
import { bindCanvasInput, setZoom } from './input';
import {
  STAGE_H, STAGE_W, clearVisualEffects, getEffectiveDt, handleBeatVisual,
  initRenderer, render, sparkEmptyConduit, triggerFormationRise, updateVisuals,
} from './render';
import { sfx } from './sfx';
import {
  applyTripleFusion, getBattleState, jumpToStageState, startNewRunState,
  startZhouTianPlayback, stepCamera, tickPlayback,
} from './state';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('cv');
const jumpSelect = $<HTMLSelectElement>('jump-stage');

function fitStage(): void {
  const s = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stageEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
}
fitStage();
window.addEventListener('resize', fitStage);
initRenderer(canvas);

function startNewRun(): void {
  startNewRunState();
  clearVisualEffects();
  resetDisplayedCultivation();
  resetComboCounter();
  $('modal').hidden = true;
  jumpSelect.value = '0';
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  renderHand();
  // 法阵升起开场动效：仅在本局棋盘首次出现时播放一次，不随每回合「周天」重放
  triggerFormationRise();
  setHint('第 1 关·炼气开脉（1 环 9 位）：选下方道韵布阵，空位默认可传导，点「周天」破障！');
}

function onRunClick(): void {
  sfx.unlock();
  const pb = startZhouTianPlayback();
  if (!pb) return;
  renderHand();
  setZoom(false, updateZoomButtonLabel);
  clearVisualEffects();
  resetComboCounter();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  setHint('周天极速运转中：未触发道韵暗态，命中瞬间高亮点爆！');
  sfx.chime(2);
}

bindCanvasInput(canvas, {
  onZoomLabel: updateZoomButtonLabel,
  onRenderHand: renderHand,
  onHint: setHint,
  onToast: toast,
});

$('btn-run').addEventListener('click', onRunClick);
$('btn-zoom').addEventListener('click', () => setZoom(!getBattleState().camera.isZoomedIn, updateZoomButtonLabel));
$('btn-fuse').addEventListener('click', () => {
  const upgraded = applyTripleFusion();
  if (!upgraded) return;
  sfx.win();
  renderHand();
  toast(`三合一生阶成功：获得 ${upgraded.name} ${ROMAN[upgraded.level]}阶！`);
});
jumpSelect.addEventListener('change', () => {
  if (getBattleState().playback) return;
  const rule = jumpToStageState(Number(jumpSelect.value));
  clearVisualEffects();
  resetDisplayedCultivation();
  resetComboCounter();
  $('modal').hidden = true;
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  renderHand();
  // 跳关（仅 QA/调试下拉框）同样会重建全新棋盘，补放一次升起冨效
  triggerFormationRise();
  if (rule.coreName) toast(`已切至第 ${rule.stageNumber} 关：前 ${rule.lockedRings} 环已凝聚为「${rule.coreName}」（不可更改）`);
});
$('btn-mute').addEventListener('click', (e) => {
  (e.currentTarget as HTMLButtonElement).textContent = sound.toggleMute() ? '🔇 静音' : '🔊 音效';
});
$('btn-talent').addEventListener('click', openTalentModal);
$('btn-ledger').addEventListener('click', toggleLedgerDrawer);
$('btn-close-ledger').addEventListener('click', toggleLedgerDrawer);
$('btn-reset').addEventListener('click', startNewRun);

startNewRun();
let lastReleaseStreak = 0;
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  const effDt = getEffectiveDt(dt);
  stepCamera(dt);
  tickPlayback(effDt, {
    onEmptyConduit: sparkEmptyConduit,
    onBeat: (beat, bctx) => {
      handleBeatVisual(beat, bctx, playHeroCutIn);
      if (beat.kind === 'release') { lastReleaseStreak = bctx.releaseStreak; updateComboCounter(bctx.releaseStreak); }
    },
    onHudUpdate: updateHud,
    onCultivationChanged: animateTotalCultivation,
    onPlaybackComplete: (finalQi, outcome) => {
      finishComboCounter(lastReleaseStreak); lastReleaseStreak = 0;
      if (outcome === 'ASCENDED') {
        sfx.win();
        openEndModal(true, startNewRun);
      } else if (outcome === 'REWARD') {
        sfx.win();
        openRewardModal();
      } else {
        void playFoeCounterCutIn(finalQi, startNewRun);
      }
    },
  });
  updateVisuals(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
