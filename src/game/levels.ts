import type { ArenaShape, CubeCellDef, DiscDef, StageConfig, WorldTheme } from '../types';

const WORLD_THEMES: WorldTheme[] = [
  {
    name: 'Lava Foundry',
    lavaHex: 0xff4c1a,
    fogHex: 0x0b0714,
    rimHex: 0x4fc3ff,
    palette: {
      idleTop: 0x2f3b69,
      idleGlow: 0x162447,
      midTop: 0x99582a,
      midGlow: 0xff8c1a,
      targetTop: 0x2cf6ff,
      targetGlow: 0x00d9ff,
      targetCss: '#2cf6ff',
    },
  },
  {
    name: 'Neon Prism',
    lavaHex: 0xc82bff,
    fogHex: 0x11061c,
    rimHex: 0xff4fd8,
    palette: {
      idleTop: 0x3b2d54,
      idleGlow: 0x201338,
      midTop: 0x9b3078,
      midGlow: 0xff2a85,
      targetTop: 0xffc83d,
      targetGlow: 0xff9100,
      targetCss: '#ffc83d',
    },
  },
  {
    name: 'Voltage Grid',
    lavaHex: 0x00d98b,
    fogHex: 0x041411,
    rimHex: 0x52ffb8,
    palette: {
      idleTop: 0x1e3c40,
      idleGlow: 0x0b2226,
      midTop: 0x2f7d69,
      midGlow: 0x00c896,
      targetTop: 0x9eff47,
      targetGlow: 0x62ff00,
      targetCss: '#9eff47',
    },
  },
  {
    name: 'Magma Citadel',
    lavaHex: 0xff2b4e,
    fogHex: 0x17060b,
    rimHex: 0xff7b1c,
    palette: {
      idleTop: 0x47232c,
      idleGlow: 0x260c13,
      midTop: 0xb33939,
      midGlow: 0xff5252,
      targetTop: 0xffe66d,
      targetGlow: 0xffb703,
      targetCss: '#ffe66d',
    },
  },
  {
    name: 'Apex Reactor',
    lavaHex: 0x38b6ff,
    fogHex: 0x060b1c,
    rimHex: 0xa66cff,
    palette: {
      idleTop: 0x242c54,
      idleGlow: 0x111636,
      midTop: 0x7a3eb1,
      midGlow: 0xc84bff,
      targetTop: 0x64dfdf,
      targetGlow: 0x00f5d4,
      targetCss: '#64dfdf',
    },
  },
];

function buildTriangle(rows: number, magmaMode = false): CubeCellDef[] {
  const cells: CubeCellDef[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col <= row; col++) {
      cells.push({
        row,
        col,
        magmaCapable: magmaMode && row >= 2 && row < rows - 1 && (row + col) % 2 === 0,
      });
    }
  }
  return cells;
}

function buildHollowCrater(magmaMode = false): CubeCellDef[] {
  const skipped = new Set(['3,1', '3,2', '4,2']);
  const cells: CubeCellDef[] = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col <= row; col++) {
      if (skipped.has(`${row},${col}`)) continue;
      cells.push({
        row,
        col,
        magmaCapable: magmaMode && (row === 2 || row === 5) && col % 2 === 0,
      });
    }
  }
  return cells;
}

function buildDiamond(size = 5, magmaMode = false): CubeCellDef[] {
  const cells: CubeCellDef[] = [];
  for (let u = 0; u < size; u++) {
    for (let v = 0; v < size; v++) {
      const row = u + v;
      const col = v;
      cells.push({
        row,
        col,
        magmaCapable: magmaMode && u >= 1 && u <= size - 2 && v >= 1 && v <= size - 2 && (u + v) % 2 === 1,
      });
    }
  }
  return cells;
}

function buildTwinPeaks(magmaMode = false): CubeCellDef[] {
  const map = new Map<string, CubeCellDef>();
  const add = (u: number, v: number, magma = false) => {
    const row = u + v;
    const col = v;
    map.set(`${row},${col}`, { row, col, magmaCapable: magma });
  };
  // Left peak (u=0..3, v=3..6-u)
  for (let u = 0; u <= 3; u++) {
    for (let v = 3; v <= 6 - u; v++) {
      add(u, v, magmaMode && u === 2 && v === 4);
    }
  }
  // Right peak (v=0..3, u=3..6-v)
  for (let v = 0; v <= 3; v++) {
    for (let u = 3; u <= 6 - v; u++) {
      add(u, v, magmaMode && u === 4 && v === 2);
    }
  }
  // Upper saddle bridge connecting the two peaks
  add(2, 2, magmaMode);
  return Array.from(map.values());
}

