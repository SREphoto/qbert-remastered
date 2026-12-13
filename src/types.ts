export type Direction = 'UL' | 'UR' | 'DL' | 'DR';

export type GamePhase =
  | 'loading'
  | 'title'
  | 'playing'
  | 'dying'
  | 'riding_disc'
  | 'level_clear'
  | 'paused'
  | 'game_over';

export type EnemyKind = 'coily_egg' | 'coily_snake' | 'red_ball' | 'green_ball' | 'slick';

export type ArenaShape =
  | 'mini_pyramid'
  | 'classic_pyramid'
  | 'hollow_crater'
  | 'diamond'
  | 'twin_peaks'
  | 'grand_fortress';

export type TrapKind = 'shock_mine' | 'cryo_snare' | 'decoy';

export type CubeHazardKind = 'none' | 'slime' | 'magma_vent';

export type UpgradeId =
  | 'hop_speed'
  | 'trap_stock'
  | 'cryo_core'
  | 'shield'
  | 'extra_life'
  | 'spark_magnet';

export interface LevelPalette {
  idleTop: number;
  idleGlow: number;
  midTop: number;
  midGlow: number;
  targetTop: number;
  targetGlow: number;
  targetCss: string;
}

export interface WorldTheme {
  name: string;
  lavaHex: number;
  fogHex: number;
  rimHex: number;
  palette: LevelPalette;
}

export interface CubeCellDef {
  row: number;
  col: number;
  magmaCapable?: boolean;
}

export interface DiscDef {
  side: 'left' | 'right' | 'top_left' | 'top_right';
  row: number;
  col: number;
  dx: number;
  dz: number;
  entryDir: Direction;
}

export interface StageConfig {
  id: string;
  index: number;
  world: number;
  round: number;
  title: string;
  shape: ArenaShape;
  shapeLabel: string;
  cells: CubeCellDef[];
  discs: DiscDef[];
  startCell: { row: number; col: number };
  spawnCells: Array<{ row: number; col: number }>;
  targetState: 1 | 2;
  toggleOnMax: boolean;
  enemyInterval: number;
  maxEnemies: number;
  coilySpeed: number;
  ballSpeed: number;
  hasSlick: boolean;
  hasMagmaVents: boolean;
  theme: WorldTheme;
}

export interface ProgressState {
  sparks: number;
  highScore: number;
  unlockedIndex: number;
  starsByStage: Record<string, number>;
  upgrades: Record<UpgradeId, number>;
  unlockedTraps: TrapKind[];
  equippedTrap: TrapKind;
  musicEnabled: boolean;
}

export interface PlayerStats {
  hopDuration: number;
  trapMaxCharges: number;
  freezeDuration: number;
  hasShield: boolean;
  startingLives: number;
  sparkMultiplier: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  score: number;
  highScore: number;
  stageIndex: number;
  stageId: string;
  stageTitle: string;
  shapeLabel: string;
  targetState: 1 | 2;
  toggleOnMax: boolean;
  lives: number;
  shieldActive: boolean;
  cubesDone: number;
  cubesTotal: number;
  combo: number;
  sparks: number;
  lastSparksEarned: number;
  lastStarsEarned: number;
  trapKind: TrapKind;
  trapCharges: number;
  trapMaxCharges: number;
  targetCss: string;
  muted: boolean;
  musicEnabled: boolean;
}
