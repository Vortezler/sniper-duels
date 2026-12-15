// Bullet trails, impact puffs, blood and muzzle flashes.
import * as THREE from 'three';
import { RIFLE } from '../shared/constants';
import type { Vec3 } from '../shared/types';
import { stepBullet } from '../sim/ballistics';

/** A visible bullet: flown again on each client from the shot's origin and velocity. */
export interface Tracer {
  owner: number;
  shot: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  /** Where the trail starts drawing from (the muzzle) for the first few metres. */
  start: Vec3;
  points: Vec3[];
  done: boolean;
  line: THREE.Line;
}

interface Particle { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; }

class Burst {
  readonly points: THREE.Points;
  private particles: Particle[] = [];
  private positions: Float32Array;
  private alphas: Float32Array;

  constructor(scene: THREE.Scene, color: number, size: number, private capacity = 256, private gravity = 2) {
    this.positions = new Float32Array(capacity * 3);
    this.alphas = new Float32Array(capacity);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { color: { value: new THREE.Color(color) }, size: { value: size } },
      vertexShader: 'attribute float alpha; varying float vA; uniform float size; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 color; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard; gl_FragColor = vec4(color, vA * (1.0 - r * 4.0));\n#include <colorspace_fragment>\n}',
    });
    mat.allowOverride = false;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(at: Vec3, normal: Vec3, count: number, speed: number, life: number) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.capacity) this.particles.shift();
      const v = new THREE.Vector3(normal.x + (Math.random() - 0.5) * 1.4, normal.y + Math.random() * 0.8,
        normal.z + (Math.random() - 0.5) * 1.4).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      this.particles.push({ p: new THREE.Vector3(at.x, at.y, at.z), v, life: life * (0.6 + Math.random() * 0.6), max: life });
    }
  }

  update(dt: number) {
    this.particles = this.particles.filter(p => (p.life -= dt) > 0);
    this.particles.forEach((p, i) => {
      p.v.y -= this.gravity * dt;
      p.v.multiplyScalar(1 - dt * 2.5);
      p.p.addScaledVector(p.v, dt);
      this.positions.set([p.p.x, p.p.y, p.p.z], i * 3);
      this.alphas[i] = Math.min(1, p.life / p.max) * 0.8;
    });
    for (let i = this.particles.length; i < this.capacity; i++) this.alphas[i] = 0;
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('alpha').needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.particles.length);
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

export class Effects {
  tracers: Tracer[] = [];
  /** Push on bullets from the wind (m/s²), kept current by the game so trails drift like bullets. */
  wind: Vec3 = { x: 0, y: 0, z: 0 };
  private dust: Burst;
  private blood: Burst;
  private trailMat = new THREE.LineBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0.45, depthWrite: false });
  private flashes: { sprite: THREE.Sprite; life: number }[] = [];
  private flashTex: THREE.Texture;

  constructor(private scene: THREE.Scene, private raycast: (a: Vec3, b: Vec3) => { point: Vec3; normal: Vec3; mat: string } | null) {
    this.trailMat.allowOverride = false;
    this.dust = new Burst(scene, 0xb9ab92, 0.09, 320, 3);
    this.blood = new Burst(scene, 0x8a1010, 0.07, 160, 6);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,240,200,1)');
    grad.addColorStop(0.4, 'rgba(255,170,60,0.7)');
    grad.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.flashTex = new THREE.CanvasTexture(c);
  }

  /** Starts a visible bullet. Returns it so the caller can watch for near misses. */
  tracer(owner: number, shot: number, origin: Vec3, vel: Vec3, muzzle: Vec3, skip = 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3), 3));
    const line = new THREE.Line(geo, this.trailMat);
    line.frustumCulled = false;
    this.scene.add(line);
    const t: Tracer = { owner, shot, pos: { ...origin }, vel: { ...vel }, age: 0, start: { ...muzzle }, points: [{ ...muzzle }], done: false, line };
    this.tracers.push(t);
    if (skip > 0) this.advance(t, skip);
    return t;
  }

  private advance(t: Tracer, dt: number) {
    let left = dt;
    while (left > 0 && !t.done) {
      const h = Math.min(left, 1 / 64);
      left -= h;
      const next = stepBullet(t.pos, t.vel, h, RIFLE.gravity, this.wind);
      const hit = this.raycast(t.pos, next.pos);
      if (hit) {
        t.done = true;
        t.points.push(hit.point);
        this.impact(hit.point, hit.normal, hit.mat);
        break;
      }
      t.pos = next.pos;
      t.vel = next.vel;
      t.age += h;
      t.points.push({ ...t.pos });
      if (t.age > RIFLE.lifetime) t.done = true;
    }
  }

  /** Ends a tracer early (it hit a player). */
  stop(owner: number, shot: number, at?: Vec3) {
    for (const t of this.tracers) if (t.owner === owner && t.shot === shot && !t.done) {
      t.done = true;
      if (at) t.points.push(at);
    }
  }

  impact(at: Vec3, normal: Vec3, mat: string) {
    const count = mat === 'grass' || mat === 'dirt' || mat === 'sand' || mat === 'mud' || mat === 'snow' || mat === 'gravel' ? 14 : 9;
    this.dust.emit(at, normal, count, 2.2, 0.9);
  }

  bleed(at: Vec3, dir: Vec3) {
    this.blood.emit(at, { x: dir.x * 0.4, y: 0.3, z: dir.z * 0.4 }, 14, 2.5, 0.5);
  }

  muzzle(at: THREE.Vector3, size = 0.35) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sprite.material.allowOverride = false;
    sprite.position.copy(at);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    this.flashes.push({ sprite, life: 0.05 });
  }

  update(dt: number) {
    for (const t of this.tracers) {
      if (!t.done) this.advance(t, dt);
      // Draw a short tail: the last ~0.06 s of flight (about 18 m), from the muzzle at first.
      const tail = t.points[t.points.length - 1];
      let from = t.points[0];
      let along = 0;
      for (let i = t.points.length - 1; i > 0; i--) {
        const a = t.points[i], b = t.points[i - 1];
        along += Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        from = b;
        if (along > 18) break;
      }
      const attr = t.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.setXYZ(0, from.x, from.y, from.z);
      attr.setXYZ(1, tail.x, tail.y, tail.z);
      attr.needsUpdate = true;
      if (t.done) t.age += dt * 3;
      t.line.visible = t.age < RIFLE.lifetime + 0.4;
    }
    const keep: Tracer[] = [];
    for (const t of this.tracers) {
      if (t.done && t.age > 0.35) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
      } else keep.push(t);
    }
    this.tracers = keep;
    this.dust.update(dt);
    this.blood.update(dt);
    this.flashes = this.flashes.filter(f => {
      f.life -= dt;
      if (f.life <= 0) { this.scene.remove(f.sprite); f.sprite.material.dispose(); return false; }
      return true;
    });
  }

  clear() {
    for (const t of this.tracers) { this.scene.remove(t.line); t.line.geometry.dispose(); }
    this.tracers = [];
  }

  dispose() {
    this.clear();
    this.dust.dispose();
    this.blood.dispose();
    this.trailMat.dispose();
    this.flashTex.dispose();
  }
}
