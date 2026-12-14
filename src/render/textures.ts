// Procedural canvas textures for every map material: no image files, nothing to download.
import * as THREE from 'three';
import type { Mat } from '../maps/types';

type Paint = (g: CanvasRenderingContext2D, n: number, rand: () => number) => void;

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function speckle(g: CanvasRenderingContext2D, n: number, rand: () => number, base: string, colors: string[], count: number, size = 2) {
  g.fillStyle = base;
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    const s = size * (0.5 + rand());
    g.fillRect(rand() * n, rand() * n, s, s);
  }
}

function blotches(g: CanvasRenderingContext2D, n: number, rand: () => number, colors: string[], count: number, r: number) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    g.globalAlpha = 0.15 + rand() * 0.2;
    const x = rand() * n, y = rand() * n, rr = r * (0.4 + rand());
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) {
      g.beginPath();
      g.arc(x + dx, y + dy, rr, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
}

const paints: Record<Exclude<Mat, 'invisible'>, [Paint, number]> = {
  concrete: [(g, n, r) => { speckle(g, n, r, '#a9a59e', ['#9b978f', '#b6b2ab', '#8e8a83'], 1400); blotches(g, n, r, ['#8a867f', '#c0bcb4'], 14, 18); }, 4],
  roof: [(g, n, r) => speckle(g, n, r, '#6f6c68', ['#5d5a56', '#85827c', '#4c4a47', '#96918a'], 3200, 2), 3],
  metal: [(g, n, r) => {
    g.fillStyle = '#9aa1a6'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += 2) { g.fillStyle = `rgba(255,255,255,${r() * 0.08})`; g.fillRect(0, y, n, 1); }
    g.fillStyle = 'rgba(40,45,50,0.5)';
    for (let x = 0; x < n; x += n / 4) g.fillRect(x, 0, 2, n);
  }, 2],
  rust: [(g, n, r) => { speckle(g, n, r, '#8a4f2c', ['#6e3b1f', '#a5643a', '#5a2f18'], 1600, 3); blotches(g, n, r, ['#4a2814', '#b8743f'], 20, 14); }, 2],
  facade: [(g, n, r) => {
    // Two floors of two windows per tile: 6 m.
    g.fillStyle = '#b7b0a3'; g.fillRect(0, 0, n, n);
    speckle(g, n, r, 'rgba(0,0,0,0)', ['#aaa396', '#c3bcaf'], 600);
    for (let fy = 0; fy < 2; fy++) for (let fx = 0; fx < 2; fx++) {
      const x = fx * n / 2 + n * 0.09, y = fy * n / 2 + n * 0.12, w = n * 0.32, h = n * 0.26;
      g.fillStyle = '#5d6266'; g.fillRect(x - 3, y - 3, w + 6, h + 6);
      const lit = r() < 0.15;
      g.fillStyle = lit ? '#e8d9a0' : r() < 0.5 ? '#2c3a48' : '#3b4d5e';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, w, h * 0.35);
      g.fillStyle = '#5d6266'; g.fillRect(x + w / 2 - 1, y, 2, h);
    }
  }, 6],
  glass: [(g, n) => {
    const grad = g.createLinearGradient(0, 0, n, n);
    grad.addColorStop(0, '#5f86a6'); grad.addColorStop(0.5, '#a6c3d6'); grad.addColorStop(1, '#4a6d8a');
    g.fillStyle = grad; g.fillRect(0, 0, n, n);
    g.fillStyle = '#3d4b55';
    for (let i = 0; i <= 4; i++) { g.fillRect(i * n / 4 - 2, 0, 4, n); g.fillRect(0, i * n / 4 - 2, n, 4); }
  }, 6],
  wood: [(g, n, r) => {
    g.fillStyle = '#7b5a3a'; g.fillRect(0, 0, n, n);
    for (let x = 0; x < n; x += n / 8) {
      g.fillStyle = `hsl(28, ${35 + r() * 15}%, ${26 + r() * 12}%)`; g.fillRect(x + 1, 0, n / 8 - 2, n);
      for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(30,18,8,0.25)'; g.fillRect(x + r() * n / 8, 0, 1, n); }
    }
  }, 2],
  plank: [(g, n, r) => {
    g.fillStyle = '#6d4f33'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += n / 8) {
      g.fillStyle = `hsl(30, ${30 + r() * 15}%, ${30 + r() * 12}%)`; g.fillRect(0, y + 1, n, n / 8 - 2);
      g.fillStyle = 'rgba(20,12,6,0.6)'; g.fillRect(r() * n, y, 2, n / 8);
    }
  }, 2.4],
  adobe: [(g, n, r) => { speckle(g, n, r, '#c9a27a', ['#bb946c', '#d6b08a', '#b18a63'], 1800, 3); blotches(g, n, r, ['#a97f58', '#ddb994'], 24, 20); }, 4],
  plaster: [(g, n, r) => { speckle(g, n, r, '#ddd3c2', ['#d1c6b4', '#e8dfd0', '#c7bba7'], 1500, 3); blotches(g, n, r, ['#c4b69f'], 16, 22); }, 4],
  sand: [(g, n, r) => {
    speckle(g, n, r, '#d8b77f', ['#ccab72', '#e2c38d', '#c19e66'], 2600, 2);
    g.strokeStyle = 'rgba(150,110,60,0.18)'; g.lineWidth = 2;
    for (let y = 0; y < n; y += n / 10) { g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= n; x += 8) g.lineTo(x, y + Math.sin(x * 0.09 + y) * 3); g.stroke(); }
  }, 6],
  dirt: [(g, n, r) => { speckle(g, n, r, '#7a5f42', ['#6b523a', '#8a6d4d', '#5c4632', '#958063'], 2800, 3); }, 4],
  grass: [(g, n, r) => { speckle(g, n, r, '#4f7a35', ['#44692d', '#5a8a3c', '#3c5f27', '#6b9446'], 3600, 2); blotches(g, n, r, ['#3a5a26', '#6f9848'], 18, 22); }, 5],
  mud: [(g, n, r) => { speckle(g, n, r, '#4f3d2a', ['#433424', '#5d4832', '#3a2c1f'], 2400, 3); }, 4],
  bark: [(g, n, r) => {
    g.fillStyle = '#76593f'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 70; i++) { g.fillStyle = r() < 0.5 ? 'rgba(30,20,12,0.5)' : 'rgba(120,95,70,0.35)'; g.fillRect(r() * n, 0, 1 + r() * 3, n); }
  }, 2],
  rock: [(g, n, r) => { speckle(g, n, r, '#86807a', ['#77716b', '#958f88', '#6a645e'], 2000, 3); blotches(g, n, r, ['#5f5953', '#a39d95'], 26, 16); }, 5],
  tile: [(g, n, r) => {
    g.fillStyle = '#9c4a2e'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += n / 8) for (let x = 0; x < n; x += n / 8) {
      const off = (y / (n / 8)) % 2 ? n / 16 : 0;
      g.fillStyle = `hsl(16, ${45 + r() * 15}%, ${32 + r() * 10}%)`;
      g.fillRect(x + off + 1, y + 1, n / 8 - 2, n / 8 - 3);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + off, y + n / 8 - 3, n / 8, 2);
    }
  }, 2],
  cloth: [(g, n) => {
    for (let x = 0; x < n; x += n / 8) { g.fillStyle = (x / (n / 8)) % 2 ? '#f2ead8' : '#c9b48c'; g.fillRect(x, 0, n / 8, n); }
  }, 2],
  brick: [(g, n, r) => {
    g.fillStyle = '#7a6a5c'; g.fillRect(0, 0, n, n);
    const h = n / 16, w = n / 8;
    for (let y = 0; y < n; y += h) for (let x = -w; x < n; x += w) {
      const off = (y / h) % 2 ? w / 2 : 0;
      g.fillStyle = `hsl(10, ${40 + r() * 15}%, ${30 + r() * 10}%)`; g.fillRect(x + off + 1, y + 1, w - 2, h - 2);
    }
  }, 2],
  asphalt: [(g, n, r) => speckle(g, n, r, '#3c3d40', ['#333437', '#46474a', '#2c2d30'], 3000, 2), 4],
  snow: [(g, n, r) => { speckle(g, n, r, '#eef3f7', ['#e2e9f0', '#f8fbfd', '#d6dfe8'], 2200, 2); blotches(g, n, r, ['#cfd9e4', '#ffffff'], 18, 22); }, 5],
  ice: [(g, n, r) => {
    speckle(g, n, r, '#b9d6e6', ['#a9cadd', '#c9e2ef', '#9fc1d6'], 900, 3);
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1;
    for (let i = 0; i < 14; i++) { g.beginPath(); let x = r() * n, y = r() * n; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  }, 6],
  stone: [(g, n, r) => {
    speckle(g, n, r, '#9a948a', ['#8c867c', '#a8a298', '#7f796f'], 1600, 2);
    g.fillStyle = 'rgba(40,36,30,0.45)';
    for (let y = 0; y < n; y += n / 4) { g.fillRect(0, y, n, 2); const off = (y / (n / 4)) % 2 ? n / 6 : 0; for (let x = off; x < n; x += n / 3) g.fillRect(x, y, 2, n / 4); }
    blotches(g, n, r, ['#6f7a5a', '#5f5a50'], 10, 14);
  }, 3],
  gravel: [(g, n, r) => speckle(g, n, r, '#6e6862', ['#5a5550', '#857e76', '#4a4642', '#9a928a'], 4200, 3), 3],
  container: [(g, n, r) => {
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, n, n);
    for (let x = 0; x < n; x += n / 16) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, n / 32, n); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + n / 32, 0, 2, n); }
    blotches(g, n, r, ['#7a4a2a', '#9a9a9a'], 10, 10);
  }, 2.5],
  glow: [(g, n, r) => speckle(g, n, r, '#ffd890', ['#ffe6b0', '#ffc870'], 400, 3), 2],

};

const cache = new Map<Mat, THREE.MeshLambertMaterial>();

export function materialFor(mat: Mat): THREE.MeshLambertMaterial {
  let m = cache.get(mat);
  if (m) return m;
  const n = mat === 'facade' || mat === 'glass' ? 256 : 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!;
  const [paint] = paints[mat as Exclude<Mat, 'invisible'>] ?? paints.concrete;
  paint(g, n, seeded(mat.length * 977 + mat.charCodeAt(0)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  if (mat === 'glass') { m.transparent = false; m.emissive = new THREE.Color(0x0b1520); }
  if (mat === 'glow') { m.emissive = new THREE.Color(0xffb050); m.emissiveIntensity = 1.4; }
  if (mat === 'snow') m.emissive = new THREE.Color(0x10141a);
  m.userData.shared = true;
  cache.set(mat, m);
  return m;
}

/** Metres covered by one repeat of the material's texture. */
export const textureScale = (mat: Mat) => (paints[mat as Exclude<Mat, 'invisible'>] ?? paints.concrete)[1];
