// Rifle skins. Each one repaints the rifle's own texture: the skin's pattern is worked out in
// the shader from the model's position (in metres along the rifle, so it does not swim as the
// rifle moves), multiplied by the texture's brightness so the model keeps its detail. Some
// skins glow. The order of SKINS is part of the network protocol: add new ones at the end.
import * as THREE from 'three';

export interface Skin {
  id: string;
  name: string;
  /** CSS background for the picker swatch. */
  swatch: string;
  /** Which pattern in the shader. */
  pattern: number;
  colors: [number, number, number, number];
  /** Pattern size: repeats per metre. */
  scale: number;
  metal: number;
  rough: number;
  /** Glow colour and strength for glowing parts of the pattern. */
  glow?: [number, number];
}

export const SKINS: Skin[] = [
  { id: 'factory', name: 'Factory', swatch: 'linear-gradient(135deg,#3a3a33 0 50%,#6b4a2b 50%)', pattern: 0, colors: [0, 0, 0, 0], scale: 1, metal: 0, rough: 0 },
  { id: 'woodland', name: 'Woodland', swatch: 'radial-gradient(circle at 30% 30%,#2f3d22 20%,transparent 21%),radial-gradient(circle at 70% 60%,#5b4630 22%,transparent 23%),#55683a', pattern: 1, colors: [0x66803f, 0x34482a, 0x7a5c3a, 0x23241c], scale: 9, metal: 0, rough: 0.85 },
  { id: 'arctic', name: 'Arctic', swatch: 'radial-gradient(circle at 35% 40%,#9aa4ad 22%,transparent 23%),radial-gradient(circle at 70% 70%,#5d6770 15%,transparent 16%),#e8edf0', pattern: 1, colors: [0xe6ebef, 0xaab4bc, 0x6e7880, 0xd0d8de], scale: 8, metal: 0, rough: 0.7 },
  { id: 'sandstorm', name: 'Sandstorm', swatch: 'repeating-linear-gradient(60deg,#c9a46a 0 6px,#8a6a3e 6px 9px,#d8bc8a 9px 14px)', pattern: 2, colors: [0xcfae78, 0x8a6a3e, 0xe2c896, 0x6e5230], scale: 14, metal: 0, rough: 0.75 },
  { id: 'urban', name: 'Urban Digital', swatch: 'conic-gradient(#5a6068 25%,#8b939b 0 50%,#3a3f45 0 75%,#a9b1b8 0) 0 0/10px 10px', pattern: 3, colors: [0x5a6068, 0x8b939b, 0x33383e, 0xadb5bc], scale: 40, metal: 0.05, rough: 0.7 },
  { id: 'tiger', name: 'Tiger', swatch: 'repeating-linear-gradient(110deg,#e07a1f 0 7px,#151210 7px 10px)', pattern: 2, colors: [0xe8841f, 0x141210, 0xf2a040, 0x141210], scale: 11, metal: 0, rough: 0.6 },
  { id: 'crimson', name: 'Crimson', swatch: 'radial-gradient(circle at 40% 40%,#c0182a,#3a070c)', pattern: 4, colors: [0xc01a2c, 0x2a0508, 0xe8323f, 0x000000], scale: 5, metal: 0.1, rough: 0.35 },
  { id: 'gilded', name: 'Gilded', swatch: 'linear-gradient(135deg,#7a5a14,#f5d36a 45%,#b8882a 60%,#fff0b0)', pattern: 5, colors: [0xf2c14e, 0xb3801f, 0xfff3b8, 0x000000], scale: 60, metal: 0.1, rough: 0.3, glow: [0xffd070, 0.35] },
  { id: 'neon', name: 'Neon Circuit', swatch: 'linear-gradient(90deg,transparent 45%,#22f0ff 45% 55%,transparent 55%),linear-gradient(0deg,transparent 45%,#ff2bd6 45% 55%,transparent 55%),#0b0d14', pattern: 6, colors: [0x0d1018, 0x1a1f2c, 0x22f0ff, 0xff2bd6], scale: 18, metal: 0.1, rough: 0.4, glow: [0xffffff, 1.6] },
  { id: 'ember', name: 'Ember', swatch: 'radial-gradient(circle at 30% 60%,#ff7a1a 8%,transparent 30%),radial-gradient(circle at 70% 30%,#ffb02a 6%,transparent 25%),#1c1512', pattern: 7, colors: [0x1d1714, 0x2e2420, 0xff6a14, 0xffc04a], scale: 6, metal: 0.05, rough: 0.6, glow: [0xffffff, 1.4] },
  { id: 'glacier', name: 'Glacier', swatch: 'linear-gradient(160deg,#e9f6ff,#8cc7ea 50%,#3f7fb0)', pattern: 8, colors: [0xe6f6ff, 0x9fd2ee, 0x5a9ccc, 0xffffff], scale: 5, metal: 0.05, rough: 0.2, glow: [0xbfe8ff, 0.3] },
  { id: 'nebula', name: 'Nebula', swatch: 'radial-gradient(circle at 70% 30%,#fff 1px,transparent 2px),radial-gradient(circle at 30% 70%,#c04cff,transparent 55%),radial-gradient(circle at 70% 60%,#2a6cff,transparent 50%),#0a0820', pattern: 9, colors: [0x0b0922, 0x7a2cd0, 0x2a5cff, 0xffffff], scale: 5, metal: 0.05, rough: 0.4, glow: [0xffffff, 1.2] },
  { id: 'toxic', name: 'Toxic', swatch: 'repeating-linear-gradient(45deg,#1a1a1a 0 6px,#b6ff2a 6px 12px)', pattern: 10, colors: [0x1a1a1a, 0x9be81c, 0xc8ff3a, 0x000000], scale: 12, metal: 0.05, rough: 0.5, glow: [0xb6ff2a, 0.5] },
];

