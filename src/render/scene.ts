// Builds the visible map: merged solids per material, instanced plants, water, sky and light.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapDef, Mat, Plant, Ramp, Solid } from '../maps/types';
import { materialFor, textureScale } from './textures';

/** World-planar UVs: textures line up across neighbouring blocks and keep their scale. */
function worldUV(geo: THREE.BufferGeometry, scale: number) {
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ny >= nx && ny >= nz) { u = x; v = z; }
    else if (nx >= nz) { u = z; v = y; }
    else { u = x; v = y; }
    uv[i * 2] = u / scale;
    uv[i * 2 + 1] = v / scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/**
 * Map colours tint the material texture. They are read as plain 0–1 factors (not sRGB) so a
 * mid tint like 0x8a9098 shades the texture gently instead of darkening it to a quarter.
 */
const tintOf = (hex: number | undefined) => new THREE.Color().setHex(hex ?? 0xffffff, THREE.LinearSRGBColorSpace);

function tint(geo: THREE.BufferGeometry, color: THREE.Color) {
  const n = geo.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

function wedge(r: Ramp) {
  // Vertices of the wedge in local space (bottom at y = 0).
  const pts: number[][] = [];
  const hw = r.w / 2, hd = r.d / 2;
  const top = (x: number, z: number) => (r.up === 'N' ? z < 0 : r.up === 'S' ? z > 0 : r.up === 'E' ? x > 0 : x < 0);
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  for (const [x, z] of corners) pts.push([x, 0, z]);
  for (const [x, z] of corners) pts.push([x, top(x, z) ? r.h : 0, z]);
  const tri = (a: number, b: number, c: number) => [...pts[a], ...pts[b], ...pts[c]];
  const faces = [
    ...tri(0, 2, 1), ...tri(0, 3, 2), // bottom
    ...tri(4, 5, 6), ...tri(4, 6, 7), // slope
    ...tri(0, 1, 5), ...tri(0, 5, 4), ...tri(1, 2, 6), ...tri(1, 6, 5),
    ...tri(2, 3, 7), ...tri(2, 7, 6), ...tri(3, 0, 4), ...tri(3, 4, 7),
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
  geo.computeVertexNormals();
  // Drop degenerate triangles (zero-height sides) by leaving them: they render nothing.
  geo.translate(r.x, r.y, r.z);
  return geo;
}

const jitter = (seed: number) => {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

export function solidGeometry(s: Solid, index: number) {
  let geo: THREE.BufferGeometry = s.kind === 'cyl'
    ? new THREE.CylinderGeometry(s.w / 2, s.w / 2, s.h, Math.max(8, Math.min(20, Math.round(s.w * 6))))
    : new THREE.BoxGeometry(s.w, s.h, s.d);
  geo = geo.toNonIndexed();
  if (s.tilt) geo.rotateX(s.tilt);
  geo.rotateY(s.rot ?? 0);
  geo.translate(s.x, s.y + s.h / 2, s.z);
  const c = tintOf(s.color);
  const j = 0.92 + jitter(index + s.x * 3.1 + s.z * 1.7) * 0.16;
  c.multiplyScalar(j);
  tint(geo, c);
  worldUV(geo, textureScale(s.mat));
  return geo;
}

function mergeByMaterial(solids: Solid[], ramps: Ramp[], shadows: boolean) {
  const groups = new Map<Mat, THREE.BufferGeometry[]>();
  const push = (mat: Mat, g: THREE.BufferGeometry) => {
    if (mat === 'invisible') return;
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat)!.push(g);
  };
  solids.forEach((s, i) => push(s.mat, solidGeometry(s, i)));
  ramps.forEach((r, i) => {
    const g = wedge(r);
    tint(g, tintOf(r.color).multiplyScalar(0.94 + jitter(i) * 0.1));
    worldUV(g, textureScale(r.mat));
    push(r.mat, g);
  });
  const out: THREE.Mesh[] = [];
  for (const [mat, list] of groups) {
    const merged = mergeGeometries(list.map(g => { g.deleteAttribute('uv1'); return g; }), false);
    list.forEach(g => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materialFor(mat));
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.name = 'solids-' + mat;
    out.push(mesh);
  }
  return out;
}

// ------------------------------------------------------------------ plants

function blob(geos: THREE.BufferGeometry[], r: number, x: number, y: number, z: number, sy = 1, detail = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  geos.push(g.toNonIndexed());
}

/** Unit-sized plant shapes (size 1 m), scaled per instance. Colour comes from the instance. */
function plantShape(kind: Plant['kind']): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'bush':
      blob(geos, 0.42, 0, 0.42, 0, 0.85);
      blob(geos, 0.3, 0.28, 0.3, 0.1, 0.9);
      blob(geos, 0.3, -0.25, 0.32, -0.12, 0.9);
      break;
    case 'tree':
      blob(geos, 0.26, 0, 0.74, 0, 0.75, 1);
      blob(geos, 0.2, 0.18, 0.66, 0.1, 0.8);
      blob(geos, 0.2, -0.17, 0.68, -0.08, 0.8);
      blob(geos, 0.17, 0.02, 0.88, -0.05, 0.8);
      break;
    case 'palm':
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const g = new THREE.ConeGeometry(0.07, 0.5, 4, 1);
        g.rotateZ(Math.PI / 2 + 0.35);
        g.translate(0.24, 0, 0);
        g.rotateY(a);
        g.translate(0, 0.95, 0);
        geos.push(g.toNonIndexed());
      }
      blob(geos, 0.07, 0, 0.95, 0, 1);
      break;
    case 'fern':
      for (let i = 0; i < 6; i++) {
        const g = new THREE.ConeGeometry(0.1, 0.7, 3, 1);
        g.rotateZ(0.9);
        g.translate(0.25, 0.25, 0);
        g.rotateY((i / 6) * Math.PI * 2);
        geos.push(g.toNonIndexed());
      }
      break;
    case 'reeds':
      for (let i = 0; i < 9; i++) {
        const g = new THREE.ConeGeometry(0.03, 1, 3, 1);
        g.translate(Math.cos(i * 2.4) * 0.25 * (i % 3) / 2, 0.5, Math.sin(i * 2.4) * 0.25 * (i % 3) / 2);
        geos.push(g.toNonIndexed());
      }
      break;
    case 'pine':
      for (const [r, y, h] of [[0.3, 0.3, 0.42], [0.24, 0.5, 0.36], [0.17, 0.68, 0.3], [0.1, 0.84, 0.24]]) {
        const g = new THREE.ConeGeometry(r, h, 7, 1);
        g.translate(0, y + h / 2 - 0.08, 0);
        geos.push(g.toNonIndexed());
      }
      break;
    case 'cactus': {
      const body = new THREE.CylinderGeometry(0.1, 0.12, 1, 7);
      body.translate(0, 0.5, 0);
      geos.push(body.toNonIndexed());
      for (const side of [-1, 1]) {
        const arm = new THREE.CylinderGeometry(0.06, 0.06, 0.35, 6);
        arm.translate(side * 0.2, 0.55 + side * 0.08, 0);
        geos.push(arm.toNonIndexed());
        const join = new THREE.CylinderGeometry(0.05, 0.05, 0.14, 6);
        join.rotateZ(Math.PI / 2);
        join.translate(side * 0.13, 0.42 + side * 0.08, 0);
        geos.push(join.toNonIndexed());
      }
      break;
    }
  }
  for (const g of geos) g.deleteAttribute('uv');
  const merged = mergeGeometries(geos, false)!;
  geos.forEach(g => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

const plantColors: Record<Plant['kind'], number> = {
  bush: 0x3f6b2c, tree: 0x355e27, palm: 0x4f7d34, fern: 0x4c7f35, reeds: 0x7d8a45, cactus: 0x5d7f3f, pine: 0x2c4a33,
};

function plants(list: Plant[], shadows: boolean) {
  const out: THREE.InstancedMesh[] = [];
  const kinds = [...new Set(list.map(p => p.kind))];
  for (const kind of kinds) {
    const items = list.filter(p => p.kind === kind);
    const geo = plantShape(kind);
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color();
    items.forEach((p, i) => {
      const spin = jitter(p.x * 7.3 + p.z * 3.1) * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
      mesh.setMatrixAt(i, m);
      color.set(p.color ?? plantColors[kind]).multiplyScalar(0.85 + jitter(i * 1.37 + p.z) * 0.3);
      mesh.setColorAt(i, color);
    });
    mesh.castShadow = shadows && kind !== 'reeds' && kind !== 'fern';
    mesh.receiveShadow = true;
    mesh.name = 'plants-' + kind;
    out.push(mesh);
  }
  return out;
}

// ------------------------------------------------------------------ sky and light

function sky(top: number, bottom: number) {
  const geo = new THREE.SphereGeometry(900, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vDir; void main(){ float h = clamp(vDir.y * 1.6 + 0.08, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.7)), 1.0);\n#include <colorspace_fragment>\n}',
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

export interface MapScene {
  group: THREE.Group;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Mesh;
  dispose(): void;
}

export function buildMapScene(map: MapDef, scene: THREE.Scene, shadows = true): MapScene {
  const group = new THREE.Group();
  group.name = 'map-' + map.id;
  const env = map.env;
  scene.fog = new THREE.Fog(env.fog, env.fogNear, env.fogFar);
  scene.background = new THREE.Color(env.skyBottom);
  const skyMesh = sky(env.skyTop, env.skyBottom);
  group.add(skyMesh);
  const hemi = new THREE.HemisphereLight(env.ambient, env.ambientGround, env.ambientIntensity);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(env.sunColor, env.sunIntensity);
  const d = new THREE.Vector3(env.sun.x, env.sun.y, env.sun.z).normalize();
  sun.userData.dir = d;
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -55;
  cam.right = cam.top = 55;
  cam.near = 1;
  cam.far = 400;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  group.add(sun, sun.target);

  for (const mesh of mergeByMaterial(map.solids, map.ramps, shadows)) group.add(mesh);
  for (const mesh of mergeByMaterial(map.decor, [], false)) { mesh.receiveShadow = false; group.add(mesh); }
  for (const mesh of plants(map.plants, shadows)) group.add(mesh);
  for (const w of map.water) {
    const geo = new THREE.PlaneGeometry(w.w, w.d, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhongMaterial({ color: w.color, transparent: true, opacity: 0.78, shininess: 90, specular: 0x667788 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(w.x, w.y, w.z);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  scene.add(group);
  return {
    group, sun, hemi, sky: skyMesh,
    dispose() {
      scene.remove(group);
      group.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) if (!m.userData.shared) m.dispose();
      });
      sun.dispose();
    },
  };
}

/** Keeps the shadow frustum centred on the camera. */
export function followSun(ms: MapScene, at: THREE.Vector3) {
  const d = ms.sun.userData.dir as THREE.Vector3;
  const snap = 2;
  const x = Math.round(at.x / snap) * snap, z = Math.round(at.z / snap) * snap;
  ms.sun.target.position.set(x, at.y, z);
  ms.sun.position.set(x + d.x * 150, at.y + d.y * 150, z + d.z * 150);
  ms.sky.position.copy(at);
}
