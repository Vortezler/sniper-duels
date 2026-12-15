// Weather on screen: thicker fog and dimmer light, rain, snow and sand that blow with the
// wind, wind-blown dust so the wind can be seen, and lightning in rainstorms. Precipitation
// is drawn on the GPU: each drop's position comes from its seed and the time, wrapped in a box
// that follows the camera, so nothing is updated per drop on the CPU.
import * as THREE from 'three';
import type { Environment as MapEnv } from '../maps/types';
import { visibility, WEATHER, type WeatherKind, type WeatherView } from '../shared/weather';
import type { MapScene } from './scene';

const vertex = `
attribute vec3 seed;
attribute float tail;
uniform float uTime, uStreak, uSize, uScale, uWobble;
uniform vec3 uCam, uBox, uVel;
varying float vFade;
void main() {
  vec3 base = seed * uBox + uVel * uTime;
  base.x += sin(uTime * 1.7 + seed.y * 37.0) * uWobble;
  base.z += cos(uTime * 1.3 + seed.x * 41.0) * uWobble;
  vec3 h = mod(base - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec3 p = h - uVel * uStreak * tail;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(h - uCam);
  vFade = smoothstep(uBox.x * 0.5, uBox.x * 0.3, d) * smoothstep(0.4, 1.4, d);
  gl_PointSize = clamp(uSize * uScale / max(0.1, -mv.z), 1.0, 14.0);
}`;

