import './style.css';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { QbertEngine } from './game/engine';
import { getStageConfig, TOTAL_CAMPAIGN_STAGES } from './game/levels';
import { getUpgradeCost, TRAP_DEFS, UPGRADE_DEFS } from './game/progress';
import type { Direction, GamePhase, GameSnapshot } from './types';

function mustGet<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const canvas = mustGet<HTMLCanvasElement>('game-canvas');
const loadingOverlay = mustGet<HTMLDivElement>('loading-overlay');
const loadingBar = mustGet<HTMLDivElement>('loading-bar');
const loadingText = mustGet<HTMLParagraphElement>('loading-text');

const scoreEl = mustGet<HTMLElement>('hud-score-val');
const levelEl = mustGet<HTMLElement>('hud-level-val');
const ruleTagEl = mustGet<HTMLElement>('hud-rule-tag');
const swatchEl = mustGet<HTMLElement>('target-swatch');
const sparksEl = mustGet<HTMLElement>('hud-sparks-val');
const livesEl = mustGet<HTMLElement>('hud-lives-val');
const shieldBadgeEl = mustGet<HTMLElement>('hud-shield-badge');
const cubesEl = mustGet<HTMLElement>('hud-cubes-val');
const comboChipEl = mustGet<HTMLElement>('hud-combo-chip');
const comboValEl = mustGet<HTMLElement>('hud-combo-val');
const hiEl = mustGet<HTMLElement>('hud-hi-val');
const calloutEl = mustGet<HTMLDivElement>('callout-banner');

const btnMusic = mustGet<HTMLButtonElement>('btn-music');
const btnMute = mustGet<HTMLButtonElement>('btn-mute');
const btnPause = mustGet<HTMLButtonElement>('btn-pause');
const btnTrap = mustGet<HTMLButtonElement>('btn-trap');
const trapIconEl = mustGet<HTMLElement>('trap-icon');
const trapCountEl = mustGet<HTMLElement>('trap-count');

const dialog = mustGet<HTMLDialogElement>('game-dialog');
const viewMain = mustGet<HTMLDivElement>('view-main');
const viewStages = mustGet<HTMLDivElement>('view-stages');
const viewUpgrades = mustGet<HTMLDivElement>('view-upgrades');

const dialogKicker = mustGet<HTMLParagraphElement>('dialog-kicker');
const dialogTitle = mustGet<HTMLHeadingElement>('dialog-title');
const dialogBody = mustGet<HTMLParagraphElement>('dialog-body');
const dialogStats = mustGet<HTMLDivElement>('dialog-stats');
const statScore = mustGet<HTMLElement>('stat-score');
const statHi = mustGet<HTMLElement>('stat-hi');
const statLvl = mustGet<HTMLElement>('stat-lvl');
const dialogPrimary = mustGet<HTMLButtonElement>('dialog-primary');
const dialogSecondary = mustGet<HTMLButtonElement>('dialog-secondary');
const shopSparksPill = mustGet<HTMLElement>('shop-sparks-pill');

const btnOpenStages = mustGet<HTMLButtonElement>('btn-open-stages');
const btnOpenUpgrades = mustGet<HTMLButtonElement>('btn-open-upgrades');
const btnStagesBack = mustGet<HTMLButtonElement>('btn-stages-back');
const btnUpgradesBack = mustGet<HTMLButtonElement>('btn-upgrades-back');
const stagesSparksEl = mustGet<HTMLElement>('stages-sparks');
const upgradesSparksEl = mustGet<HTMLElement>('upgrades-sparks');
const stagesGridEl = mustGet<HTMLDivElement>('stages-grid');
const trapsListEl = mustGet<HTMLDivElement>('traps-list');
const upgradesListEl = mustGet<HTMLDivElement>('upgrades-list');

if (Capacitor.isNativePlatform()) {
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
}

let calloutTimer = 0;
function showCallout(text: string): void {
  calloutEl.textContent = text;
  calloutEl.classList.add('is-visible');
  window.clearTimeout(calloutTimer);
  calloutTimer = window.setTimeout(() => {
    calloutEl.classList.remove('is-visible');
  }, 1350);
}

