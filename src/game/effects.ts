import * as THREE from 'three';
import type { TrapKind } from '../types';

interface ParticleSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

interface ShockwaveSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
  active: boolean;
}

interface EmberSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  y: number;
  speed: number;
  phase: number;
}

export class ArenaEffects {
  private group = new THREE.Group();
  private particles: ParticleSlot[] = [];
  private shockwaves: ShockwaveSlot[] = [];
  private embers: EmberSlot[] = [];

  private particleGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private waveGeo = new THREE.RingGeometry(0.28, 0.38, 24);
  private emberGeo = new THREE.SphereGeometry(0.045, 6, 6);

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.5,
        active: false,
      });
    }

    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x2cf6ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.waveGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        life: 0,
        maxLife: 0.45,
        maxScale: 2.2,
        active: false,
      });
    }

    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff6b2b,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.emberGeo, mat);
      const angle = Math.random() * Math.PI * 2;
      const rad = 1.8 + Math.random() * 3.8;
      const x = 2.0 + Math.cos(angle) * rad;
      const z = 1.0 + Math.sin(angle) * rad;
      const y = -2.6 + Math.random() * 3.5;
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.embers.push({
        mesh,
        mat,
        x,
        z,
        y,
        speed: 0.45 + Math.random() * 0.75,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public setLavaColor(hex: number): void {
    for (const e of this.embers) {
      e.mat.color.setHex(hex);
    }
  }

  public spawnBurst(pos: THREE.Vector3, colorHex: number, count = 10, speed = 2.8): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + Math.random() * 0.25;
      p.mat.color.setHex(colorHex);
      p.mat.opacity = 1;
      p.mesh.position.copy(pos);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;

      const angle = Math.random() * Math.PI * 2;
      const hSpeed = (0.4 + Math.random() * 0.8) * speed;
      p.vel.set(Math.cos(angle) * hSpeed, (0.5 + Math.random() * 0.9) * speed, Math.sin(angle) * hSpeed);

      spawned++;
      if (spawned >= count) break;
    }
  }

  public spawnShockwave(pos: THREE.Vector3, colorHex: number, maxScale = 2.2): void {
    for (const w of this.shockwaves) {
      if (w.active) continue;
      w.active = true;
      w.life = 0;
      w.maxLife = 0.42;
      w.maxScale = maxScale;
      w.mat.color.setHex(colorHex);
      w.mat.opacity = 0.95;
      w.mesh.position.set(pos.x, pos.y + 0.04, pos.z);
      w.mesh.scale.setScalar(0.45);
      w.mesh.visible = true;
      break;
    }
  }

  public update(dt: number, elapsed: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 8.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 8;
      p.mesh.rotation.y += dt * 7;
      const u = 1 - p.life / p.maxLife;
      p.mat.opacity = u;
      p.mesh.scale.setScalar(0.35 + u * 0.75);
    }

    for (const w of this.shockwaves) {
      if (!w.active) continue;
      w.life += dt;
      if (w.life >= w.maxLife) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      const t = w.life / w.maxLife;
      const s = 0.45 + t * (w.maxScale - 0.45);
      w.mesh.scale.setScalar(s);
      w.mat.opacity = (1 - t) * 0.9;
    }

    for (const e of this.embers) {
      e.y += e.speed * dt;
      if (e.y > 2.4) {
        e.y = -2.7;
      }
      e.mesh.position.set(
        e.x + Math.sin(elapsed * 1.4 + e.phase) * 0.25,
        e.y,
        e.z + Math.cos(elapsed * 1.1 + e.phase) * 0.25,
      );
      e.mat.opacity = e.y < -2.2 ? 0.2 : Math.max(0, (2.4 - e.y) / 4.2) * 0.75;
    }
  }
}

export function createTrapMesh(kind: TrapKind): THREE.Group {
  const g = new THREE.Group();

  if (kind === 'shock_mine') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.045, 8, 18),
      new THREE.MeshStandardMaterial({
        color: 0xffc83d,
        emissive: 0xff8c00,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.06;
    g.add(ring);

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffea00,
        emissiveIntensity: 2.0,
      }),
    );
    core.position.y = 0.16;
    core.name = 'trap_spin';
    g.add(core);
  } else if (kind === 'cryo_snare') {
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.32, 0.05, 6),
      new THREE.MeshStandardMaterial({
        color: 0x64dfdf,
        emissive: 0x00d9ff,
        emissiveIntensity: 1.3,
        transparent: true,
        opacity: 0.88,
      }),
    );
    pad.position.y = 0.04;
    g.add(pad);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.15, 0),
      new THREE.MeshStandardMaterial({
        color: 0xe0ffff,
        emissive: 0x2cf6ff,
        emissiveIntensity: 1.9,
      }),
    );
    crystal.position.y = 0.22;
    crystal.name = 'trap_spin';
    g.add(crystal);
  } else {
    // Holo Decoy mini Q*bert silhouette
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 14, 12),
      new THREE.MeshBasicMaterial({
        color: 0x2cf6ff,
        transparent: true,
        opacity: 0.58,
        wireframe: false,
      }),
    );
    body.position.y = 0.28;
    body.name = 'trap_spin';
    g.add(body);

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.31, 18),
      new THREE.MeshBasicMaterial({
        color: 0x2cf6ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.03;
    g.add(halo);
  }

  return g;
}

export function createSlimeMesh(): THREE.Group {
  const g = new THREE.Group();
  const puddle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.04, 14),
    new THREE.MeshStandardMaterial({
      color: 0xa7ff2b,
      emissive: 0x55cc00,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.85,
      roughness: 0.15,
    }),
  );
  puddle.position.y = 0.03;
  g.add(puddle);
  return g;
}