export const skinIndex = (id: string) => Math.max(0, SKINS.findIndex(s => s.id === id));

// Value noise and fbm, then one pattern per skin (chosen at compile time).
const GLSL = /* glsl */ `
float skHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skHash(i), skHash(i + vec3(1,0,0)), f.x), mix(skHash(i + vec3(0,1,0)), skHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(skHash(i + vec3(0,0,1)), skHash(i + vec3(1,0,1)), f.x), mix(skHash(i + vec3(0,1,1)), skHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float skFbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * skNoise(p); p *= 2.03; a *= 0.5; } return v; }
// rgb: colour, a: glow amount (0..1)
vec4 skinPattern(vec3 p) {
  vec4 o = vec4(skC0, 0.0);
#if SKIN_PATTERN == 1
  float n = skFbm(p), m = skFbm(p * 1.7 + 11.0);
  o.rgb = n < 0.42 ? skC0 : n < 0.55 ? skC1 : skC2;
  if (m > 0.68) o.rgb = skC3;
#elif SKIN_PATTERN == 2
  float w = sin(p.z * 6.2831 + skFbm(p * 0.6) * 9.0 + p.y * 3.0);
  o.rgb = w > 0.55 ? skC1 : mix(skC0, skC2, skFbm(p * 0.5));
#elif SKIN_PATTERN == 3
  vec3 c = floor(p);
  float n = skFbm(c * 0.08) + skHash(c) * 0.25;
  o.rgb = n < 0.45 ? skC0 : n < 0.6 ? skC1 : n < 0.72 ? skC2 : skC3;
#elif SKIN_PATTERN == 4
  float n = skFbm(p + vec3(0.0, 0.0, p.z * 0.4));
  o.rgb = mix(skC1, mix(skC0, skC2, smoothstep(0.55, 0.8, n)), smoothstep(0.28, 0.5, n));
#elif SKIN_PATTERN == 5
  float brushed = skNoise(vec3(p.x * 0.05, p.y * 2.0, p.z * 0.05)) * 0.5 + skNoise(p * vec3(0.02, 1.5, 0.02)) * 0.5;
  o.rgb = mix(skC1, skC0, brushed);
  o.rgb = mix(o.rgb, skC2, smoothstep(0.7, 0.95, skFbm(p * 0.08)));
  o.a = 1.0;
#elif SKIN_PATTERN == 6
  vec2 g = abs(fract(p.zy) - 0.5);
  float lane = skHash(floor(p * vec3(1.0, 1.0, 0.25)));
  float line = (lane > 0.5 ? step(0.44, g.y) : step(0.46, g.x)) * step(0.35, skHash(floor(p * 0.5)));
  float node = step(length(fract(p.zy) - 0.5), 0.12) * step(0.8, skHash(floor(p) + 3.0));
  o.rgb = mix(skC0, skC1, skNoise(p * 0.3));
  vec3 glowC = mix(skC2, skC3, step(0.6, skHash(floor(p * 0.25) + 7.0)));
  float on = max(line, node);
  o.rgb = mix(o.rgb, glowC, on);
  o.a = on;
#elif SKIN_PATTERN == 7
  float n = skFbm(p);
  float vein = 1.0 - smoothstep(0.0, 0.05, abs(n - 0.5));
  o.rgb = mix(skC0, skC1, skNoise(p * 3.0));
  vec3 hot = mix(skC2, skC3, vein);
  o.rgb = mix(o.rgb, hot, vein);
  o.a = vein;
#elif SKIN_PATTERN == 8
  float n = skFbm(p + vec3(p.y * 0.5));
  o.rgb = mix(skC2, mix(skC1, skC0, smoothstep(0.45, 0.75, n)), smoothstep(0.2, 0.5, n));
  float crack = 1.0 - smoothstep(0.0, 0.025, abs(skNoise(p * 2.0) - 0.5));
  o.rgb = mix(o.rgb, skC3, crack * 0.8);
  o.a = crack * 0.5;
#elif SKIN_PATTERN == 9
  float n = skFbm(p), m = skFbm(p * 0.7 + 5.0);
  o.rgb = mix(skC0, skC1, smoothstep(0.45, 0.75, n));
  o.rgb = mix(o.rgb, skC2, smoothstep(0.5, 0.8, m) * 0.8);
  float star = step(0.985, skHash(floor(p * 9.0)));
  o.rgb = mix(o.rgb, skC3, star);
  o.a = star + smoothstep(0.65, 0.85, n) * 0.25;
#elif SKIN_PATTERN == 10
  float s = step(0.5, fract((p.z + p.y) * 0.5));
  float drip = smoothstep(0.55, 0.7, skFbm(p * 0.6 + vec3(0.0, p.y * 2.0, 0.0)));
  o.rgb = mix(skC0, skC1, s * 0.9);
  o.rgb = mix(o.rgb, skC2, drip);
  o.a = drip;
#endif
  return o;
}
`;

