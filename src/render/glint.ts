// Scope glint: a flare at the opponent's lens when their scope points within about 15° of
// you. Brighter the closer the aim. It ignores fog; solid cover hides it (the caller checks
// line of sight) and plants in front of it hide it like anything else they cover.
import * as THREE from 'three';
import { GLINT } from '../shared/constants';
import type { Vec3 } from '../shared/types';
import { angleTo } from '../sim/ballistics';

function flareTexture() {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,250,225,0.95)');
  grad.addColorStop(0.35, 'rgba(255,225,160,0.35)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  // Star spikes.
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[n, 3], [3, n]]) {
    const s = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    s.addColorStop(0, 'rgba(255,255,240,0.9)');
    s.addColorStop(1, 'rgba(255,255,240,0)');
    g.fillStyle = s;
    g.fillRect(n / 2 - w / 2, n / 2 - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Strength 0..1 for a scope at `lens` aiming along `aim`, seen from `viewer`. */
export function glintStrength(lens: Vec3, aim: Vec3, viewer: Vec3, scoped: boolean) {
  if (!scoped) return 0;
  const a = angleTo(lens, aim, viewer);
  if (a >= GLINT.cone) return 0;
  return Math.pow(1 - a / GLINT.cone, 1.5);
}

export class Glint {
  readonly sprite: THREE.Sprite;

  constructor(scene: THREE.Scene) {
    const mat = new THREE.SpriteMaterial({
      map: flareTexture(), color: 0xffffff, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false,
    });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    scene.add(this.sprite);
  }

  /** `clear`: no solid cover between the lens and the viewer. */
  update(lens: THREE.Vector3, strength: number, viewer: THREE.Vector3, clear: boolean, time: number) {
    const visible = strength > 0.001 && clear;
    this.sprite.visible = visible;
    if (!visible) return;
    const distance = lens.distanceTo(viewer);
    // About 1.3° across at full strength regardless of distance, so it reads at 150 m.
    const shimmer = 0.85 + 0.15 * Math.sin(time * 23) * Math.sin(time * 7.3);
    const size = distance * 0.023 * (0.35 + 0.65 * strength) * shimmer + 0.15;
    // Nudge toward the viewer so the rifle does not hide its own lens.
    this.sprite.position.copy(lens).lerp(viewer, Math.min(0.3, 0.35 / Math.max(distance, 0.5)));
    this.sprite.scale.set(size, size, 1);
    (this.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, 0.25 + strength);
  }

  dispose() {
    this.sprite.removeFromParent();
    (this.sprite.material as THREE.SpriteMaterial).map?.dispose();
    this.sprite.material.dispose();
  }
}
