import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LevelPalette, StageConfig, WorldTheme } from '../types';
import { ArenaEffects } from './effects';

export const STEP_XZ = 1.0;
export const STEP_Y = 0.52;

export interface PyramidCube {
  row: number;
  col: number;
  x: number;
  y: number;
  z: number;
  topY: number;
  state: 0 | 1 | 2;
  springVel: number;
  springOffset: number;
  magmaCapable: boolean;
  magmaTimer: number;
  magmaPhase: 'idle' | 'warning' | 'erupting';
  slimeTimer: number;
  slimeMesh: THREE.Object3D | null;
  group: THREE.Group;
  boxController: THREE.Object3D | null;
  topMeshes: THREE.Mesh[];
  glassMeshes: THREE.Mesh[];
  emis1Meshes: THREE.Mesh[];
  emis2Meshes: THREE.Mesh[];
  chargeRing: THREE.Mesh;
  magmaOverlay: THREE.Mesh;
}

export interface DiscSlot {
  side: 'left' | 'right' | 'top_left' | 'top_right';
  row: number;
  col: number;
  entryDir: 'UL' | 'UR' | 'DL' | 'DR';
  x: number;
  y: number;
  z: number;
  active: boolean;
  mesh: THREE.Group;
  spinTarget: THREE.Object3D;
}

interface StateMaterials {
  top: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  emis1: THREE.MeshStandardMaterial;
  emis2: THREE.MeshStandardMaterial;
}

export interface SceneRig {
  scene: THREE.Scene;
  effects: ArenaEffects;
  cubes: PyramidCube[];
  cubeMap: Map<string, PyramidCube>;
  discs: DiscSlot[];
  pickTargets: THREE.Object3D[];
  targetMarker: THREE.Mesh;
  qbertGroup: THREE.Group;
  qbertArmature: THREE.Object3D;
  coilyGroup: THREE.Group;
  coilyArmature: THREE.Object3D;
  snakeBallTemplate: THREE.Object3D;
  arenaRadius: number;
  arenaCenterY: number;
  gridToWorld: (row: number, col: number) => { x: number; y: number; z: number; topY: number };
  buildStage: (stage: StageConfig, extraDisc: boolean) => void;
  applyCubeVisual: (cube: PyramidCube, targetState: 1 | 2) => void;
  updateWallBoard: (score: number, stageId: string, title: string, combo: number, alert?: string) => void;
  updateEnvironment: (dt: number, elapsed: number) => void;
}

export function gridKey(row: number, col: number): string {
  return `${row},${col}`;
}

function centerSkinnedObject(root: THREE.Object3D, targetBottomY = 0): void {
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();

  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.skeleton?.update();
      const posAttr = sm.geometry.getAttribute('position');
      if (!posAttr) return;
      for (let i = 0; i < posAttr.count; i++) {
        sm.getVertexPosition(i, v);
        v.applyMatrix4(sm.matrixWorld).applyMatrix4(invRoot);
        box.expandByPoint(v);
      }
    } else if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const posAttr = m.geometry.getAttribute('position');
      if (!posAttr) return;
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(m.matrixWorld).applyMatrix4(invRoot);
        box.expandByPoint(v);
      }
    }
  });

  if (!box.isEmpty()) {
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    root.position.set(-cx, targetBottomY - box.min.y, -cz);
  }
}

function makeStateMatSet(
  baseTop: THREE.MeshStandardMaterial,
  baseGlass: THREE.MeshStandardMaterial,
  baseEmis1: THREE.MeshStandardMaterial,
  baseEmis2: THREE.MeshStandardMaterial,
): StateMaterials {
  return {
    top: baseTop.clone(),
    glass: baseGlass.clone(),
    emis1: baseEmis1.clone(),
    emis2: baseEmis2.clone(),
  };
}

