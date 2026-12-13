import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { sfx } from '../audio/sfx';
import type {
  Direction,
  EnemyKind,
  GamePhase,
  GameSnapshot,
  ProgressState,
  StageConfig,
  TrapKind,
} from '../types';
import { getStageConfig } from './levels';
import {
  getPlayerStats,
  getUpgradeCost,
  loadProgress,
  saveProgress,
  TRAP_DEFS,
  UPGRADE_DEFS,
} from './progress';
import { createSlimeMesh, createTrapMesh } from './effects';
import { buildSceneRig, gridKey, type DiscSlot, type PyramidCube, type SceneRig } from './sceneRig';

interface HopMotion {
  from: THREE.Vector3;
  to: THREE.Vector3;
  progress: number;
  duration: number;
  arcHeight: number;
  targetRow: number;
  targetCol: number;
  offEdge: boolean;
  disc: DiscSlot | null;
}

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  row: number;
  col: number;
  mesh: THREE.Object3D;
  hop: {
    from: THREE.Vector3;
    to: THREE.Vector3;
    progress: number;
    duration: number;
    nextRow: number;
    nextCol: number;
    fallingOff: boolean;
  } | null;
  waitTimer: number;
  stepInterval: number;
  spawning?: boolean;
  dead?: boolean;
}

interface DeployedTrap {
  id: number;
  kind: TrapKind;
  row: number;
  col: number;
  mesh: THREE.Group;
  ttl: number;
}

function stepCoords(row: number, col: number, dir: Direction): { row: number; col: number } {
  switch (dir) {
    case 'UL':
      return { row: row - 1, col };
    case 'UR':
      return { row: row - 1, col: col - 1 };
    case 'DL':
      return { row: row + 1, col: col + 1 };
    case 'DR':
      return { row: row + 1, col };
  }
}

function yawForDirection(dir: Direction): number {
  switch (dir) {
    case 'DR':
      return 0;
    case 'DL':
      return -Math.PI / 2;
    case 'UL':
      return Math.PI;
    case 'UR':
      return Math.PI / 2;
  }
}

