// Low-poly soldier built from the same shapes as the hitboxes in sim/ballistics.ts, so what
// you see is what you can hit. Procedural idle, run, jump, crouch and death; a ghillie
// variant for the Jungle.
import * as THREE from 'three';
import { BODY, CROUCH_SCALE } from '../sim/ballistics';
import type { Vec3 } from '../shared/types';
import { LENS, MUZZLE, rifleModel } from './rifle';

/** The hitbox frame is x right, z forward; Three's object frame mirrors x. */
const L = (v: Vec3) => new THREE.Vector3(-v.x, v.y, v.z);

const uniform = new THREE.MeshLambertMaterial({ color: 0x4d5338 });
const vest = new THREE.MeshLambertMaterial({ color: 0x6b6446 });
const skin = new THREE.MeshLambertMaterial({ color: 0xb08463 });
const dark = new THREE.MeshLambertMaterial({ color: 0x2b2c26 });
const helmetMat = new THREE.MeshLambertMaterial({ color: 0x45492f });

function capsuleBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const length = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, length, 3, 8), mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
}

function tufts(target: THREE.Object3D, radius: number, height: number, count: number, colors: number[], seed: number) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const geo = new THREE.ConeGeometry(0.05, 0.28, 3);
  const mats = colors.map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    const a = rand() * Math.PI * 2, y = (rand() - 0.5) * height;
    m.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    m.rotation.set((rand() - 0.5) * 2.4, a, Math.PI / 2 + (rand() - 0.2) * 1.2);
    m.scale.setScalar(0.7 + rand() * 0.9);
    m.castShadow = true;
    target.add(m);
  }
}

