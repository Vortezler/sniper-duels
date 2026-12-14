// Character motion and world ray casts on Rapier. Adapted from Counter-Attack Web's
// src/sim/Physics.ts (MIT, see THIRD_PARTY.md): the character controller settings and the
// crouch-under-ceiling check are kept; hitboxes, grenades and penetration are dropped
// (hitboxes are analytic in ballistics.ts so the host can test them at past poses).
import R from '@dimforge/rapier3d-compat';
import { DT, PLAYER } from '../shared/constants';
import type { Vec3 } from '../shared/types';
import type { MapDef } from '../maps/types';

const groups = (member: number, filter: number) => (member << 16) | filter;
const WORLD = groups(1, 0xffff);
const MOVE = groups(2, 1);
const RAY = groups(8, 1);

/** Quaternion for a turn about x by `tilt`, then about y by `rot` (Three's 'YXZ' order). */
export function yawTilt(rot: number, tilt: number) {
  const sy = Math.sin(rot / 2), cy = Math.cos(rot / 2), sx = Math.sin(tilt / 2), cx = Math.cos(tilt / 2);
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx };
}

let ready: Promise<void> | undefined;
export const initPhysics = () => (ready ??= R.init());

export interface Body {
  collider: R.Collider;
  crouch: boolean;
}

export interface WorldHit {
  /** Distance along the ray. */
  toi: number;
  point: Vec3;
  normal: Vec3;
  mat: string;
}

export class PhysicsWorld {
  readonly world = new R.World({ x: 0, y: -PLAYER.gravity, z: 0 });
  private controller = this.world.createCharacterController(0.012);
  private materials = new Map<number, string>();
  private standing = new R.Capsule(PLAYER.standHalf, PLAYER.radius);

  constructor(map: MapDef) {
    this.world.timestep = DT;
    this.controller.enableAutostep(18 * 0.0254, 0.2, false);
    this.controller.enableSnapToGround(0.2);
    this.controller.setMaxSlopeClimbAngle((45.57 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    for (const b of map.solids) {
      const desc = b.kind === 'cyl'
        ? R.ColliderDesc.cylinder(b.h / 2, b.w / 2)
        : R.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2);
      desc.setTranslation(b.x, b.y + b.h / 2, b.z).setCollisionGroups(WORLD);
      if (b.rot || b.tilt) desc.setRotation(yawTilt(b.rot ?? 0, b.tilt ?? 0));
      const c = this.world.createCollider(desc);
      this.materials.set(c.handle, b.mat);
    }
    for (const r of map.ramps) {
      const verts: number[] = [];
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        const high = r.up === 'N' ? z < 0 : r.up === 'S' ? z > 0 : r.up === 'E' ? x > 0 : x < 0;
        verts.push((x * r.w) / 2, 0, (z * r.d) / 2);
        if (high) verts.push((x * r.w) / 2, r.h, (z * r.d) / 2);
      }
      const desc = R.ColliderDesc.convexHull(new Float32Array(verts));
      if (!desc) continue;
      const c = this.world.createCollider(desc.setTranslation(r.x, r.y, r.z).setCollisionGroups(WORLD));
      this.materials.set(c.handle, r.mat);
    }
    this.world.step();
  }

  createBody(pos: Vec3): Body {
    const collider = this.world.createCollider(
      R.ColliderDesc.capsule(PLAYER.standHalf, PLAYER.radius).setCollisionGroups(MOVE),
    );
    const body = { collider, crouch: false };
    this.place(body, pos);
    return body;
  }

  private centre(b: Body) {
    return (b.crouch ? PLAYER.crouchHalf : PLAYER.standHalf) + PLAYER.radius;
  }

  place(b: Body, p: Vec3) {
    b.collider.setTranslation({ x: p.x, y: p.y + this.centre(b), z: p.z });
  }

  setCrouch(b: Body, crouch: boolean) {
    if (b.crouch === crouch) return;
    b.crouch = crouch;
    b.collider.setHalfHeight(crouch ? PLAYER.crouchHalf : PLAYER.standHalf);
  }

  enable(b: Body, on: boolean) {
    b.collider.setEnabled(on);
  }

  /** Moves a character by `delta`, standing up only when there is head room. Returns grounded. */
  move(b: Body, p: Vec3, crouch: boolean, delta: Vec3) {
    if (crouch !== b.crouch) {
      const blocked = !crouch && this.world.intersectionWithShape(
        { x: p.x, y: p.y + PLAYER.standHalf + PLAYER.radius + 0.012, z: p.z },
        { x: 0, y: 0, z: 0, w: 1 }, this.standing, undefined, MOVE, b.collider,
      );
      if (!blocked) this.setCrouch(b, crouch);
    }
    this.place(b, p);
    this.controller.computeColliderMovement(b.collider, delta, undefined, MOVE);
    const d = this.controller.computedMovement();
    p.x += d.x;
    p.y += d.y;
    p.z += d.z;
    this.place(b, p);
    return this.controller.computedGrounded();
  }

  /** First world surface along a unit direction. */
  cast(o: Vec3, dir: Vec3, max: number): WorldHit | null {
    const hit = this.world.castRayAndGetNormal(new R.Ray(o, dir), max, true, undefined, RAY);
    if (!hit) return null;
    const toi = hit.timeOfImpact;
    return {
      toi,
      point: { x: o.x + dir.x * toi, y: o.y + dir.y * toi, z: o.z + dir.z * toi },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      mat: this.materials.get(hit.collider.handle) ?? 'concrete',
    };
  }

  /** First world surface on the segment a→b, with the fraction along it. */
  segment(a: Vec3, b: Vec3) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz);
    if (length <= 0) return null;
    const hit = this.cast(a, { x: dx / length, y: dy / length, z: dz / length }, length);
    return hit ? { ...hit, t: hit.toi / length } : null;
  }

  /** True when nothing solid lies between two points. */
  clear(a: Vec3, b: Vec3) {
    return !this.segment(a, b);
  }

  /** Every walkable top surface in a vertical column, highest first (for check-maps). */
  surfaces(x: number, z: number, top: number, bottom: number) {
    const out: { y: number; ny: number }[] = [];
    this.world.intersectionsWithRay(new R.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), top - bottom, false,
      hit => {
        if (hit.normal.y > 0.69) out.push({ y: top - hit.timeOfImpact, ny: hit.normal.y });
        return true;
      }, undefined, RAY);
    return out.sort((a, b) => b.y - a.y);
  }

  /** Whether a standing player fits with feet at p. */
  fits(p: Vec3) {
    return !this.world.intersectionWithShape(
      { x: p.x, y: p.y + PLAYER.standHalf + PLAYER.radius + 0.05, z: p.z },
      { x: 0, y: 0, z: 0, w: 1 }, this.standing, undefined, MOVE,
    );
  }

  free() {
    this.world.free();
  }
}