let lastDialogPhase: GamePhase | null = null;
let latestSnap: GameSnapshot | null = null;

function setDialogView(which: 'main' | 'stages' | 'upgrades'): void {
  viewMain.hidden = which !== 'main';
  viewStages.hidden = which !== 'stages';
  viewUpgrades.hidden = which !== 'upgrades';
  if (which === 'stages') renderStagesGrid();
  if (which === 'upgrades') renderUpgradesShop();
}

function renderStagesGrid(): void {
  const prog = engine.getProgress();
  stagesSparksEl.textContent = String(prog.sparks);
  stagesGridEl.innerHTML = '';

  for (let i = 0; i < TOTAL_CAMPAIGN_STAGES; i++) {
    const cfg = getStageConfig(i);
    const unlocked = i <= prog.unlockedIndex;
    const stars = prog.starsByStage[cfg.id] || 0;
    const starText = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    const ruleBits: string[] = [];
    if (cfg.targetState === 2) ruleBits.push('2-Hop');
    if (cfg.toggleOnMax) ruleBits.push('Toggle');
    if (cfg.hasMagmaVents) ruleBits.push('Magma');

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'stage-card';
    card.disabled = !unlocked;
    card.innerHTML = `
      <div class="stage-card-top">
        <span>${cfg.id}</span>
        <span class="stage-stars">${unlocked ? starText : '🔒'}</span>
      </div>
      <div class="stage-card-name">${cfg.title}</div>
      <div class="stage-card-meta">${cfg.shapeLabel}${ruleBits.length ? ' · ' + ruleBits.join(' ') : ''}</div>
    `;
    card.addEventListener('click', () => {
      setDialogView('main');
      engine.startNewGame(i);
    });
    stagesGridEl.appendChild(card);
  }
}

function renderUpgradesShop(): void {
  const prog = engine.getProgress();
  upgradesSparksEl.textContent = String(prog.sparks);
  shopSparksPill.textContent = String(prog.sparks);

  trapsListEl.innerHTML = '';
  for (const t of TRAP_DEFS) {
    const unlocked = prog.unlockedTraps.includes(t.id);
    const equipped = prog.equippedTrap === t.id;
    const row = document.createElement('div');
    row.className = 'shop-item';

    const info = document.createElement('div');
    info.className = 'shop-item-info';
    info.innerHTML = `<strong>${t.badge} ${t.name}</strong><span>${t.desc}</span>`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shop-buy-btn${equipped ? ' is-equipped' : ''}`;
    if (equipped) {
      btn.textContent = 'EQUIPPED';
    } else if (unlocked) {
      btn.textContent = 'EQUIP';
    } else {
      btn.textContent = `⚡ ${t.unlockCost}`;
      btn.disabled = prog.sparks < t.unlockCost;
    }
    btn.addEventListener('click', () => {
      if (engine.selectOrUnlockTrap(t.id)) renderUpgradesShop();
    });

    row.append(info, btn);
    trapsListEl.appendChild(row);
  }

  upgradesListEl.innerHTML = '';
  for (const u of UPGRADE_DEFS) {
    const cur = prog.upgrades[u.id] || 0;
    const maxed = cur >= u.maxLevel;
    const cost = getUpgradeCost(u, cur);

    const row = document.createElement('div');
    row.className = 'shop-item';

    const info = document.createElement('div');
    info.className = 'shop-item-info';
    info.innerHTML = `<strong>${u.name} (Lv ${cur}/${u.maxLevel})</strong><span>${u.desc}</span>`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shop-buy-btn${maxed ? ' is-equipped' : ''}`;
    btn.textContent = maxed ? 'MAXED' : `⚡ ${cost}`;
    btn.disabled = maxed || prog.sparks < cost;
    btn.addEventListener('click', () => {
      if (engine.buyUpgrade(u.id)) renderUpgradesShop();
    });

    row.append(info, btn);
    upgradesListEl.appendChild(row);
  }
}