export class PlayerModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private arms = new THREE.Group();
  private head = new THREE.Group();
  private rifle: THREE.Object3D;
  private runPhase = 0;
  private death = 0;
  private crouch = 0;
  /** Muzzle flash light, flashed by `fire()`. */
  private flash: THREE.PointLight;
  private flashT = 0;
  /** Index into SKINS of the rifle this model carries. */
  skin: number;

  constructor(private ghillie: number[] | null, rifleSkin = 0) {
    this.skin = rifleSkin;
    this.root.add(this.body);
    const hip = BODY.legL.b.y;
    // Legs pivot at the hip.
    for (const [group, leg] of [[this.legL, BODY.legL], [this.legR, BODY.legR]] as const) {
      group.position.set(-leg.b.x, hip, 0);
      const a = L(leg.a).sub(new THREE.Vector3(-leg.b.x, hip, 0));
      const b = L(leg.b).sub(new THREE.Vector3(-leg.b.x, hip, 0));
      group.add(capsuleBetween(a, b, leg.r, uniform));
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.26), dark);
      boot.position.set(0, a.y - 0.07, 0.04);
      boot.castShadow = true;
      group.add(boot);
      this.body.add(group);
    }
    const torso = capsuleBetween(L(BODY.torso.a), L(BODY.torso.b), BODY.torso.r, uniform);
    this.body.add(torso);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.12), vest);
    plate.position.set(0, (BODY.torso.a.y + BODY.torso.b.y) / 2 + 0.03, 0.15);
    plate.castShadow = true;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.16), vest);
    pack.position.set(0, (BODY.torso.a.y + BODY.torso.b.y) / 2 + 0.04, -0.2);
    pack.castShadow = true;
    this.body.add(plate, pack);

    // Head and helmet.
    this.head.position.copy(L(BODY.head.c));
    const face = new THREE.Mesh(new THREE.IcosahedronGeometry(BODY.head.r * 0.92, 1), skin);
    face.castShadow = true;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(BODY.head.r * 1.02, 10, 6, 0, Math.PI * 2, 0, Math.PI / 1.9), helmetMat);
    helmet.position.y = 0.025;
    helmet.castShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 6), skin);
    neck.position.y = -0.16;
    this.head.add(face, helmet, neck);
    this.body.add(this.head);

    // Arms and rifle pitch together about the shoulder line.
    this.arms.position.set(0, BODY.shoulderY, 0);
    const shoulder = new THREE.Vector3(0, BODY.shoulderY, 0);
    for (const arm of [BODY.armL, BODY.armR]) {
      this.arms.add(capsuleBetween(L(arm.a).sub(shoulder), L(arm.b).sub(shoulder), arm.r, uniform));
      const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 0), skin);
      hand.position.copy(L(arm.b).sub(shoulder));
      this.arms.add(hand);
    }
    this.rifle = this.makeRifle();
    this.flash = new THREE.PointLight(0xffc070, 0, 12, 2);
    this.flash.position.copy(this.muzzleLocal());
    this.arms.add(this.flash);
    this.body.add(this.arms);

    if (ghillie) {
      tufts(this.head, 0.15, 0.2, 18, ghillie, 3);
      const torsoTufts = new THREE.Group();
      torsoTufts.position.y = (BODY.torso.a.y + BODY.torso.b.y) / 2;
      tufts(torsoTufts, 0.26, 0.6, 46, ghillie, 7);
      this.body.add(torsoTufts);
      for (const leg of [this.legL, this.legR]) {
        const t = new THREE.Group();
        t.position.y = -0.4;
        tufts(t, 0.12, 0.7, 16, ghillie, 11);
        leg.add(t);
      }
      const armTufts = new THREE.Group();
      armTufts.position.set(0, -0.05, 0.25);
      tufts(armTufts, 0.12, 0.2, 14, ghillie, 13);
      this.arms.add(armTufts);
    }
  }

  private makeRifle() {
    const rifle = rifleModel(this.skin);
    rifle.rotation.y = Math.PI; // barrel forward (+z in this frame)
    rifle.position.copy(L(BODY.armR.b)).sub(new THREE.Vector3(0, BODY.shoulderY, 0)).add(new THREE.Vector3(0, 0.075, 0.035));
    rifle.traverse(o => { o.castShadow = true; });
    if (this.ghillie) tufts(rifle, 0.05, 0.4, 8, this.ghillie, 17);
    this.arms.add(rifle);
    return rifle;
  }

  /** Swaps the rifle for one with another skin. */
  setSkin(skin: number) {
    if (skin === this.skin) return;
    this.skin = skin;
    this.arms.remove(this.rifle);
    this.rifle.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !m.geometry.userData.shared) m.geometry.dispose(); });
    this.rifle = this.makeRifle();
  }

  private muzzleLocal() {
    return this.rifle.position.clone().add(new THREE.Vector3(-MUZZLE.x, MUZZLE.y, -MUZZLE.z));
  }

  /** World position of the scope lens (glint) and muzzle. */
  lensWorld(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return out.copy(new THREE.Vector3(-LENS.x, LENS.y, -LENS.z)).add(this.rifle.position).applyMatrix4(this.arms.matrixWorld);
  }

  muzzleWorld(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return out.copy(this.muzzleLocal()).applyMatrix4(this.arms.matrixWorld);
  }

  fire() {
    this.flashT = 0.06;
  }

  update(dt: number, s: { x: number; y: number; z: number; yaw: number; pitch: number; crouch: boolean; ground: boolean; speed: number; alive: boolean }) {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = Math.PI - s.yaw;
    this.crouch += ((s.crouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 14);
    // Crouch shrinks the body the same way the hitboxes do.
    this.body.scale.y = 1 - (1 - CROUCH_SCALE) * this.crouch;
    this.arms.rotation.x = -s.pitch;
    this.head.rotation.x = -s.pitch * 0.5;
    const moving = s.alive && s.ground && s.speed > 0.3;
    this.runPhase += dt * (moving ? 2.2 + s.speed * 1.2 : 0);
    const swing = moving ? Math.sin(this.runPhase * 2) * Math.min(0.7, 0.2 + s.speed * 0.1) : 0;
    const air = !s.ground && s.alive ? 0.5 : 0;
    const bend = this.crouch * 0.5;
    this.legL.rotation.x = swing - air + bend;
    this.legR.rotation.x = -swing - air * 0.4 + bend;
    this.body.position.y = moving ? Math.abs(Math.cos(this.runPhase * 2)) * 0.03 : Math.sin(performance.now() / 900) * 0.004;
    // Death: fall backwards.
    this.death = s.alive ? 0 : Math.min(1, this.death + dt * 2.2);
    const fall = this.death * this.death;
    this.body.rotation.x = -fall * 1.45;
    this.body.position.y -= fall * 0.08;
    this.flashT = Math.max(0, this.flashT - dt);
    this.flash.intensity = this.flashT > 0 ? 30 : 0;
  }

  dispose() {
    this.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (!m.geometry.userData.shared) m.geometry.dispose();
    });
  }
}