export async function buildSceneRig(
  onProgress: (ratio: number, label: string) => void,
): Promise<SceneRig> {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x09060f);
  scene.fog = new THREE.FogExp2(0x0b0714, 0.03);

  const hemi = new THREE.HemisphereLight(0x9ec5ff, 0xff5428, 1.35);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.35);
  keyLight.position.set(8.5, 13.0, 9.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x4fc3ff, 1.0);
  fillLight.position.set(-7.0, 5.5, 7.5);
  scene.add(fillLight);

  const lavaGlow = new THREE.PointLight(0xff4c1a, 4.4, 24, 1.45);
  lavaGlow.position.set(2.0, -1.6, 1.0);
  scene.add(lavaGlow);

  const effects = new ArenaEffects(scene);

  const loader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./draco/gltf/');
  loader.setDRACOLoader(dracoLoader);

  onProgress(0.1, 'Loading 3D diorama…');

  const gltf = await new Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTF>(
    (resolve, reject) => {
      loader.load(
        './models/qbert_remaster.glb',
        resolve,
        (evt) => {
          if (evt.total > 0) {
            onProgress(0.1 + 0.72 * Math.min(1, evt.loaded / evt.total), 'Streaming 3D assets…');
          }
        },
        reject,
      );
    },
  );

  onProgress(0.86, 'Preparing modular pyramid & rigs…');

  const rawRoot = gltf.scene;
  rawRoot.updateMatrixWorld(true);

  const named = new Map<string, THREE.Object3D>();
  rawRoot.traverse((obj) => {
    if (obj.name) named.set(obj.name, obj);
  });

  // Extract cube material templates
  let baseTopMat = new THREE.MeshStandardMaterial({ color: 0x3b4d82, roughness: 0.35, metalness: 0.2 });
  let baseGlassMat = new THREE.MeshStandardMaterial({
    color: 0x30c8ff,
    emissive: 0x1080cc,
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.75,
  });
  let baseEmis1Mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x2cf6ff,
    emissiveIntensity: 1.5,
  });
  let baseEmis2Mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xff7b1c,
    emissiveIntensity: 1.5,
  });

  const blockPrefab = named.get('box1_39');
  const basePrefab = named.get('block_base_31');
  const platformSrc = named.get('Platform_armature_9');

  if (blockPrefab) {
    blockPrefab.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat?.name === 'block_1_mat') baseTopMat = mat;
        else if (mat?.name === 'block_glass_mat') baseGlassMat = mat;
        else if (mat?.name === 'block_emis_1_mat') baseEmis1Mat = mat;
        else if (mat?.name === 'block_emis_2_mat') baseEmis2Mat = mat;
      }
    });
  }

  const stateMatSets: [StateMaterials, StateMaterials, StateMaterials] = [
    makeStateMatSet(baseTopMat, baseGlassMat, baseEmis1Mat, baseEmis2Mat),
    makeStateMatSet(baseTopMat, baseGlassMat, baseEmis1Mat, baseEmis2Mat),
    makeStateMatSet(baseTopMat, baseGlassMat, baseEmis1Mat, baseEmis2Mat),
  ];

  // Diorama room pivot centered at (2.0, -1.0, 1.0)
  const dioramaPivot = new THREE.Group();
  const ARENA_CX = 2.0;
  const ARENA_CY = -1.0;
  const ARENA_CZ = 1.0;
  dioramaPivot.position.set(ARENA_CX, ARENA_CY, ARENA_CZ);
  dioramaPivot.scale.set(1.54, 1.35, 1.54);
  scene.add(dioramaPivot);

  const envPrefixes = [
    'location_',
    'lava_armature',
    'bubble',
    'fan_armature',
    'score_board',
    'high_score',
    'level_complete',
    'number',
  ];

  const topLevelNodes: THREE.Object3D[] = [];
  rawRoot.traverse((obj) => {
    if (envPrefixes.some((p) => obj.name.startsWith(p))) {
      topLevelNodes.push(obj);
    }
  });

  const movedSet = new Set<THREE.Object3D>();
  for (const obj of topLevelNodes) {
    let hasMovedAncestor = false;
    let p = obj.parent;
    while (p) {
      if (movedSet.has(p)) {
        hasMovedAncestor = true;
        break;
      }
      p = p.parent;
    }
    if (!hasMovedAncestor) {
      movedSet.add(obj);
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      const worldScale = new THREE.Vector3();
      obj.getWorldPosition(worldPos);
      obj.getWorldQuaternion(worldQuat);
      obj.getWorldScale(worldScale);

      dioramaPivot.attach(obj);
      obj.position.set(worldPos.x - ARENA_CX, worldPos.y - ARENA_CY, worldPos.z - ARENA_CZ);
      obj.quaternion.copy(worldQuat);
      obj.scale.copy(worldScale);
    }
  }

  // Hide static baked scoreboard digits & mount live CanvasTexture LED board
  dioramaPivot.traverse((obj) => {
    if (
      obj.name.startsWith('number') ||
      obj.name.startsWith('high_score') ||
      obj.name.startsWith('level_complete')
    ) {
      obj.visible = false;
    }
  });

  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 512;
  boardCanvas.height = 160;
  const boardCtx = boardCanvas.getContext('2d')!;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;

  const scoreBoardObj = named.get('score_board_136');
  if (scoreBoardObj) {
    const ledScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.96, 0.58),
      new THREE.MeshBasicMaterial({ map: boardTex }),
    );
    ledScreen.position.set(0, -0.01, 0.02);
    scoreBoardObj.add(ledScreen);
  }

  let lastBoardHash = '';
  const updateWallBoard = (
    score: number,
    stageId: string,
    title: string,
    combo: number,
    alert?: string,
  ): void => {
    const hash = `${score}|${stageId}|${title}|${combo}|${alert ?? ''}`;
    if (hash === lastBoardHash) return;
    lastBoardHash = hash;

    boardCtx.fillStyle = '#090612';
    boardCtx.fillRect(0, 0, 512, 160);

    boardCtx.strokeStyle = '#ff7b1c';
    boardCtx.lineWidth = 5;
    boardCtx.strokeRect(6, 6, 500, 148);

    boardCtx.fillStyle = '#2cf6ff';
    boardCtx.font = 'bold 24px monospace';
    boardCtx.textAlign = 'left';
    boardCtx.fillText(`STAGE ${stageId} · ${title.toUpperCase()}`, 22, 42);

    if (alert) {
      boardCtx.fillStyle = '#ff4d6d';
      boardCtx.font = '900 44px monospace';
      boardCtx.fillText(alert, 22, 108);
    } else {
      boardCtx.fillStyle = '#ffc83d';
      boardCtx.font = '900 54px monospace';
      boardCtx.fillText(score.toString().padStart(6, '0'), 22, 114);
    }

    if (combo >= 2) {
      boardCtx.textAlign = 'right';
      boardCtx.fillStyle = '#9eff47';
      boardCtx.font = '900 32px monospace';
      boardCtx.fillText(`${combo}x COMBO`, 488, 112);
    }

    boardTex.needsUpdate = true;
  };

  // Extract & rig Q*bert
  const qbertGroup = new THREE.Group();
  scene.add(qbertGroup);
  const qbertArmature = named.get('QBert_armature_6') ?? new THREE.Group();
  qbertGroup.add(qbertArmature);
  qbertArmature.position.set(0, 0, 0);
  qbertArmature.rotation.set(0, 0, 0);
  qbertArmature.scale.set(1, 1, 1);
  qbertArmature.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.frustumCulled = false;
  });

  // Extract & rig Coily (sample t=9.0s from GLTF animation for coiled pose)
  const coilyGroup = new THREE.Group();
  coilyGroup.visible = false;
  scene.add(coilyGroup);
  const coilyArmature = named.get('snake_armature_30') ?? new THREE.Group();
  coilyGroup.add(coilyArmature);
  coilyArmature.rotation.set(0, 0, 0);
  coilyArmature.scale.set(1, 1, 1);

  const srcClip = gltf.animations[0];
  if (srcClip) {
    for (const tr of srcClip.tracks) {
      const dot = tr.name.lastIndexOf('.');
      if (dot < 0) continue;
      const nodeName = tr.name.slice(0, dot);
      const prop = tr.name.slice(dot + 1);
      if (!nodeName.startsWith('snake_')) continue;
      const target = coilyArmature.getObjectByName(nodeName);
      if (!target) continue;
      const interp = (
        tr as THREE.KeyframeTrack & { createInterpolant: () => THREE.Interpolant }
      ).createInterpolant();
      const val = interp.evaluate(9.0) as ArrayLike<number>;
      if (prop === 'position') target.position.set(val[0], val[1], val[2]);
      else if (prop === 'quaternion') target.quaternion.set(val[0], val[1], val[2], val[3]);
      else if (prop === 'scale') target.scale.set(val[0], val[1], val[2]);
    }
  }

  coilyArmature.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.frustumCulled = false;
      const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (mat && mat.isMeshStandardMaterial) {
        mat.color.setHex(0xc77dff);
        mat.emissive.setHex(0x6d1bd9);
        mat.emissiveIntensity = 0.55;
        mat.metalness = 0.2;
        mat.roughness = 0.4;
      }
    }
    if (c.name.startsWith('snake_') && !c.name.startsWith('snake_armature') && !c.name.startsWith('snake_29')) {
      c.scale.set(1, 1, 1);
    }
  });
  centerSkinnedObject(coilyArmature, 0.02);

  // Snakeball template (for Coily egg)
  const rawBall = named.get('snakeball_armature_177') ?? new THREE.Group();
  rawBall.rotation.set(0, 0, 0);
  rawBall.scale.set(1, 1, 1);
  rawBall.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.frustumCulled = false;
      const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (mat && mat.isMeshStandardMaterial) {
        mat.color.setHex(0xc77dff);
        mat.emissive.setHex(0x6d1bd9);
        mat.emissiveIntensity = 0.55;
        mat.metalness = 0.2;
        mat.roughness = 0.4;
      }
    }
    if (c.name.startsWith('snakeball_controller') || c.name.startsWith('sb_')) {
      c.scale.set(1, 1, 1);
    }
  });
  const snakeBallTemplate = new THREE.Group();
  const ballClone = cloneSkeleton(rawBall);
  snakeBallTemplate.add(ballClone);
  centerSkinnedObject(ballClone, 0.02);
  rawBall.visible = false;
  if (platformSrc) platformSrc.visible = false;

  // Dynamic Stage Groups
  const pyramidGroup = new THREE.Group();
  const discGroup = new THREE.Group();
  scene.add(pyramidGroup);
  scene.add(discGroup);

  const hitBoxGeo = new THREE.BoxGeometry(1.04, 0.95, 1.04);
  const hitBoxMat = new THREE.MeshBasicMaterial({ visible: false });
  const chargeRingGeo = new THREE.RingGeometry(0.24, 0.34, 4);
  const magmaGeo = new THREE.RingGeometry(0.16, 0.38, 16);

  const targetMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.42, 4),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  targetMarker.rotation.x = -Math.PI / 2;
  targetMarker.rotation.z = Math.PI / 4;
  targetMarker.visible = false;
  scene.add(targetMarker);

  // Environment animation refs
  const fanBones: THREE.Object3D[] = [];
  const bubbles: Array<{ node: THREE.Object3D; baseY: number; phase: number; speed: number }> = [];
  const lavaBones: Array<{ node: THREE.Object3D; basePos: THREE.Vector3; phase: number }> = [];
  const lavaMats: THREE.MeshStandardMaterial[] = [];

  dioramaPivot.traverse((obj) => {
    if (obj.name.startsWith('fan1_') || obj.name.startsWith('fan2_')) {
      fanBones.push(obj);
    } else if (obj.name.startsWith('bubble')) {
      bubbles.push({
        node: obj,
        baseY: obj.position.y,
        phase: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 1.3,
      });
    } else if (obj.name.startsWith('lava') && obj.name.includes('_bone')) {
      lavaBones.push({
        node: obj,
        basePos: obj.position.clone(),
        phase: Math.random() * Math.PI * 2,
      });
    }
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (m?.name === 'lava_mat') lavaMats.push(m);
    }
  });

  const cubes: PyramidCube[] = [];
  const cubeMap = new Map<string, PyramidCube>();
  const discs: DiscSlot[] = [];
  const pickTargets: THREE.Object3D[] = [];

  let originX = -1.0;
  let originY = 2.05;
  let originZ = -2.0;

  const gridToWorld = (row: number, col: number) => {
    const x = originX + (row - col) * STEP_XZ;
    const y = originY - row * STEP_Y;
    const z = originZ + col * STEP_XZ;
    return { x, y, z, topY: y + 0.964 };
  };

  const applyPalette = (palette: LevelPalette): void => {
    stateMatSets[0].top.color.setHex(palette.idleTop);
    stateMatSets[0].top.emissive.setHex(palette.idleGlow);
    stateMatSets[0].top.emissiveIntensity = 0.25;
    stateMatSets[0].glass.color.setHex(palette.idleGlow);
    stateMatSets[0].glass.emissive.setHex(palette.idleGlow);
    stateMatSets[0].glass.emissiveIntensity = 0.2;
    stateMatSets[0].emis1.emissive.setHex(0x2a3558);
    stateMatSets[0].emis1.emissiveIntensity = 0.5;
    stateMatSets[0].emis2.emissive.setHex(0x2a3558);
    stateMatSets[0].emis2.emissiveIntensity = 0.4;

    stateMatSets[1].top.color.setHex(palette.midTop);
    stateMatSets[1].top.emissive.setHex(palette.midGlow);
    stateMatSets[1].top.emissiveIntensity = 0.65;
    stateMatSets[1].glass.color.setHex(palette.midGlow);
    stateMatSets[1].glass.emissive.setHex(palette.midGlow);
    stateMatSets[1].glass.emissiveIntensity = 0.75;
    stateMatSets[1].emis1.emissive.setHex(palette.midGlow);
    stateMatSets[1].emis1.emissiveIntensity = 1.7;
    stateMatSets[1].emis2.emissive.setHex(palette.midGlow);
    stateMatSets[1].emis2.emissiveIntensity = 1.2;

    stateMatSets[2].top.color.setHex(palette.targetTop);
    stateMatSets[2].top.emissive.setHex(palette.targetGlow);
    stateMatSets[2].top.emissiveIntensity = 0.9;
    stateMatSets[2].glass.color.setHex(palette.targetGlow);
    stateMatSets[2].glass.emissive.setHex(palette.targetGlow);
    stateMatSets[2].glass.emissiveIntensity = 1.15;
    stateMatSets[2].emis1.emissive.setHex(palette.targetGlow);
    stateMatSets[2].emis1.emissiveIntensity = 2.4;
    stateMatSets[2].emis2.emissive.setHex(0xffffff);
    stateMatSets[2].emis2.emissiveIntensity = 1.9;
  };

  const applyTheme = (theme: WorldTheme): void => {
    applyPalette(theme.palette);
    scene.fog = new THREE.FogExp2(theme.fogHex, 0.028);
    scene.background = new THREE.Color(theme.fogHex);
    lavaGlow.color.setHex(theme.lavaHex);
    fillLight.color.setHex(theme.rimHex);
    hemi.groundColor.setHex(theme.lavaHex);
    effects.setLavaColor(theme.lavaHex);
    for (const lm of lavaMats) {
      lm.emissive.setHex(theme.lavaHex);
    }
  };

  const applyCubeVisual = (cube: PyramidCube, targetState: 1 | 2): void => {
    const set = stateMatSets[cube.state];
    for (const m of cube.topMeshes) m.material = set.top;
    for (const m of cube.glassMeshes) m.material = set.glass;
    for (const m of cube.emis1Meshes) m.material = set.emis1;
    for (const m of cube.emis2Meshes) m.material = set.emis2;

    // Show unmistakable half-charge diamond on top when targetState === 2 and cube is at state 1
    cube.chargeRing.visible = targetState === 2 && cube.state === 1;
  };

  const rigRef: SceneRig = {
    scene,
    effects,
    cubes,
    cubeMap,
    discs,
    pickTargets,
    targetMarker,
    qbertGroup,
    qbertArmature,
    coilyGroup,
    coilyArmature,
    snakeBallTemplate,
    arenaRadius: 4.5,
    arenaCenterY: 0,
    gridToWorld,
    buildStage: (stage: StageConfig, extraDisc: boolean) => {
      // Clear previous stage geometry cleanly
      pyramidGroup.clear();
      discGroup.clear();
      cubes.length = 0;
      cubeMap.clear();
      discs.length = 0;
      pickTargets.length = 0;
      targetMarker.visible = false;

      applyTheme(stage.theme);

      // Compute raw grid bounds so ANY shape centers over (2.0, 1.0) and bottoms rest above lava
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity,
        maxRow = 0,
        minRow = Infinity;
      for (const cell of stage.cells) {
        const rx = cell.row - cell.col;
        const rz = cell.col;
        minX = Math.min(minX, rx);
        maxX = Math.max(maxX, rx);
        minZ = Math.min(minZ, rz);
        maxZ = Math.max(maxZ, rz);
        maxRow = Math.max(maxRow, cell.row);
        minRow = Math.min(minRow, cell.row);
      }

      originX = ARENA_CX - (minX + maxX) * 0.5;
      originZ = ARENA_CZ - (minZ + maxZ) * 0.5;
      originY = -1.0 + maxRow * STEP_Y;

      const span = Math.max(maxX - minX + 1, maxZ - minZ + 1);
      const roomScale = Math.max(1.36, (span + 2.4) / 6.0);
      dioramaPivot.scale.set(roomScale, Math.max(1.3, roomScale * 0.88), roomScale);
      rigRef.arenaRadius = Math.max(3.8, span * 0.68);
      rigRef.arenaCenterY = (originY - minRow * STEP_Y + (originY - maxRow * STEP_Y)) * 0.5 + 0.35;

      for (const cell of stage.cells) {
        const { x, y, z, topY } = gridToWorld(cell.row, cell.col);
        const group = new THREE.Group();
        group.position.set(x, y, z);
        pyramidGroup.add(group);

        const hitMesh = new THREE.Mesh(hitBoxGeo, hitBoxMat);
        hitMesh.position.set(0, 0.55, 0);
        hitMesh.userData = { pickKind: 'cube', row: cell.row, col: cell.col };
        group.add(hitMesh);
        pickTargets.push(hitMesh);

        let boxController: THREE.Object3D | null = null;
        const topMeshes: THREE.Mesh[] = [];
        const glassMeshes: THREE.Mesh[] = [];
        const emis1Meshes: THREE.Mesh[] = [];
        const emis2Meshes: THREE.Mesh[] = [];

        if (basePrefab) {
          const baseClone = cloneSkeleton(basePrefab);
          baseClone.position.set(0, -0.105, 0);
          baseClone.rotation.set(0, 0, 0);
          const heightScale = 1 + Math.max(0, maxRow - cell.row) * 0.24;
          baseClone.scale.set(1, heightScale, 1);
          group.add(baseClone);
        }

        if (blockPrefab) {
          const boxClone = cloneSkeleton(blockPrefab);
          boxClone.position.set(0, 0, 0);
          boxClone.rotation.set(0, 0, 0);
          boxClone.scale.set(1, 1, 1);
          group.add(boxClone);

          boxClone.traverse((child) => {
            if (child.name.startsWith('box_controller')) {
              boxController = child;
              boxController.position.set(0, 0, 0);
            } else if (child.name.startsWith('box_emis1') || child.name.startsWith('box_emis2')) {
              child.scale.set(1, 1, 1);
            } else if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              const mName = (mesh.material as THREE.Material)?.name || '';
              if (mName === 'block_1_mat') topMeshes.push(mesh);
              else if (mName === 'block_glass_mat') glassMeshes.push(mesh);
              else if (mName === 'block_emis_1_mat') emis1Meshes.push(mesh);
              else if (mName === 'block_emis_2_mat') emis2Meshes.push(mesh);
            }
          });
        }

        const chargeRing = new THREE.Mesh(
          chargeRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
          }),
        );
        chargeRing.rotation.x = -Math.PI / 2;
        chargeRing.rotation.z = Math.PI / 4;
        chargeRing.position.set(0, 1.015, 0);
        chargeRing.visible = false;
        group.add(chargeRing);

        const magmaOverlay = new THREE.Mesh(
          magmaGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff3b00,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
          }),
        );
        magmaOverlay.rotation.x = -Math.PI / 2;
        magmaOverlay.position.set(0, 1.02, 0);
        magmaOverlay.visible = false;
        group.add(magmaOverlay);

        const cube: PyramidCube = {
          row: cell.row,
          col: cell.col,
          x,
          y,
          z,
          topY,
          state: 0,
          springVel: 0,
          springOffset: 0,
          magmaCapable: Boolean(cell.magmaCapable),
          magmaTimer: 0,
          magmaPhase: 'idle',
          slimeTimer: 0,
          slimeMesh: null,
          group,
          boxController,
          topMeshes,
          glassMeshes,
          emis1Meshes,
          emis2Meshes,
          chargeRing,
          magmaOverlay,
        };
        cubes.push(cube);
        cubeMap.set(gridKey(cell.row, cell.col), cube);
        applyCubeVisual(cube, stage.targetState);
      }

      // Build flying discs (plus optional bonus disc from upgrade if stage only has 2)
      const discDefs = [...stage.discs];
      if (extraDisc && discDefs.length === 2 && stage.shape !== 'twin_peaks') {
        const lowerRow = Math.min(maxRow, 5);
        if (cubeMap.has(gridKey(lowerRow, lowerRow))) {
          discDefs.push({
            side: 'top_left',
            row: lowerRow,
            col: lowerRow,
            dx: -1.0,
            dz: 0,
            entryDir: 'UL',
          });
        }
      }

      for (const def of discDefs) {
        if (!cubeMap.has(gridKey(def.row, def.col))) continue;
        const pos = gridToWorld(def.row, def.col);
        const mesh = new THREE.Group();
        const wx = pos.x + def.dx;
        const wy = pos.y + 0.45;
        const wz = pos.z + def.dz;
        mesh.position.set(wx, wy, wz);
        discGroup.add(mesh);

        const spinTarget = new THREE.Group();
        mesh.add(spinTarget);

        if (platformSrc) {
          const pClone = cloneSkeleton(platformSrc);
          pClone.visible = true;
          pClone.position.set(0, 0.56, 0);
          pClone.rotation.set(0, 0, 0);
          pClone.scale.set(1, 1, 1);
          spinTarget.add(pClone);
        }

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.32, 0.44, 24),
          new THREE.MeshBasicMaterial({
            color: stage.theme.palette.targetGlow,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.88,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02;
        spinTarget.add(ring);

        const discHit = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.45, 12), hitBoxMat);
        discHit.position.y = 0.2;
        discHit.userData = { pickKind: 'disc', side: def.side };
        mesh.add(discHit);
        pickTargets.push(discHit);

        discs.push({
          side: def.side,
          row: def.row,
          col: def.col,
          entryDir: def.entryDir,
          x: wx,
          y: wy,
          z: wz,
          active: true,
          mesh,
          spinTarget,
        });
      }
    },
    applyCubeVisual,
    updateWallBoard,
    updateEnvironment: (dt: number, elapsed: number) => {
      for (const f of fanBones) {
        f.rotation.z += dt * 4.5;
      }
      for (const b of bubbles) {
        b.node.position.y = b.baseY + Math.sin(elapsed * b.speed + b.phase) * 0.08;
        const s = 0.88 + Math.sin(elapsed * b.speed * 1.4 + b.phase) * 0.16;
        b.node.scale.setScalar(s);
      }
      for (const lb of lavaBones) {
        lb.node.position.y = lb.basePos.y + Math.sin(elapsed * 1.2 + lb.phase) * 0.04;
      }
      lavaGlow.intensity = 4.1 + Math.sin(elapsed * 3.1) * 0.45;
      effects.update(dt, elapsed);
    },
  };

  onProgress(1, 'Ready!');
  return rigRef;
}