function syncDialog(snap: GameSnapshot): void {
  if (snap.phase === 'title' || snap.phase === 'paused' || snap.phase === 'game_over') {
    if (lastDialogPhase !== snap.phase) {
      lastDialogPhase = snap.phase;
      setDialogView('main');
      if (snap.phase === 'title') {
        dialogKicker.textContent = 'ARCADE CAMPAIGN';
        dialogTitle.textContent = 'Q*BERT REMASTERED';
        dialogBody.textContent =
          'Conquer 20 shaped stages across 5 worlds, deploy leave-behind traps, and upgrade Q*bert with Sparks.';
        dialogStats.hidden = true;
        dialogPrimary.textContent = 'PLAY NOW';
        dialogSecondary.hidden = true;
      } else if (snap.phase === 'paused') {
        dialogKicker.textContent = `STAGE ${snap.stageId} · ${snap.stageTitle.toUpperCase()}`;
        dialogTitle.textContent = 'PAUSED';
        dialogBody.textContent = snap.shapeLabel;
        dialogStats.hidden = false;
        statScore.textContent = snap.score.toLocaleString();
        statHi.textContent = snap.highScore.toLocaleString();
        statLvl.textContent = snap.stageId;
        dialogPrimary.textContent = 'RESUME';
        dialogSecondary.textContent = 'RESTART STAGE';
        dialogSecondary.hidden = false;
      } else {
        dialogKicker.textContent = 'GAME OVER';
        dialogTitle.textContent = '@!#?@!';
        dialogBody.textContent = `Reached Stage ${snap.stageId} (${snap.stageTitle}). Upgrade traps & suit in the shop!`;
        dialogStats.hidden = false;
        statScore.textContent = snap.score.toLocaleString();
        statHi.textContent = snap.highScore.toLocaleString();
        statLvl.textContent = snap.stageId;
        dialogPrimary.textContent = 'RETRY STAGE';
        dialogSecondary.textContent = 'STAGE 1-1';
        dialogSecondary.hidden = false;
      }
      if (!dialog.open) {
        dialog.showModal();
      }
    }
  } else {
    lastDialogPhase = null;
    if (dialog.open) {
      dialog.close();
    }
  }
}

function renderSnapshot(snap: GameSnapshot): void {
  latestSnap = snap;
  scoreEl.textContent = snap.score.toLocaleString();
  levelEl.textContent = snap.stageId;

  const rules: string[] = [];
  if (snap.targetState === 2) rules.push('2x');
  if (snap.toggleOnMax) rules.push('⇄');
  ruleTagEl.hidden = rules.length === 0;
  ruleTagEl.textContent = rules.join(' ');

  swatchEl.style.background = snap.targetCss;
  swatchEl.style.boxShadow = `0 0 10px ${snap.targetCss}`;
  sparksEl.textContent = String(snap.sparks);
  shopSparksPill.textContent = String(snap.sparks);

  livesEl.textContent = snap.lives > 0 ? '●'.repeat(snap.lives) : '—';
  shieldBadgeEl.hidden = !snap.shieldActive;
  cubesEl.textContent = `${snap.cubesDone}/${snap.cubesTotal}`;
  comboChipEl.hidden = snap.combo < 2;
  comboValEl.textContent = `🔥 ${snap.combo}x`;
  hiEl.textContent = snap.highScore.toLocaleString();

  btnMute.textContent = snap.muted ? '🔇' : '🔊';
  btnMusic.classList.toggle('is-off', !snap.musicEnabled);

  const trapBadge = TRAP_DEFS.find((t) => t.id === snap.trapKind)?.badge ?? '⚡';
  trapIconEl.textContent = trapBadge;
  trapCountEl.textContent = `${snap.trapCharges}/${snap.trapMaxCharges}`;
  btnTrap.disabled = snap.phase !== 'playing' || snap.trapCharges <= 0;

  syncDialog(snap);
}

const engine = new QbertEngine(canvas, renderSnapshot, showCallout);

dialogPrimary.addEventListener('click', () => {
  if (lastDialogPhase === 'paused') {
    engine.resume();
  } else if (lastDialogPhase === 'game_over') {
    engine.startNewGame(latestSnap?.stageIndex ?? 0);
  } else {
    engine.startNewGame(0);
  }
});