const cache = new Map<string, THREE.Material>();

/**
 * The rifle's material repainted with a skin. `metres` converts the mesh's own units to
 * metres. Cached per skin and source material, shared between rifles.
 */
export function skinMaterial(source: THREE.Material, skin: Skin, metres: number): THREE.Material {
  if (skin.pattern === 0) return source;
  const key = skin.id + ':' + source.uuid;
  let m = cache.get(key);
  if (m) return m;
  const mat = (source as THREE.MeshStandardMaterial).clone();
  const c = (i: number) => new THREE.Color(skin.colors[i]);
  const uniforms = {
    skC0: { value: c(0) }, skC1: { value: c(1) }, skC2: { value: c(2) }, skC3: { value: c(3) },
    skScale: { value: skin.scale * metres }, skMetal: { value: skin.metal }, skRough: { value: skin.rough },
    skGlow: { value: new THREE.Color(skin.glow?.[0] ?? 0) }, skGlowAmount: { value: skin.glow?.[1] ?? 0 },
  };
  mat.defines = { ...mat.defines, SKIN_PATTERN: skin.pattern };
  mat.customProgramCacheKey = () => 'skin-' + skin.pattern;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vSkinPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvSkinPos = position;');
    shader.fragmentShader = `varying vec3 vSkinPos;
uniform vec3 skC0, skC1, skC2, skC3, skGlow;
uniform float skScale, skMetal, skRough, skGlowAmount;
${GLSL}
` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
vec4 skinP = skinPattern(vSkinPos * skScale);
float skLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = skinP.rgb * clamp(0.6 + skLum * 1.2, 0.6, 1.2);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = skMetal;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = skRough;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += skinP.rgb * skGlow * skinP.a * skGlowAmount;`);
  };
  mat.userData.shared = true;
  cache.set(key, mat);
  m = mat;
  return m;
}