export class QbertEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private rig!: SceneRig;

  private progress: ProgressState = loadProgress();
  private phase: GamePhase = 'loading';
  private score = 0;
  private nextExtraLifeScore = 8000;
  private stageIndex = 0;
  private stageCfg: StageConfig = getStageConfig(0);
  private lives = 3;
  private livesLostInStage = 0;
  private shieldActive = false;

  private qRow = 0;
  private qCol = 0;
  private qYaw = 0;
  private qHop: HopMotion | null = null;
  private bufferedDir: Direction | null = null;
  private autoPath: Direction[] = [];
  private raycaster = new THREE.Raycaster();
  private ndcPointer = new THREE.Vector2();
  private squashTimer = 0;
  private invulnTimer = 0;
  private slimeSlowTimer = 0;

  private combo = 0;
  private comboTimer = 0;
  private trapCharges = 2;
  private traps: DeployedTrap[] = [];
  private nextTrapId = 1;
  private lastSparksEarned = 0;
  private lastStarsEarned = 0;

  private baseCamPos = new THREE.Vector3(9.8, 6.9, 8.8);
  private camTarget = new THREE.Vector3(1.9, 0.25, 0.9);
  private desiredCamTarget = new THREE.Vector3(1.9, 0.25, 0.9);

  private discRide: {
    disc: DiscSlot;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    progress: number;
    duration: number;
  } | null = null;

  private fallState: {
    vel: THREE.Vector3;
    timer: number;
    reason: 'fall' | 'hit';
  } | null = null;

  private enemies: EnemyEntity[] = [];
  private nextEnemyId = 1;
  private spawnTimer = 1.6;
  private coilyActive = false;
  private freezeTimer = 0;
  private levelClearTimer = 0;

  private elapsed = 0;
  private lastTime = 0;
  private rafId = 0;
  private cameraShake = 0;
  private boardAlert = '';
  private boardAlertTimer = 0;

  private onSnapshot: (snap: GameSnapshot) => void;
  private onCallout: (text: string) => void;

  private ballGeo = new THREE.SphereGeometry(0.24, 18, 16);
  private redBallMat = new THREE.MeshStandardMaterial({
    color: 0xff2b4e,
    emissive: 0xcc0028,
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.15,
  });
  private greenBallMat = new THREE.MeshStandardMaterial({
    color: 0x35ff8a,
    emissive: 0x00c853,
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.15,
  });
  private slickMat = new THREE.MeshStandardMaterial({
    color: 0xa7ff2b,
    emissive: 0x55cc00,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.2,
  });

  constructor(
    canvas: HTMLCanvasElement,
    onSnapshot: (snap: GameSnapshot) => void,
    onCallout: (text: string) => void,
  ) {
    this.canvas = canvas;
    this.onSnapshot = onSnapshot;
    this.onCallout = onCallout;
    sfx.musicEnabled = this.progress.musicEnabled;

    const isMobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 90);
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
  }

  public async init(onProgress: (ratio: number, label: string) => void): Promise<void> {
    this.rig = await buildSceneRig(onProgress);
    this.loadStage(0);
    this.phase = 'title';
    this.emitSnapshot();
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    sfx.setMusicState(false);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  public getProgress(): ProgressState {
    return this.progress;
  }

  private handleResize = (): void => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);

    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;

    const radiusScale = this.rig ? this.rig.arenaRadius / 4.5 : 1;
    const cy = this.rig ? this.rig.arenaCenterY : 0;

    if (aspect < 0.85) {
      const distFactor = Math.min(1.62, 0.96 / Math.max(0.42, aspect)) * Math.max(0.92, radiusScale);
      this.camera.fov = 50;
      this.baseCamPos.set(2.0 + 7.4 * distFactor, 6.4 + 1.6 * distFactor, 1.0 + 7.4 * distFactor);
      this.desiredCamTarget.set(1.85, cy - 0.35, 0.85);
    } else {
      const rScale = Math.max(0.92, radiusScale);
      this.camera.fov = 44;
      this.baseCamPos.set(2.0 + 7.8 * rScale, 6.8 * rScale, 1.0 + 7.8 * rScale);
      this.desiredCamTarget.set(1.9, cy + 0.2, 0.9);
    }

    this.camera.position.copy(this.baseCamPos);
    this.camTarget.copy(this.desiredCamTarget);
    this.camera.lookAt(this.camTarget);
    this.camera.updateProjectionMatrix();
  };

  public startNewGame(stageIndex = 0): void {
    sfx.unlock();
    const stats = getPlayerStats(this.progress);
    this.score = 0;
    this.lives = stats.startingLives;
    this.nextExtraLifeScore = 8000;
    this.loadStage(stageIndex);
    this.phase = 'playing';
    sfx.setMusicState(true, false);
    this.onCallout(`${this.stageCfg.id} · ${this.stageCfg.title.toUpperCase()}`);
    this.emitSnapshot();
  }

  public advanceNextStage(): void {
    sfx.unlock();
    this.loadStage(this.stageIndex + 1);
    this.phase = 'playing';
    sfx.setMusicState(true, false);
    this.onCallout(`${this.stageCfg.id} · ${this.stageCfg.title.toUpperCase()}`);
    this.emitSnapshot();
  }

  public pause(): void {
    if (this.phase === 'playing' || this.phase === 'riding_disc') {
      this.phase = 'paused';
      sfx.setMusicState(false);
      this.emitSnapshot();
    }
  }

  public resume(): void {
    if (this.phase === 'paused') {
      sfx.unlock();
      this.phase = this.discRide ? 'riding_disc' : 'playing';
      sfx.setMusicState(true, this.coilyActive);
      this.emitSnapshot();
    }
  }

  public toggleMute(): void {
    sfx.muted = !sfx.muted;
    sfx.setMusicState(this.phase === 'playing' || this.phase === 'riding_disc', this.coilyActive);
    this.emitSnapshot();
  }

  public toggleMusic(): void {
    this.progress.musicEnabled = !this.progress.musicEnabled;
    sfx.musicEnabled = this.progress.musicEnabled;
    saveProgress(this.progress);
    sfx.setMusicState(this.phase === 'playing' || this.phase === 'riding_disc', this.coilyActive);
    this.emitSnapshot();
  }

  public buyUpgrade(id: keyof ProgressState['upgrades']): boolean {
    const def = UPGRADE_DEFS.find((u) => u.id === id);
    if (!def) return false;
    const cur = this.progress.upgrades[id] || 0;
    if (cur >= def.maxLevel) return false;
    const cost = getUpgradeCost(def, cur);
    if (this.progress.sparks < cost) return false;

    this.progress.sparks -= cost;
    this.progress.upgrades[id] = cur + 1;
    saveProgress(this.progress);
    sfx.playFlip(true, 4);
    this.emitSnapshot();
    return true;
  }

  public selectOrUnlockTrap(kind: TrapKind): boolean {
    if (this.progress.unlockedTraps.includes(kind)) {
      this.progress.equippedTrap = kind;
      saveProgress(this.progress);
      this.emitSnapshot();
      return true;
    }
    const def = TRAP_DEFS.find((t) => t.id === kind);
    if (!def || this.progress.sparks < def.unlockCost) return false;
    this.progress.sparks -= def.unlockCost;
    this.progress.unlockedTraps.push(kind);
    this.progress.equippedTrap = kind;
    saveProgress(this.progress);
    sfx.playExtraLife();
    this.emitSnapshot();
    return true;
  }

  public deployTrap(): boolean {
    sfx.unlock();
    if (this.phase !== 'playing' || this.trapCharges <= 0) return false;
    // Prevent stacking duplicate traps on same cube
    if (this.traps.some((t) => t.row === this.qRow && t.col === this.qCol)) {
      this.onCallout('TRAP ALREADY SET');
      return false;
    }

    const cube = this.rig.cubeMap.get(gridKey(this.qRow, this.qCol));
    if (!cube) return false;

    const kind = this.progress.equippedTrap;
    const mesh = createTrapMesh(kind);
    mesh.position.set(cube.x, cube.y + 1.01, cube.z);
    this.rig.scene.add(mesh);

    this.traps.push({
      id: this.nextTrapId++,
      kind,
      row: this.qRow,
      col: this.qCol,
      mesh,
      ttl: kind === 'decoy' ? 6.0 : 18.0,
    });
    this.trapCharges -= 1;
    sfx.playTrapPlace();
    this.rig.effects.spawnShockwave(new THREE.Vector3(cube.x, cube.y + 1.0, cube.z), 0xffc83d, 1.4);
    this.hapticImpact(ImpactStyle.Medium);

    const label = kind === 'shock_mine' ? 'SHOCK MINE SET!' : kind === 'cryo_snare' ? 'CRYO SNARE SET!' : 'DECOY DEPLOYED!';
    this.onCallout(label);
    this.emitSnapshot();
    return true;
  }

  public queueDirection(dir: Direction): void {
    sfx.unlock();
    if (this.phase !== 'playing') return;
    this.autoPath = [];
    this.rig.targetMarker.visible = false;
    if (!this.qHop) {
      this.beginHop(dir);
    } else if (this.qHop.progress >= 0.42) {
      this.bufferedDir = dir;
    }
  }

  public tapAtClientPoint(clientX: number, clientY: number): boolean {
    sfx.unlock();
    if (this.phase !== 'playing') return false;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    this.ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndcPointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.rig.pickTargets, false);
    if (hits.length === 0) return false;

    const hitData = hits[0].object.userData as
      | { pickKind: 'cube'; row: number; col: number }
      | { pickKind: 'disc'; side: DiscSlot['side'] };

    const startRow = this.qHop && !this.qHop.offEdge && !this.qHop.disc ? this.qHop.targetRow : this.qRow;
    const startCol = this.qHop && !this.qHop.offEdge && !this.qHop.disc ? this.qHop.targetCol : this.qCol;

    if (hitData.pickKind === 'disc') {
      const disc = this.rig.discs.find((d) => d.side === hitData.side && d.active);
      if (!disc) return false;
      const path = this.findPathTo(startRow, startCol, disc.row, disc.col);
      if (!path) return false;
      path.push(disc.entryDir);
      this.applyAutoPath(path, disc.row, disc.col, false);
      return true;
    }

    if (hitData.pickKind === 'cube') {
      if (hitData.row === startRow && hitData.col === startCol) {
        this.autoPath = [];
        this.rig.targetMarker.visible = false;
        return true;
      }
      const path = this.findPathTo(startRow, startCol, hitData.row, hitData.col);
      if (!path || path.length === 0) return false;
      this.applyAutoPath(path, hitData.row, hitData.col, true);
      return true;
    }

    return false;
  }

  private applyAutoPath(path: Direction[], destRow: number, destCol: number, showMarker: boolean): void {
    this.bufferedDir = null;
    if (showMarker) {
      const dest = this.rig.gridToWorld(destRow, destCol);
      this.rig.targetMarker.position.set(dest.x, dest.y + 1.02, dest.z);
      this.rig.targetMarker.visible = true;
    } else {
      this.rig.targetMarker.visible = false;
    }

    if (!this.qHop) {
      const first = path.shift()!;
      this.autoPath = path;
      this.beginHop(first);
    } else {
      this.autoPath = path;
    }
  }

  private findPathTo(startRow: number, startCol: number, destRow: number, destCol: number): Direction[] | null {
    if (!this.rig.cubeMap.has(gridKey(startRow, startCol)) || !this.rig.cubeMap.has(gridKey(destRow, destCol))) {
      return null;
    }
    if (startRow === destRow && startCol === destCol) return [];

    const dangerCells = new Set<string>();
    for (const e of this.enemies) {
      if (e.dead || e.kind === 'green_ball' || e.kind === 'slick') continue;
      dangerCells.add(gridKey(e.row, e.col));
      if (e.hop && !e.hop.fallingOff) dangerCells.add(gridKey(e.hop.nextRow, e.hop.nextCol));
    }

    const dirs: Direction[] = ['UL', 'UR', 'DL', 'DR'];
    const bestCost = new Map<string, number>();
    const parent = new Map<string, { prev: string; dir: Direction }>();
    const queue: Array<{ row: number; col: number; cost: number }> = [
      { row: startRow, col: startCol, cost: 0 },
    ];
    bestCost.set(gridKey(startRow, startCol), 0);
    const destKey = gridKey(destRow, destCol);

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift()!;
      const curKey = gridKey(cur.row, cur.col);
      if (curKey === destKey) break;
      if (cur.cost > (bestCost.get(curKey) ?? Infinity)) continue;

      for (const dir of dirs) {
        const next = stepCoords(cur.row, cur.col, dir);
        const nKey = gridKey(next.row, next.col);
        const cube = this.rig.cubeMap.get(nKey);
        if (!cube) continue;

        let penalty = dangerCells.has(nKey) ? 6 : 0;
        if (cube.magmaPhase === 'erupting' || cube.magmaPhase === 'warning') penalty += 8;
        if (this.stageCfg.toggleOnMax && cube.state === 2 && nKey !== destKey) penalty += 2;

        const nextCost = cur.cost + 1 + penalty;
        if (nextCost < (bestCost.get(nKey) ?? Infinity)) {
          bestCost.set(nKey, nextCost);
          parent.set(nKey, { prev: curKey, dir });
          queue.push({ row: next.row, col: next.col, cost: nextCost });
        }
      }
    }

    if (!parent.has(destKey)) return null;
    const path: Direction[] = [];
    let walk = destKey;
    const startKey = gridKey(startRow, startCol);
    while (walk !== startKey) {
      const step = parent.get(walk);
      if (!step) break;
      path.push(step.dir);
      walk = step.prev;
    }
    path.reverse();
    return path;
  }

  private loadStage(stageIndex: number): void {
    this.stageIndex = stageIndex;
    this.stageCfg = getStageConfig(stageIndex);
    const stats = getPlayerStats(this.progress);

    this.rig.buildStage(this.stageCfg, this.progress.upgrades.trap_stock >= 2);
    this.handleResize();

    this.livesLostInStage = 0;
    this.shieldActive = stats.hasShield;
    this.trapCharges = stats.trapMaxCharges;
    this.combo = 0;
    this.comboTimer = 0;
    this.slimeSlowTimer = 0;
    this.lastSparksEarned = 0;
    this.lastStarsEarned = 0;
    this.boardAlert = '';
    this.boardAlertTimer = 0;

    this.clearTraps();
    this.clearEnemies();
    this.placeQbertAtStart();
    this.spawnTimer = 1.4;
    this.freezeTimer = 0;
    this.rig.updateWallBoard(this.score, this.stageCfg.id, this.stageCfg.title, 0);
  }

  private placeQbertAtStart(): void {
    const start = this.stageCfg.startCell;
    this.qRow = start.row;
    this.qCol = start.col;
    this.qHop = null;
    this.bufferedDir = null;
    this.autoPath = [];
    this.rig.targetMarker.visible = false;
    this.discRide = null;
    this.fallState = null;
    this.invulnTimer = 1.5;
    const pos = this.rig.gridToWorld(start.row, start.col);
    this.rig.qbertGroup.visible = true;
    this.rig.qbertGroup.position.set(pos.x, pos.topY, pos.z);
    this.rig.qbertGroup.rotation.set(0, 0, 0);
    this.rig.qbertGroup.scale.set(1, 1, 1);
    this.qYaw = 0;
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      if (e.kind !== 'coily_snake') {
        this.rig.scene.remove(e.mesh);
      }
    }
    this.enemies = [];
    this.coilyActive = false;
    this.rig.coilyGroup.visible = false;
  }

  private clearTraps(): void {
    for (const t of this.traps) {
      this.rig.scene.remove(t.mesh);
    }
    this.traps = [];
  }

  private beginHop(dir: Direction): void {
    // Trigger magma warning on the cube we're leaving if applicable
    const leavingCube = this.rig.cubeMap.get(gridKey(this.qRow, this.qCol));
    if (leavingCube && leavingCube.magmaCapable && leavingCube.magmaPhase === 'idle') {
      leavingCube.magmaPhase = 'warning';
      leavingCube.magmaTimer = 1.45;
      leavingCube.magmaOverlay.visible = true;
    }

    const { row: nr, col: nc } = stepCoords(this.qRow, this.qCol, dir);
    this.qYaw = yawForDirection(dir);
    this.rig.qbertGroup.rotation.y = this.qYaw;

    const from = this.rig.qbertGroup.position.clone();
    const stats = getPlayerStats(this.progress);
    const hopDur = this.slimeSlowTimer > 0 ? stats.hopDuration * 1.6 : stats.hopDuration;

    if (this.rig.cubeMap.has(gridKey(nr, nc))) {
      const target = this.rig.gridToWorld(nr, nc);
      this.qHop = {
        from,
        to: new THREE.Vector3(target.x, target.topY, target.z),
        progress: 0,
        duration: hopDur,
        arcHeight: 0.65,
        targetRow: nr,
        targetCol: nc,
        offEdge: false,
        disc: null,
      };
      sfx.playHop();
      this.hapticImpact(ImpactStyle.Light);
      return;
    }

    const matchingDisc = this.rig.discs.find(
      (d) => d.active && d.row === this.qRow && d.col === this.qCol && d.entryDir === dir,
    );

    if (matchingDisc) {
      this.qHop = {
        from,
        to: new THREE.Vector3(matchingDisc.x, matchingDisc.y + 0.52, matchingDisc.z),
        progress: 0,
        duration: hopDur,
        arcHeight: 0.65,
        targetRow: nr,
        targetCol: nc,
        offEdge: false,
        disc: matchingDisc,
      };
      sfx.playHop();
      this.hapticImpact(ImpactStyle.Medium);
      return;
    }

    // Off edge
    const fallX = from.x + (dir === 'DR' ? 0.95 : dir === 'UL' ? -0.95 : 0);
    const fallZ = from.z + (dir === 'DL' ? 0.95 : dir === 'UR' ? -0.95 : 0);
    this.qHop = {
      from,
      to: new THREE.Vector3(fallX, from.y - 0.15, fallZ),
      progress: 0,
      duration: 0.19,
      arcHeight: 0.5,
      targetRow: nr,
      targetCol: nc,
      offEdge: true,
      disc: null,
    };
    sfx.playHop();
  }

  private addScore(pts: number): void {
    this.score += pts;
    if (this.score > this.progress.highScore) {
      this.progress.highScore = this.score;
      saveProgress(this.progress);
    }
    if (this.score >= this.nextExtraLifeScore) {
      this.lives = Math.min(5, this.lives + 1);
      this.nextExtraLifeScore += 14000;
      sfx.playExtraLife();
      this.setBoardAlert('1-UP EXTRA LIFE!');
      this.onCallout('1-UP! EXTRA LIFE!');
    }
  }

  private setBoardAlert(msg: string): void {
    this.boardAlert = msg;
    this.boardAlertTimer = 2.0;
  }

  private completeCubeCount(): number {
    let count = 0;
    for (const c of this.rig.cubes) {
      if (c.state === 2) count++;
    }
    return count;
  }

  private onLandOnCube(cube: PyramidCube): void {
    cube.springVel = -4.6;
    this.squashTimer = 0.14;

    if (cube.slimeTimer > 0) {
      cube.slimeTimer = 0;
      if (cube.slimeMesh) {
        cube.group.remove(cube.slimeMesh);
        cube.slimeMesh = null;
      }
      this.slimeSlowTimer = 2.2;
      this.onCallout('SLIMED! SLOWED');
    }

    if (cube.magmaPhase === 'erupting') {
      this.handleHazardousHit('MAGMA VENT!');
      return;
    }

    const wasDone = cube.state === 2;
    let changed = false;

    if (this.stageCfg.targetState === 1) {
      if (cube.state === 0) {
        cube.state = 2;
        changed = true;
      } else if (this.stageCfg.toggleOnMax && cube.state === 2) {
        cube.state = 0;
        changed = true;
      }
    } else {
      if (cube.state === 0) {
        cube.state = 1;
        changed = true;
      } else if (cube.state === 1) {
        cube.state = 2;
        changed = true;
      } else if (this.stageCfg.toggleOnMax && cube.state === 2) {
        cube.state = 0;
        changed = true;
      }
    }

    if (changed) {
      this.rig.applyCubeVisual(cube, this.stageCfg.targetState);
      if (cube.state === 2 && !wasDone) {
        this.combo = Math.min(8, this.combo + 1);
        this.comboTimer = 1.65;
        this.addScore(25 + (this.combo > 1 ? this.combo * 5 : 0));
        sfx.playFlip(true, this.combo);
        this.hapticImpact(ImpactStyle.Medium);
        this.rig.effects.spawnBurst(
          new THREE.Vector3(cube.x, cube.y + 1.05, cube.z),
          this.stageCfg.theme.palette.targetGlow,
          10,
        );
        if (this.combo >= 4 && this.combo % 2 === 0) {
          this.onCallout(`${this.combo}x COMBO!`);
        }
      } else if (cube.state === 1) {
        this.combo = Math.min(8, this.combo + 1);
        this.comboTimer = 1.65;
        this.addScore(15);
        sfx.playFlip(false, this.combo);
        this.rig.effects.spawnBurst(
          new THREE.Vector3(cube.x, cube.y + 1.05, cube.z),
          this.stageCfg.theme.palette.midGlow,
          6,
        );
      } else {
        this.combo = 0;
        sfx.playFlip(false, 1);
      }
    }

    if (this.completeCubeCount() === this.rig.cubes.length) {
      this.triggerStageClear();
    }
  }

  private handleHazardousHit(calloutText = '@!#?@!'): void {
    if (this.invulnTimer > 0) return;
    if (this.shieldActive) {
      this.shieldActive = false;
      this.invulnTimer = 1.8;
      this.cameraShake = 0.16;
      sfx.playShieldSave();
      this.hapticImpact(ImpactStyle.Heavy);
      this.rig.effects.spawnShockwave(this.rig.qbertGroup.position, 0x2cf6ff, 2.4);
      this.onCallout('SHIELD SAVED YOU!');
      this.emitSnapshot();
      return;
    }
    this.triggerPlayerLoss('hit', calloutText);
  }

  private triggerStageClear(): void {
    this.phase = 'level_clear';
    this.levelClearTimer = 2.2;
    sfx.setMusicState(false);
    this.clearEnemies();
    this.clearTraps();

    let discBonus = 0;
    for (const d of this.rig.discs) {
      if (d.active) {
        discBonus += 100;
        d.active = false;
        d.mesh.visible = false;
      }
    }
    const roundBonus = 1000 + this.stageIndex * 250 + discBonus;
    this.addScore(roundBonus);

    const stars = this.livesLostInStage === 0 ? 3 : this.livesLostInStage === 1 ? 2 : 1;
    const stats = getPlayerStats(this.progress);
    const sparksEarned = Math.round((20 + stars * 10 + (discBonus > 0 ? 10 : 0)) * stats.sparkMultiplier);

    this.lastStarsEarned = stars;
    this.lastSparksEarned = sparksEarned;
    this.progress.sparks += sparksEarned;
    this.progress.starsByStage[this.stageCfg.id] = Math.max(
      this.progress.starsByStage[this.stageCfg.id] || 0,
      stars,
    );
    if (this.stageIndex + 1 > this.progress.unlockedIndex) {
      this.progress.unlockedIndex = this.stageIndex + 1;
    }
    saveProgress(this.progress);

    sfx.playLevelClear();
    this.hapticNotify(NotificationType.Success);
    this.setBoardAlert('STAGE CLEAR!');
    this.onCallout(`CLEAR! +${roundBonus} · +${sparksEarned}⚡`);
    this.rig.effects.spawnShockwave(this.rig.qbertGroup.position, this.stageCfg.theme.palette.targetGlow, 3.2);
    this.emitSnapshot();
  }

  private triggerPlayerLoss(reason: 'fall' | 'hit', calloutText = '@!#?@!'): void {
    if (this.phase === 'dying' || this.phase === 'level_clear' || this.phase === 'game_over') return;
    this.phase = 'dying';
    this.livesLostInStage += 1;
    this.combo = 0;
    this.qHop = null;
    this.bufferedDir = null;
    this.autoPath = [];
    this.rig.targetMarker.visible = false;
    this.rig.qbertGroup.visible = true;
    this.cameraShake = 0.25;
    this.hapticNotify(NotificationType.Error);
    this.setBoardAlert('@!#?@!');

    if (reason === 'fall') {
      sfx.playFall();
      this.onCallout('@!#?@!');
      this.fallState = { vel: new THREE.Vector3(0, -1.5, 0), timer: 1.05, reason };
    } else {
      sfx.playSwear();
      this.onCallout(calloutText);
      this.fallState = { vel: new THREE.Vector3(0, 0, 0), timer: 1.05, reason };
    }
    this.emitSnapshot();
  }

  private spawnEnemy(): void {
    const spawns = this.stageCfg.spawnCells;
    const chosen = spawns[Math.floor(Math.random() * spawns.length)];
    const startCell = this.rig.gridToWorld(chosen.row, chosen.col);

    if (!this.coilyActive) {
      this.coilyActive = true;
      const mesh = cloneSkeleton(this.rig.snakeBallTemplate);
      mesh.position.set(startCell.x, startCell.topY + 1.8, startCell.z);
      this.rig.scene.add(mesh);

      this.enemies.push({
        id: this.nextEnemyId++,
        kind: 'coily_egg',
        row: chosen.row,
        col: chosen.col,
        mesh,
        hop: {
          from: mesh.position.clone(),
          to: new THREE.Vector3(startCell.x, startCell.topY - 0.1, startCell.z),
          progress: 0,
          duration: 0.36,
          nextRow: chosen.row,
          nextCol: chosen.col,
          fallingOff: false,
        },
        waitTimer: 0.25,
        stepInterval: this.stageCfg.coilySpeed * 1.15,
        spawning: true,
      });
      return;
    }

    const roll = Math.random();
    let kind: EnemyKind = 'red_ball';
    let mat = this.redBallMat;
    if (roll < 0.24) {
      kind = 'green_ball';
      mat = this.greenBallMat;
    } else if (roll < 0.42 && this.stageCfg.hasSlick) {
      kind = 'slick';
      mat = this.slickMat;
    }

    const mesh = new THREE.Mesh(this.ballGeo, mat);
    mesh.position.set(startCell.x, startCell.topY + 1.8, startCell.z);
    this.rig.scene.add(mesh);

    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      row: chosen.row,
      col: chosen.col,
      mesh,
      hop: {
        from: mesh.position.clone(),
        to: new THREE.Vector3(startCell.x, startCell.topY - 0.12, startCell.z),
        progress: 0,
        duration: 0.34,
        nextRow: chosen.row,
        nextCol: chosen.col,
        fallingOff: false,
      },
      waitTimer: 0.2,
      stepInterval: this.stageCfg.ballSpeed,
      spawning: true,
    });
  }

  private checkTrapTriggerOnEnemy(enemy: EnemyEntity): boolean {
    if (enemy.kind === 'green_ball' || enemy.kind === 'slick') return false;
    const idx = this.traps.findIndex(
      (t) => t.kind !== 'decoy' && t.row === enemy.row && t.col === enemy.col,
    );
    if (idx < 0) return false;

    const trap = this.traps[idx];
    this.traps.splice(idx, 1);
    this.rig.scene.remove(trap.mesh);

    const pos = enemy.mesh.position.clone();
    if (trap.kind === 'shock_mine') {
      enemy.dead = true;
      if (enemy.kind === 'coily_snake') {
        this.rig.coilyGroup.visible = false;
        this.coilyActive = false;
      } else {
        this.rig.scene.remove(enemy.mesh);
      }
      this.addScore(250);
      this.progress.sparks += 10;
      saveProgress(this.progress);
      sfx.playTrapZap();
      this.cameraShake = 0.2;
      this.rig.effects.spawnBurst(pos, 0xffc83d, 16, 3.6);
      this.rig.effects.spawnShockwave(pos, 0xffc83d, 2.5);
      this.onCallout('ZAPPED! +250 · +10⚡');
      this.emitSnapshot();
      return true;
    }

    if (trap.kind === 'cryo_snare') {
      const stats = getPlayerStats(this.progress);
      this.freezeTimer = Math.max(this.freezeTimer, stats.freezeDuration);
      this.addScore(150);
      sfx.playFreeze();
      this.rig.effects.spawnShockwave(pos, 0x2cf6ff, 2.8);
      this.onCallout('CRYO SNARE! +150');
      this.emitSnapshot();
    }

    return false;
  }

  private updateEnemies(dt: number): void {
    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      return;
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < this.stageCfg.maxEnemies) {
      this.spawnEnemy();
      this.spawnTimer = this.stageCfg.enemyInterval;
    }

    for (const enemy of this.enemies) {
      if (enemy.dead) continue;

      if (enemy.hop) {
        enemy.hop.progress += dt / enemy.hop.duration;
        const t = Math.min(1, enemy.hop.progress);
        enemy.mesh.position.lerpVectors(enemy.hop.from, enemy.hop.to, t);
        const arc = enemy.hop.fallingOff
          ? Math.sin(t * Math.PI) * 0.4 - t * t * 2.8
          : Math.sin(t * Math.PI) * 0.55;
        enemy.mesh.position.y += arc;

        if (enemy.kind === 'coily_snake') {
          const sy = 1 + Math.sin(t * Math.PI) * 0.22;
          const sxz = 1 / Math.sqrt(sy);
          enemy.mesh.scale.set(sxz, sy, sxz);
        } else {
          enemy.mesh.rotation.y += dt * 5;
        }

        if (t >= 1) {
          if (enemy.hop.fallingOff) {
            enemy.dead = true;
            if (enemy.kind === 'coily_snake') {
              this.rig.coilyGroup.visible = false;
              this.coilyActive = false;
              this.addScore(500);
              this.progress.sparks += 15;
              saveProgress(this.progress);
              sfx.playLevelClear();
              this.setBoardAlert('COILY DOWN! +500');
              this.onCallout('COILY DOWN! +500 · +15⚡');
              this.emitSnapshot();
            } else {
              this.rig.scene.remove(enemy.mesh);
            }
            continue;
          }

          enemy.row = enemy.hop.nextRow;
          enemy.col = enemy.hop.nextCol;
          enemy.hop = null;
          enemy.spawning = false;
          enemy.mesh.scale.set(1, 1, 1);

          const landedCube = this.rig.cubeMap.get(gridKey(enemy.row, enemy.col));
          if (landedCube) {
            landedCube.springVel = -2.8;
            if (landedCube.magmaPhase === 'erupting' && enemy.kind !== 'green_ball') {
              enemy.dead = true;
              if (enemy.kind === 'coily_snake') {
                this.rig.coilyGroup.visible = false;
                this.coilyActive = false;
              } else {
                this.rig.scene.remove(enemy.mesh);
              }
              this.rig.effects.spawnBurst(enemy.mesh.position, 0xff4c1a, 12);
              continue;
            }

            if (enemy.kind === 'slick') {
              if (landedCube.state > 0) {
                landedCube.state = (landedCube.state - 1) as 0 | 1 | 2;
                this.rig.applyCubeVisual(landedCube, this.stageCfg.targetState);
                this.emitSnapshot();
              }
              if (!landedCube.slimeMesh && Math.random() < 0.55) {
                const sm = createSlimeMesh();
                sm.position.set(0, 1.0, 0);
                landedCube.group.add(sm);
                landedCube.slimeMesh = sm;
                landedCube.slimeTimer = 5.0;
              }
            }
          }

          if (this.checkTrapTriggerOnEnemy(enemy)) {
            continue;
          }

          // Hatch Coily Egg when reaching a bottom-edge cell (no downward DL/DR neighbors)
          const dl = stepCoords(enemy.row, enemy.col, 'DL');
          const dr = stepCoords(enemy.row, enemy.col, 'DR');
          const hasDownNeighbor =
            this.rig.cubeMap.has(gridKey(dl.row, dl.col)) ||
            this.rig.cubeMap.has(gridKey(dr.row, dr.col));

          if (enemy.kind === 'coily_egg' && !hasDownNeighbor) {
            this.rig.scene.remove(enemy.mesh);
            enemy.kind = 'coily_snake';
            enemy.mesh = this.rig.coilyGroup;
            enemy.mesh.visible = true;
            const cell = this.rig.gridToWorld(enemy.row, enemy.col);
            enemy.mesh.position.set(cell.x, cell.topY - 0.1, cell.z);
            enemy.stepInterval = this.stageCfg.coilySpeed;
            sfx.playCoilyBounce();
            this.setBoardAlert('COILY HATCHED!');
          }

          enemy.waitTimer = enemy.stepInterval;
        }
      } else {
        enemy.waitTimer -= dt;
        if (enemy.waitTimer <= 0) {
          this.chooseNextEnemyHop(enemy);
        }
      }

      if (
        !enemy.dead &&
        !enemy.spawning &&
        !(enemy.hop && enemy.hop.fallingOff) &&
        this.phase === 'playing'
      ) {
        const qPos = this.rig.qbertGroup.position;
        const ePos = enemy.mesh.position;
        const dx = Math.abs(ePos.x - qPos.x);
        const dz = Math.abs(ePos.z - qPos.z);
        const dy = Math.abs(ePos.y - qPos.y);
        if (dx < 0.36 && dz < 0.36 && dy < 0.42) {
          if (enemy.kind === 'green_ball') {
            enemy.dead = true;
            this.rig.scene.remove(enemy.mesh);
            const stats = getPlayerStats(this.progress);
            this.freezeTimer = stats.freezeDuration;
            this.addScore(100);
            sfx.playFreeze();
            this.hapticImpact(ImpactStyle.Medium);
            this.rig.effects.spawnShockwave(qPos, 0x35ff8a, 2.5);
            this.onCallout('FREEZE! +100');
            this.emitSnapshot();
          } else if (enemy.kind === 'slick') {
            enemy.dead = true;
            this.rig.scene.remove(enemy.mesh);
            this.addScore(300);
            sfx.playFlip(true, 5);
            this.hapticImpact(ImpactStyle.Medium);
            this.onCallout('SLICK CAUGHT! +300');
            this.emitSnapshot();
          } else {
            this.handleHazardousHit('@!#?@!');
            return;
          }
        }
      }
    }

    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  private chooseNextEnemyHop(enemy: EnemyEntity): void {
    const from = enemy.mesh.position.clone();

    if (enemy.kind !== 'coily_snake') {
      const dl = stepCoords(enemy.row, enemy.col, 'DL');
      const dr = stepCoords(enemy.row, enemy.col, 'DR');
      const validDown: Array<{ row: number; col: number }> = [];
      if (this.rig.cubeMap.has(gridKey(dl.row, dl.col))) validDown.push(dl);
      if (this.rig.cubeMap.has(gridKey(dr.row, dr.col))) validDown.push(dr);

      if (validDown.length > 0) {
        const next = validDown[Math.floor(Math.random() * validDown.length)];
        const dest = this.rig.gridToWorld(next.row, next.col);
        enemy.hop = {
          from,
          to: new THREE.Vector3(dest.x, dest.topY - 0.1, dest.z),
          progress: 0,
          duration: 0.24,
          nextRow: next.row,
          nextCol: next.col,
          fallingOff: false,
        };
      } else {
        const dirRight = Math.random() < 0.5;
        enemy.hop = {
          from,
          to: new THREE.Vector3(from.x + (dirRight ? 0.8 : 0), from.y - 0.2, from.z + (dirRight ? 0 : 0.8)),
          progress: 0,
          duration: 0.45,
          nextRow: enemy.row + 1,
          nextCol: enemy.col,
          fallingOff: true,
        };
      }
      return;
    }

    // Coily Snake AI: chase Decoy if active, otherwise chase Q*bert (or disc launch spot!)
    const activeDecoy = this.traps.find((t) => t.kind === 'decoy');
    const dirs: Direction[] = ['UL', 'UR', 'DL', 'DR'];
    let bestDir: Direction = 'UL';
    let bestDist = Infinity;

    const targetCell = activeDecoy
      ? this.rig.gridToWorld(activeDecoy.row, activeDecoy.col)
      : this.rig.gridToWorld(this.qRow, this.qCol);

    const targetPos = this.discRide && !activeDecoy
      ? this.discRide.startPos
      : new THREE.Vector3(targetCell.x, targetCell.topY, targetCell.z);

    for (const d of dirs) {
      const { row: nr, col: nc } = stepCoords(enemy.row, enemy.col, d);
      if (this.rig.cubeMap.has(gridKey(nr, nc))) {
        const w = this.rig.gridToWorld(nr, nc);
        const dist = Math.hypot(w.x - targetPos.x, w.z - targetPos.z) + Math.abs(nr - this.qRow) * 0.18;
        if (dist < bestDist) {
          bestDist = dist;
          bestDir = d;
        }
      } else if (this.discRide && !activeDecoy) {
        const ex = from.x + (d === 'DR' ? 1.1 : d === 'UL' ? -1.1 : 0);
        const ez = from.z + (d === 'DL' ? 1.1 : d === 'UR' ? -1.1 : 0);
        const edgeDist = Math.hypot(ex - targetPos.x, ez - targetPos.z);
        if (edgeDist < bestDist) {
          bestDist = edgeDist;
          bestDir = d;
        }
      }
    }

    const { row: nr, col: nc } = stepCoords(enemy.row, enemy.col, bestDir);
    enemy.mesh.rotation.y = yawForDirection(bestDir);
    sfx.playCoilyBounce();

    if (this.rig.cubeMap.has(gridKey(nr, nc))) {
      const dest = this.rig.gridToWorld(nr, nc);
      enemy.hop = {
        from,
        to: new THREE.Vector3(dest.x, dest.topY - 0.1, dest.z),
        progress: 0,
        duration: 0.24,
        nextRow: nr,
        nextCol: nc,
        fallingOff: false,
      };
    } else {
      const ex = from.x + (bestDir === 'DR' ? 0.95 : bestDir === 'UL' ? -0.95 : 0);
      const ez = from.z + (bestDir === 'DL' ? 0.95 : bestDir === 'UR' ? -0.95 : 0);
      enemy.hop = {
        from,
        to: new THREE.Vector3(ex, from.y - 0.15, ez),
        progress: 0,
        duration: 0.55,
        nextRow: nr,
        nextCol: nc,
        fallingOff: true,
      };
    }
  }

  private updateCubesAndTraps(dt: number): void {
    for (const c of this.rig.cubes) {
      if (c.boxController && (Math.abs(c.springOffset) > 0.0005 || Math.abs(c.springVel) > 0.0005)) {
        const acc = -180 * c.springOffset - 14 * c.springVel;
        c.springVel += acc * dt;
        c.springOffset += c.springVel * dt;
        c.boxController.position.y = c.springOffset;
      }

      if (c.slimeTimer > 0) {
        c.slimeTimer -= dt;
        if (c.slimeTimer <= 0 && c.slimeMesh) {
          c.group.remove(c.slimeMesh);
          c.slimeMesh = null;
        }
      }

      if (c.magmaPhase === 'warning') {
        c.magmaTimer -= dt;
        const pulse = 0.7 + Math.sin(this.elapsed * 22) * 0.3;
        c.magmaOverlay.scale.setScalar(0.85 + Math.sin(this.elapsed * 18) * 0.12);
        (c.magmaOverlay.material as THREE.MeshBasicMaterial).color.setHex(0xff6b00);
        (c.magmaOverlay.material as THREE.MeshBasicMaterial).opacity = pulse;
        if (c.magmaTimer <= 0) {
          c.magmaPhase = 'erupting';
          c.magmaTimer = 0.85;
          (c.magmaOverlay.material as THREE.MeshBasicMaterial).color.setHex(0xff1a00);
          this.rig.effects.spawnBurst(new THREE.Vector3(c.x, c.y + 1.05, c.z), 0xff4c1a, 8, 2.4);
          if (this.phase === 'playing' && !this.qHop && this.qRow === c.row && this.qCol === c.col) {
            this.handleHazardousHit('MAGMA VENT!');
          }
        }
      } else if (c.magmaPhase === 'erupting') {
        c.magmaTimer -= dt;
        c.magmaOverlay.scale.setScalar(1.25 + Math.sin(this.elapsed * 30) * 0.15);
        if (c.magmaTimer <= 0) {
          c.magmaPhase = 'idle';
          c.magmaOverlay.visible = false;
        }
      }
    }

    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      t.ttl -= dt;
      const spinner = t.mesh.getObjectByName('trap_spin');
      if (spinner) {
        spinner.rotation.y += dt * 3.5;
      }
      if (t.ttl <= 0) {
        this.rig.scene.remove(t.mesh);
        this.traps.splice(i, 1);
      }
    }
  }

  private tick = (now: number): void => {
    this.rafId = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    this.rig.updateEnvironment(dt, this.elapsed);
    this.updateCubesAndTraps(dt);

    for (const d of this.rig.discs) {
      if (d.active) {
        d.spinTarget.rotation.y += dt * 2.8;
        if (!this.discRide || this.discRide.disc !== d) {
          d.mesh.position.y = d.y + Math.sin(this.elapsed * 3.2 + (d.side === 'left' ? 0 : 2)) * 0.08;
        }
      }
    }

    if (this.boardAlertTimer > 0) {
      this.boardAlertTimer -= dt;
      if (this.boardAlertTimer <= 0) this.boardAlert = '';
    }

    if (this.phase === 'title') {
      const start = this.rig.gridToWorld(this.stageCfg.startCell.row, this.stageCfg.startCell.col);
      this.rig.qbertGroup.position.y = start.topY + Math.sin(this.elapsed * 3.0) * 0.04;
      this.rig.qbertGroup.rotation.y = Math.sin(this.elapsed * 0.9) * 0.45;
    } else if (this.phase === 'playing') {
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0 && this.combo > 0) {
          this.combo = 0;
          this.emitSnapshot();
        }
      }
      if (this.slimeSlowTimer > 0) this.slimeSlowTimer = Math.max(0, this.slimeSlowTimer - dt);

      if (this.invulnTimer > 0) {
        this.invulnTimer = Math.max(0, this.invulnTimer - dt);
        this.rig.qbertGroup.visible = Math.floor(this.elapsed * 16) % 2 === 0 || this.invulnTimer <= 0;
      } else {
        this.rig.qbertGroup.visible = true;
      }
      if (this.rig.targetMarker.visible) {
        const s = 0.92 + Math.sin(this.elapsed * 8) * 0.1;
        this.rig.targetMarker.scale.set(s, s, 1);
      }

      const cubesLeft = this.rig.cubes.length - this.completeCubeCount();
      sfx.setMusicState(true, this.coilyActive || cubesLeft <= 4);

      this.updateQbertHop(dt);
      this.updateEnemies(dt);
    } else if (this.phase === 'riding_disc' && this.discRide) {
      this.discRide.progress += dt / this.discRide.duration;
      const t = Math.min(1, this.discRide.progress);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const p = new THREE.Vector3().lerpVectors(this.discRide.startPos, this.discRide.endPos, ease);
      p.y += Math.sin(t * Math.PI) * 1.15;
      this.discRide.disc.mesh.position.copy(p);
      this.rig.qbertGroup.position.set(p.x, p.y + 0.52, p.z);
      this.rig.qbertGroup.rotation.y += dt * 7;

      this.updateEnemies(dt);

      if (t >= 1) {
        this.discRide.disc.active = false;
        this.discRide.disc.mesh.visible = false;
        this.discRide = null;
        const start = this.stageCfg.startCell;
        this.qRow = start.row;
        this.qCol = start.col;
        const apex = this.rig.gridToWorld(start.row, start.col);
        this.rig.qbertGroup.position.set(apex.x, apex.topY, apex.z);
        this.rig.qbertGroup.rotation.set(0, 0, 0);
        this.phase = 'playing';
        const apexCube = this.rig.cubeMap.get(gridKey(start.row, start.col));
        if (apexCube) this.onLandOnCube(apexCube);
        this.emitSnapshot();
      }
    } else if (this.phase === 'dying' && this.fallState) {
      this.fallState.timer -= dt;
      if (this.fallState.reason === 'fall') {
        this.fallState.vel.y -= 14 * dt;
        this.rig.qbertGroup.position.addScaledVector(this.fallState.vel, dt);
        this.rig.qbertGroup.rotation.z += dt * 6;
        this.rig.qbertGroup.rotation.x += dt * 4;
      } else {
        this.rig.qbertGroup.rotation.y += dt * 14;
        const pulse = 1 + Math.sin(this.elapsed * 28) * 0.14;
        this.rig.qbertGroup.scale.setScalar(pulse);
      }

      if (this.fallState.timer <= 0) {
        this.lives -= 1;
        if (this.lives <= 0) {
          this.phase = 'game_over';
          sfx.setMusicState(false);
          this.rig.qbertGroup.visible = false;
          this.clearEnemies();
          this.clearTraps();
          this.emitSnapshot();
        } else {
          this.clearEnemies();
          this.placeQbertAtStart();
          this.spawnTimer = 1.4;
          this.phase = 'playing';
          this.emitSnapshot();
        }
      }
    } else if (this.phase === 'level_clear') {
      this.levelClearTimer -= dt;
      const wave = Math.floor(this.elapsed * 12) % 8;
      for (const c of this.rig.cubes) {
        if (c.boxController) {
          c.boxController.position.y = c.row === wave ? 0.1 : 0;
        }
      }
      if (this.levelClearTimer <= 0) {
        this.advanceNextStage();
      }
    }

    // Smooth camera look-ahead & subtle shake recovery
    const qPos = this.rig.qbertGroup.position;
    const targetX = this.desiredCamTarget.x + (qPos.x - 2.0) * 0.12;
    const targetZ = this.desiredCamTarget.z + (qPos.z - 1.0) * 0.12;
    this.camTarget.lerp(new THREE.Vector3(targetX, this.desiredCamTarget.y, targetZ), Math.min(1, dt * 4));
    this.camera.position.copy(this.baseCamPos);

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.1);
      const s = this.cameraShake * 0.15;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.camTarget);

    this.rig.updateWallBoard(
      this.score,
      this.stageCfg.id,
      this.stageCfg.title,
      this.combo,
      this.boardAlert || undefined,
    );

    this.renderer.render(this.rig.scene, this.camera);
  };

  private updateQbertHop(dt: number): void {
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - dt);
      const u = this.squashTimer / 0.14;
      const sy = 1 - u * 0.18;
      const sxz = 1 + u * 0.12;
      this.rig.qbertGroup.scale.set(sxz, sy, sxz);
    } else if (!this.qHop) {
      this.rig.qbertGroup.scale.set(1, 1, 1);
    }

    if (!this.qHop) return;

    this.qHop.progress += dt / this.qHop.duration;
    const t = Math.min(1, this.qHop.progress);
    const pos = new THREE.Vector3().lerpVectors(this.qHop.from, this.qHop.to, t);
    pos.y += Math.sin(t * Math.PI) * this.qHop.arcHeight;
    this.rig.qbertGroup.position.copy(pos);

    const stretch = 1 + Math.sin(t * Math.PI) * 0.18;
    const pinch = 1 / Math.sqrt(stretch);
    this.rig.qbertGroup.scale.set(pinch, stretch, pinch);

    if (t >= 1) {
      const finished = this.qHop;
      this.qHop = null;
      this.rig.qbertGroup.scale.set(1, 1, 1);

      if (finished.disc) {
        this.phase = 'riding_disc';
        sfx.playDiscRide();
        this.onCallout('WARP DISC!');
        const start = this.stageCfg.startCell;
        const apex = this.rig.gridToWorld(start.row, start.col);
        this.discRide = {
          disc: finished.disc,
          startPos: new THREE.Vector3(finished.disc.x, finished.disc.y, finished.disc.z),
          endPos: new THREE.Vector3(apex.x, apex.topY + 0.18, apex.z),
          progress: 0,
          duration: 1.05,
        };
        this.emitSnapshot();
        return;
      }

      if (finished.offEdge) {
        this.triggerPlayerLoss('fall');
        return;
      }

      this.qRow = finished.targetRow;
      this.qCol = finished.targetCol;
      const cube = this.rig.cubeMap.get(gridKey(this.qRow, this.qCol));
      if (cube) {
        this.onLandOnCube(cube);
      }
      this.emitSnapshot();

      if (this.phase === 'playing' && this.bufferedDir) {
        const next = this.bufferedDir;
        this.bufferedDir = null;
        this.beginHop(next);
      } else if (this.phase === 'playing' && this.autoPath.length > 0) {
        const next = this.autoPath.shift()!;
        if (this.autoPath.length === 0) {
          this.rig.targetMarker.visible = false;
        }
        this.beginHop(next);
      } else {
        this.rig.targetMarker.visible = false;
      }
    }
  }

  private emitSnapshot(): void {
    const stats = getPlayerStats(this.progress);
    this.onSnapshot({
      phase: this.phase,
      score: this.score,
      highScore: this.progress.highScore,
      stageIndex: this.stageIndex,
      stageId: this.stageCfg.id,
      stageTitle: this.stageCfg.title,
      shapeLabel: this.stageCfg.shapeLabel,
      targetState: this.stageCfg.targetState,
      toggleOnMax: this.stageCfg.toggleOnMax,
      lives: this.lives,
      shieldActive: this.shieldActive,
      cubesDone: this.completeCubeCount(),
      cubesTotal: this.rig.cubes.length,
      combo: this.combo,
      sparks: this.progress.sparks,
      lastSparksEarned: this.lastSparksEarned,
      lastStarsEarned: this.lastStarsEarned,
      trapKind: this.progress.equippedTrap,
      trapCharges: this.trapCharges,
      trapMaxCharges: stats.trapMaxCharges,
      targetCss: this.stageCfg.theme.palette.targetCss,
      muted: sfx.muted,
      musicEnabled: this.progress.musicEnabled,
    });
  }

  private hapticImpact(style: ImpactStyle): void {
    void Haptics.impact({ style }).catch(() => {});
  }

  private hapticNotify(type: NotificationType): void {
    void Haptics.notification({ type }).catch(() => {});
  }
}