const fragment = `
uniform vec3 uColor;
uniform float uOpacity, uRound;
varying float vFade;
void main() {
  float a = uOpacity * vFade;
  if (uRound > 0.5) a *= smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5));
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

interface Layer {
  object: THREE.Points | THREE.LineSegments;
  material: THREE.ShaderMaterial;
  count: number;
  lines: boolean;
}

function layer(count: number, lines: boolean, box: [number, number, number], o: { size?: number; streak?: number; color: number; wobble?: number }): Layer {
  const per = lines ? 2 : 1;
  const seeds = new Float32Array(count * per * 3), tails = new Float32Array(count * per);
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < per; k++) {
      seeds.set(s, (i * per + k) * 3);
      tails[i * per + k] = k;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * per * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('tail', new THREE.BufferAttribute(tails, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 }, uStreak: { value: o.streak ?? 0 }, uSize: { value: o.size ?? 0.05 }, uScale: { value: 600 },
      uWobble: { value: o.wobble ?? 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...box) },
      uVel: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(o.color) }, uOpacity: { value: 0 },
      uRound: { value: lines ? 0 : 1 },
    },
  });
  material.allowOverride = false;
  const object = lines ? new THREE.LineSegments(geo, material) : new THREE.Points(geo, material);
  object.frustumCulled = false;
  object.renderOrder = 8;
  object.visible = false;
  return { object, material, count, lines };
}

const luminance = (c: number) => {
  const col = new THREE.Color(c);
  return 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b;
};

export class WeatherFX {
  readonly group = new THREE.Group();
  private rain = layer(9000, true, [40, 26, 40], { streak: 0.035, color: 0xa9b8c8 });
  private snow = layer(14000, false, [34, 20, 34], { size: 0.11, color: 0xffffff, wobble: 0.6 });
  private sand = layer(12000, false, [36, 16, 36], { size: 0.07, color: 0xc89a5e, wobble: 0.4 });
  private dust = layer(900, true, [60, 14, 60], { streak: 0.07, color: 0xe8e0cc });
  private map: MapScene | null = null;
  private env: MapEnv | null = null;
  private skyTop = new THREE.Color();
  private skyBottom = new THREE.Color();
  private flash = 0;
  private nextFlash = 6;
  /** Called with the delay until its thunder is heard. */
  onLightning?: (delay: number) => void;

  constructor(scene: THREE.Scene) {
    for (const l of [this.rain, this.snow, this.sand, this.dust]) this.group.add(l.object);
    scene.add(this.group);
  }

  /** A new map: remember its clear-weather fog, light and sky. */
  setMap(ms: MapScene, env: MapEnv) {
    this.map = ms;
    this.env = env;
    const u = (ms.sky.material as THREE.ShaderMaterial).uniforms;
    this.skyTop.copy(u.top.value);
    this.skyBottom.copy(u.bottom.value);
    this.flash = 0;
  }

  /**
   * `scale`: pixels per metre at 1 m away (viewport height / (2 tan(fov / 2))).
   * Returns how far you can see now.
   */
  update(dt: number, w: WeatherView, scene: THREE.Scene, cam: THREE.Vector3, scale: number, time: number) {
    const strength = (k: WeatherKind) => w.events.find(e => e.kind === k)?.strength ?? 0;
    const wind = new THREE.Vector3(w.wind.x, 0, w.wind.z);
    const speed = wind.length();
    const set = (l: Layer, s: number, vel: THREE.Vector3, opacity: number) => {
      l.object.visible = s > 0.01;
      if (!l.object.visible) return;
      const u = l.material.uniforms;
      u.uTime.value = time;
      u.uCam.value.copy(cam);
      u.uVel.value.copy(vel);
      u.uScale.value = scale;
      u.uOpacity.value = opacity * Math.min(1, 0.3 + s);
      l.object.geometry.setDrawRange(0, Math.ceil(l.count * s) * (l.lines ? 2 : 1));
    };
    set(this.rain, strength('rain'), new THREE.Vector3(wind.x, -24, wind.z), 0.42);
    set(this.snow, strength('blizzard'), new THREE.Vector3(wind.x * 1.1, -2.6, wind.z * 1.1), 0.85);
    set(this.sand, strength('sandstorm'), new THREE.Vector3(wind.x * 1.3, -0.4, wind.z * 1.3), 0.55);
    set(this.dust, Math.min(1, speed / 10), new THREE.Vector3(wind.x * 1.4, -0.3, wind.z * 1.4), 0.2);

    const env = this.env, ms = this.map;
    if (!env || !ms) return Infinity;
    // Fog toward the weather's colour (darker on a dark map), closer in as visibility falls.
    const vis = visibility(w);
    const bright = Math.max(0.15, Math.min(1, luminance(env.skyBottom) * 1.6));
    const fogColor = new THREE.Color(env.fog);
    let mix = 0, light = 1;
    const target = new THREE.Color(0, 0, 0);
    let total = 0;
    for (const e of w.events) {
      const info = WEATHER[e.kind];
      light *= 1 - (1 - info.light) * e.strength;
      if (!Number.isFinite(info.visibility)) continue;
      target.add(new THREE.Color(info.fog).multiplyScalar(bright * e.strength));
      total += e.strength;
      mix = Math.max(mix, e.strength);
    }
    if (total > 0) fogColor.lerp(target.multiplyScalar(1 / total), mix);
    // Lightning in a rainstorm: a double flash, thunder a moment later.
    const rain = strength('rain');
    this.flash = Math.max(0, this.flash - dt * 6);
    if (rain > 0.6) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.flash = 1;
        window.setTimeout(() => { this.flash = Math.max(this.flash, 0.8); }, 140);
        this.nextFlash = 7 + Math.random() * 10;
        this.onLightning?.(0.6 + Math.random() * 2.2);
      }
    } else this.nextFlash = Math.max(this.nextFlash, 4);
    const fog = scene.fog as THREE.Fog;
    fog.color.copy(fogColor);
    fog.far = Math.min(env.fogFar, vis);
    fog.near = Math.min(env.fogNear, vis * 0.08);
    if (scene.background instanceof THREE.Color) scene.background.set(env.skyBottom).lerp(fogColor, mix);
    const u = (ms.sky.material as THREE.ShaderMaterial).uniforms;
    u.top.value.copy(this.skyTop).lerp(fogColor, mix);
    u.bottom.value.copy(this.skyBottom).lerp(fogColor, Math.min(1, mix * 1.2));
    const boost = 1 + this.flash * 2.5;
    ms.hemi.intensity = env.ambientIntensity * light * boost;
    ms.sun.intensity = env.sunIntensity * light * light;
    if (this.flash > 0) u.top.value.lerp(new THREE.Color(0xdde4ff), this.flash * 0.7);
    return vis;
  }

  dispose() {
    this.group.removeFromParent();
    for (const l of [this.rain, this.snow, this.sand, this.dust]) {
      l.object.geometry.dispose();
      l.material.dispose();
    }
  }
}