dialogSecondary.addEventListener('click', () => {
  if (lastDialogPhase === 'paused') {
    engine.startNewGame(latestSnap?.stageIndex ?? 0);
  } else {
    engine.startNewGame(0);
  }
});

btnOpenStages.addEventListener('click', () => setDialogView('stages'));
btnOpenUpgrades.addEventListener('click', () => setDialogView('upgrades'));
btnStagesBack.addEventListener('click', () => setDialogView('main'));
btnUpgradesBack.addEventListener('click', () => setDialogView('main'));

dialog.addEventListener('cancel', (e) => {
  if (lastDialogPhase === 'title' || lastDialogPhase === 'game_over') {
    e.preventDefault();
    setDialogView('main');
  } else if (lastDialogPhase === 'paused') {
    e.preventDefault();
    engine.resume();
  }
});

btnMute.addEventListener('click', () => engine.toggleMute());
btnMusic.addEventListener('click', () => engine.toggleMusic());
btnPause.addEventListener('click', () => {
  if (lastDialogPhase === 'paused') engine.resume();
  else engine.pause();
});
btnTrap.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  engine.deployTrap();
});

document.querySelectorAll<HTMLButtonElement>('.pad-btn[data-dir]').forEach((btn) => {
  const dir = btn.dataset.dir as Direction;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.classList.add('is-pressed');
    engine.queueDirection(dir);
  });
  const release = (): void => btn.classList.remove('is-pressed');
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('pointerleave', release);
});

let pointerState: { id: number; x: number; y: number; swiped: boolean } | null = null;
const SWIPE_THRESHOLD_PX = 28;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  pointerState = { id: e.pointerId, x: e.clientX, y: e.clientY, swiped: false };
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointerState || e.pointerId !== pointerState.id || pointerState.swiped) return;
  const dx = e.clientX - pointerState.x;
  const dy = e.clientY - pointerState.y;
  if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) return;

  let dir: Direction;
  if (dx < 0 && dy < 0) dir = 'UL';
  else if (dx >= 0 && dy < 0) dir = 'UR';
  else if (dx < 0 && dy >= 0) dir = 'DL';
  else dir = 'DR';

  engine.queueDirection(dir);
  pointerState.swiped = true;
});

canvas.addEventListener('pointerup', (e) => {
  if (!pointerState || e.pointerId !== pointerState.id) return;
  if (!pointerState.swiped) {
    engine.tapAtClientPoint(e.clientX, e.clientY);
  }
  pointerState = null;
});

canvas.addEventListener('pointercancel', (e) => {
  if (pointerState && e.pointerId === pointerState.id) {
    pointerState = null;
  }
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();
  if (key === 'arrowup' || key === 'q' || key === 'w') {
    e.preventDefault();
    engine.queueDirection('UL');
  } else if (key === 'arrowright' || key === 'e' || key === 'd') {
    e.preventDefault();
    engine.queueDirection('UR');
  } else if (key === 'arrowleft' || key === 'z' || key === 'a') {
    e.preventDefault();
    engine.queueDirection('DL');
  } else if (key === 'arrowdown' || key === 'c' || key === 's') {
    e.preventDefault();
    engine.queueDirection('DR');
  } else if (key === ' ' || key === 't') {
    e.preventDefault();
    engine.deployTrap();
  } else if (key === 'p' || key === 'escape') {
    if (lastDialogPhase === 'paused') engine.resume();
    else engine.pause();
  }
});

engine
  .init((ratio, label) => {
    loadingBar.style.width = `${Math.round(ratio * 100)}%`;
    loadingText.textContent = label;
  })
  .then(() => {
    loadingOverlay.classList.add('is-hidden');
    window.setTimeout(() => {
      loadingOverlay.style.display = 'none';
    }, 380);
  })
  .catch((err) => {
    console.error('Failed to initialize Q*bert engine:', err);
    loadingText.textContent = 'Could not load 3D scene. Please reload.';
  });