function shapeBlueprint(
  shape: ArenaShape,
  world: number,
  hasMagma: boolean,
): {
  shapeLabel: string;
  cells: CubeCellDef[];
  discs: DiscDef[];
  startCell: { row: number; col: number };
  spawnCells: Array<{ row: number; col: number }>;
} {
  switch (shape) {
    case 'mini_pyramid':
      return {
        shapeLabel: '5-ROW SPIRE · 15',
        cells: buildTriangle(5, hasMagma),
        discs: [
          { side: 'left', row: 3, col: 3, dx: -1.0, dz: 0, entryDir: 'UL' },
          { side: 'right', row: 3, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
        ],
        startCell: { row: 0, col: 0 },
        spawnCells: [
          { row: 1, col: 0 },
          { row: 1, col: 1 },
        ],
      };

    case 'classic_pyramid':
      return {
        shapeLabel: '7-ROW PYRAMID · 28',
        cells: buildTriangle(7, hasMagma),
        discs: [
          { side: 'left', row: 4, col: 4, dx: -1.0, dz: 0, entryDir: 'UL' },
          { side: 'right', row: 4, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
        ],
        startCell: { row: 0, col: 0 },
        spawnCells: [
          { row: 1, col: 0 },
          { row: 1, col: 1 },
        ],
      };

    case 'hollow_crater':
      return {
        shapeLabel: 'CRATER RING · 25',
        cells: buildHollowCrater(hasMagma),
        discs: [
          { side: 'left', row: 4, col: 4, dx: -1.0, dz: 0, entryDir: 'UL' },
          { side: 'right', row: 4, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
        ],
        startCell: { row: 0, col: 0 },
        spawnCells: [
          { row: 1, col: 0 },
          { row: 1, col: 1 },
        ],
      };

    case 'diamond': {
      const discs: DiscDef[] = [
        { side: 'left', row: 2, col: 2, dx: -1.0, dz: 0, entryDir: 'UL' },
        { side: 'right', row: 2, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
      ];
      if (world >= 4) {
        discs.push(
          { side: 'top_left', row: 6, col: 4, dx: 0, dz: 1.0, entryDir: 'DL' },
          { side: 'top_right', row: 6, col: 2, dx: 1.0, dz: 0, entryDir: 'DR' },
        );
      }
      return {
        shapeLabel: 'DIAMOND GRID · 25',
        cells: buildDiamond(5, hasMagma),
        discs,
        startCell: { row: 0, col: 0 },
        spawnCells: [
          { row: 1, col: 0 },
          { row: 1, col: 1 },
        ],
      };
    }

    case 'twin_peaks':
      return {
        shapeLabel: 'TWIN PEAKS · 20',
        cells: buildTwinPeaks(hasMagma),
        discs: [
          { side: 'left', row: 4, col: 4, dx: -1.0, dz: 0, entryDir: 'UL' },
          { side: 'right', row: 4, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
        ],
        startCell: { row: 3, col: 3 },
        spawnCells: [
          { row: 4, col: 1 },
          { row: 4, col: 3 },
        ],
      };

    case 'grand_fortress': {
      const discs: DiscDef[] = [
        { side: 'left', row: 4, col: 4, dx: -1.0, dz: 0, entryDir: 'UL' },
        { side: 'right', row: 4, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
        { side: 'top_left', row: 6, col: 6, dx: -1.0, dz: 0, entryDir: 'UL' },
        { side: 'top_right', row: 6, col: 0, dx: 0, dz: -1.0, entryDir: 'UR' },
      ];
      return {
        shapeLabel: '8-ROW FORTRESS · 36',
        cells: buildTriangle(8, hasMagma),
        discs,
        startCell: { row: 0, col: 0 },
        spawnCells: [
          { row: 1, col: 0 },
          { row: 1, col: 1 },
        ],
      };
    }
  }
}

interface StageSpec {
  title: string;
  shape: ArenaShape;
  targetState: 1 | 2;
  toggleOnMax: boolean;
  hasSlick: boolean;
  hasMagmaVents: boolean;
}

const CAMPAIGN_SPECS: StageSpec[] = [
  // World 1: Lava Foundry (1-hop, learn shapes)
  { title: 'Starter Spire', shape: 'mini_pyramid', targetState: 1, toggleOnMax: false, hasSlick: false, hasMagmaVents: false },
  { title: 'Classic Pyramid', shape: 'classic_pyramid', targetState: 1, toggleOnMax: false, hasSlick: false, hasMagmaVents: false },
  { title: 'Crater Rim', shape: 'hollow_crater', targetState: 1, toggleOnMax: false, hasSlick: false, hasMagmaVents: false },
  { title: 'Twin Bridges', shape: 'twin_peaks', targetState: 1, toggleOnMax: false, hasSlick: true, hasMagmaVents: false },

  // World 2: Neon Prism (2-hop levels — jump twice!)
  { title: 'Double Charge', shape: 'mini_pyramid', targetState: 2, toggleOnMax: false, hasSlick: false, hasMagmaVents: false },
  { title: 'Prism Diamond', shape: 'diamond', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: false },
  { title: 'Double Pyramid', shape: 'classic_pyramid', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: false },
  { title: 'Neon Crater', shape: 'hollow_crater', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: false },

  // World 3: Voltage Grid (Toggle flip rules + Fortress)
  { title: 'Voltage Diamond', shape: 'diamond', targetState: 1, toggleOnMax: true, hasSlick: true, hasMagmaVents: false },
  { title: 'Switchback Peaks', shape: 'twin_peaks', targetState: 1, toggleOnMax: true, hasSlick: true, hasMagmaVents: false },
  { title: 'Polarity Ring', shape: 'hollow_crater', targetState: 1, toggleOnMax: true, hasSlick: true, hasMagmaVents: false },
  { title: 'Grand Fortress', shape: 'grand_fortress', targetState: 1, toggleOnMax: true, hasSlick: true, hasMagmaVents: false },

  // World 4: Magma Citadel (2-hop + Magma Vent Traps)
  { title: 'Molten Spire', shape: 'mini_pyramid', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: true },
  { title: 'Lava Crater', shape: 'hollow_crater', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: true },
  { title: 'Blazing Peaks', shape: 'twin_peaks', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: true },
  { title: 'Magma Fortress', shape: 'grand_fortress', targetState: 2, toggleOnMax: false, hasSlick: true, hasMagmaVents: true },

  // World 5: Apex Reactor (2-hop + Toggle + Magma Vents!)
  { title: 'Reactor Diamond', shape: 'diamond', targetState: 2, toggleOnMax: true, hasSlick: true, hasMagmaVents: true },
  { title: 'Reactor Crater', shape: 'hollow_crater', targetState: 2, toggleOnMax: true, hasSlick: true, hasMagmaVents: true },
  { title: 'Reactor Peaks', shape: 'twin_peaks', targetState: 2, toggleOnMax: true, hasSlick: true, hasMagmaVents: true },
  { title: 'Omega Fortress', shape: 'grand_fortress', targetState: 2, toggleOnMax: true, hasSlick: true, hasMagmaVents: true },
];

export const TOTAL_CAMPAIGN_STAGES = CAMPAIGN_SPECS.length;

export function getStageConfig(stageIndex: number): StageConfig {
  const safeIdx = Math.max(0, stageIndex);
  const world = Math.floor(safeIdx / 4) + 1;
  const round = (safeIdx % 4) + 1;
  const theme = WORLD_THEMES[(world - 1) % WORLD_THEMES.length];

  const spec =
    safeIdx < CAMPAIGN_SPECS.length
      ? CAMPAIGN_SPECS[safeIdx]
      : {
          ...CAMPAIGN_SPECS[(safeIdx % 12) + 8],
          title: `Endless ${world}-${round}`,
        };

  const bp = shapeBlueprint(spec.shape, world, spec.hasMagmaVents);
  const difficulty = Math.min(1.9, 1 + safeIdx * 0.045);

  return {
    id: `${world}-${round}`,
    index: safeIdx,
    world,
    round,
    title: spec.title,
    shape: spec.shape,
    shapeLabel: bp.shapeLabel,
    cells: bp.cells,
    discs: bp.discs,
    startCell: bp.startCell,
    spawnCells: bp.spawnCells,
    targetState: spec.targetState,
    toggleOnMax: spec.toggleOnMax,
    enemyInterval: Math.max(1.75, 4.1 - safeIdx * 0.11),
    maxEnemies: Math.min(5, 2 + Math.floor((safeIdx + 2) / 4)),
    coilySpeed: Math.max(0.28, 0.56 / Math.min(1.65, 1 + safeIdx * 0.03)),
    ballSpeed: Math.max(0.32, 0.66 / difficulty),
    hasSlick: spec.hasSlick,
    hasMagmaVents: spec.hasMagmaVents,
    theme,
  };
}
