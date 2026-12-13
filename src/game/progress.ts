import type { PlayerStats, ProgressState, TrapKind, UpgradeId } from '../types';

const SAVE_KEY = 'qbert_remastered_save_v2';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export interface TrapDef {
  id: TrapKind;
  name: string;
  desc: string;
  unlockCost: number;
  badge: string;
}

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    id: 'hop_speed',
    name: 'Spring Boots',
    desc: 'Faster cube-to-cube hop velocity',
    maxLevel: 3,
    baseCost: 40,
    costStep: 45,
  },
  {
    id: 'trap_stock',
    name: 'Trap Belt',
    desc: '+1 leave-behind trap charge per stage',
    maxLevel: 3,
    baseCost: 50,
    costStep: 55,
  },
  {
    id: 'cryo_core',
    name: 'Cryo Core',
    desc: 'Longer Freeze Ball & Frost Snare duration',
    maxLevel: 3,
    baseCost: 45,
    costStep: 50,
  },
  {
    id: 'shield',
    name: 'Energy Shield',
    desc: 'Absorbs 1 lethal hit per stage (+grace)',
    maxLevel: 2,
    baseCost: 75,
    costStep: 90,
  },
  {
    id: 'extra_life',
    name: '1-UP Capacitor',
    desc: '+1 starting life on new runs',
    maxLevel: 2,
    baseCost: 85,
    costStep: 110,
  },
  {
    id: 'spark_magnet',
    name: 'Spark Magnet',
    desc: '+25% Sparks earned per tier',
    maxLevel: 3,
    baseCost: 55,
    costStep: 65,
  },
];

export const TRAP_DEFS: TrapDef[] = [
  {
    id: 'shock_mine',
    name: 'Shock Mine',
    desc: 'Vaporizes the next enemy that steps on it (+250 pts)',
    unlockCost: 0,
    badge: '⚡',
  },
  {
    id: 'cryo_snare',
    name: 'Cryo Snare',
    desc: 'Freezes any enemy stepping on it for 4+ seconds',
    unlockCost: 60,
    badge: '❄️',
  },
  {
    id: 'decoy',
    name: 'Holo Decoy',
    desc: 'Lures Coily away from you for 5 seconds',
    unlockCost: 90,
    badge: '👾',
  },
];

function defaultProgress(): ProgressState {
  let legacyHi = 0;
  try {
    legacyHi = Number(localStorage.getItem('qbert_remastered_hi_v1') || '0') || 0;
  } catch {
    // ignore
  }
  return {
    sparks: 30,
    highScore: legacyHi,
    unlockedIndex: 0,
    starsByStage: {},
    upgrades: {
      hop_speed: 0,
      trap_stock: 0,
      cryo_core: 0,
      shield: 0,
      extra_life: 0,
      spark_magnet: 0,
    },
    unlockedTraps: ['shock_mine'],
    equippedTrap: 'shock_mine',
    musicEnabled: true,
  };
}

export function loadProgress(): ProgressState {
  const base = defaultProgress();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ProgressState>;
    return {
      ...base,
      ...parsed,
      upgrades: { ...base.upgrades, ...(parsed.upgrades || {}) },
      starsByStage: { ...(parsed.starsByStage || {}) },
      unlockedTraps: Array.isArray(parsed.unlockedTraps) && parsed.unlockedTraps.length > 0
        ? parsed.unlockedTraps
        : ['shock_mine'],
    };
  } catch {
    return base;
  }
}

export function saveProgress(state: ProgressState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getUpgradeCost(def: UpgradeDef, currentLevel: number): number {
  return def.baseCost + currentLevel * def.costStep;
}

export function getPlayerStats(p: ProgressState): PlayerStats {
  const hopLv = p.upgrades.hop_speed || 0;
  const trapLv = p.upgrades.trap_stock || 0;
  const cryoLv = p.upgrades.cryo_core || 0;
  const shieldLv = p.upgrades.shield || 0;
  const lifeLv = p.upgrades.extra_life || 0;
  const magLv = p.upgrades.spark_magnet || 0;

  return {
    hopDuration: Math.max(0.15, 0.21 - hopLv * 0.018),
    trapMaxCharges: 2 + trapLv,
    freezeDuration: 4.5 + cryoLv * 1.4,
    hasShield: shieldLv > 0,
    startingLives: 3 + lifeLv,
    sparkMultiplier: 1 + magLv * 0.25,
  };
}
