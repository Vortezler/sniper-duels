// Scope overlay: the view through the glass for each scope type, with drop marks. Mark
// positions come from the rifle constants and the current field of view, so they stay right
// after retuning either. The same drawing makes the picker's thumbnails.
import { RIFLE } from '../shared/constants';
import { holdAngle } from '../sim/ballistics';
import { scopeZoom, type ScopeDef } from '../shared/scopes';

/** Pixels below the centre where a target at `distance` sits when held on the drop mark. */
export function dropMarkOffset(distance: number, verticalFovRad: number, viewportHeight: number) {
  return (Math.tan(holdAngle(distance)) / Math.tan(verticalFovRad / 2)) * (viewportHeight / 2);
}

/** Pixels per radian near the centre of the view. */
const pxPerRad = (fov: number, h: number) => (h / 2) / Math.tan(fov / 2);

const COLORS: Record<ScopeDef['reticle'], string> = {
  duplex: '#050505', mildot: '#050505', fine: '#0a0a0a', dot: '#ff3426', chevron: '#ffb22e', thermal: '#f4f4f4', night: '#b6ff9a',
};

/**
 * Draws the scope view (housing and reticle) into a 2D context of `w`×`h` CSS pixels.
 * `fov`: the vertical field of view in radians while looking through it.
 */
export function drawScope(g: CanvasRenderingContext2D, s: ScopeDef, level: number, w: number, h: number, fov: number, labels = true) {
  const cx = w / 2, cy = h / 2;
  g.clearRect(0, 0, w, h);
  const color = COLORS[s.reticle];
  if (s.wide) {
    // A wide window of glass in a thick housing.
    const ww = Math.min(w * 0.9, h * 1.5), hh = Math.min(h * 0.82, ww * 0.68), r = hh * 0.18;
    const x0 = cx - ww / 2, y0 = cy - hh / 2;
    g.fillStyle = '#0b0c0d';
    g.beginPath();
    g.rect(0, 0, w, h);
    g.roundRect(x0, y0, ww, hh, r);
    g.fill('evenodd');
    const tint = g.createLinearGradient(x0, y0, x0 + ww, y0 + hh);
    const glass = s.reticle === 'dot' ? '110,150,190' : '200,150,70';
    tint.addColorStop(0, `rgba(${glass},0.12)`);
    tint.addColorStop(0.5, `rgba(${glass},0.03)`);
    tint.addColorStop(1, `rgba(${glass},0.14)`);
    g.fillStyle = tint;
    g.beginPath();
    g.roundRect(x0, y0, ww, hh, r);
    g.fill();
    g.strokeStyle = 'rgba(70,74,78,0.9)';
    g.lineWidth = Math.max(2, hh * 0.012);
    g.stroke();
  } else {
    const r = Math.min(w, h) * 0.47;
    g.fillStyle = '#000';
    g.beginPath();
    g.rect(0, 0, w, h);
    g.arc(cx, cy, r, 0, Math.PI * 2, true);
    g.fill();
    const rim = g.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
    rim.addColorStop(0, 'rgba(0,0,0,0)');
    rim.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = rim;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  const r = Math.min(w, h) * 0.47;
  const k = pxPerRad(fov, h);
  const marks = RIFLE.dropMarks.map(d => ({ d, y: cy + dropMarkOffset(d, fov, h) }));
  const font = Math.max(8, Math.round(Math.min(w, h) / 70));
  g.font = `${font}px system-ui, sans-serif`;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.strokeStyle = color;
  /** Labels the marks that have room, keeping the farthest. */
  const label = (x: number, list: { d: number; y: number }[], text = (d: number) => String(d)) => {
    if (!labels) return;
    let last = Infinity;
    for (const m of [...list].reverse()) {
      if (last - m.y >= font + 1 && m.y - cy >= 8) { g.fillText(text(m.d), x, m.y); last = m.y; }
    }
  };
  switch (s.reticle) {
    case 'duplex':
    case 'thermal':
    case 'night': {
      const post = Math.max(2, r * 0.008), gap = r * 0.18;
      if (s.reticle === 'duplex') {
        g.fillRect(cx - r, cy - post / 2, r - gap, post);
        g.fillRect(cx + gap, cy - post / 2, r - gap, post);
        g.fillRect(cx - post / 2, cy - r, post, r - gap);
        g.fillRect(cx - post / 2, cy + gap * 2.2, post, r - gap * 2.2);
        g.fillRect(cx - gap, cy - 0.5, gap * 2, 1);
        g.fillRect(cx - 0.5, cy - gap, 1, gap * 2.2);
      } else {
        // Thermal and night: a cross with a gap and a ring, drawn bright.
        const gap2 = r * 0.035;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(cx - r * 0.55, cy); g.lineTo(cx - gap2, cy);
        g.moveTo(cx + gap2, cy); g.lineTo(cx + r * 0.55, cy);
        g.moveTo(cx, cy - r * 0.55); g.lineTo(cx, cy - gap2);
        g.moveTo(cx, cy + gap2); g.lineTo(cx, cy + r * 0.6);
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
        g.globalAlpha = 0.35;
        g.stroke();
        g.globalAlpha = 1;
        if (labels) {
          g.fillText(s.thermal ? 'WHT  ' + scopeZoom(s, level) + '×' : 'NV  ' + scopeZoom(s, level) + '×', cx - r * 0.6, cy - r * 0.68);
        }
      }
      for (const m of marks) {
        const wid = m.d === RIFLE.dropMarks[0] ? 22 : 14;
        g.fillRect(cx - wid / 2, m.y - 0.75, wid, 1.5);
      }
      label(cx + 15, marks);
      break;
    }
    case 'mildot': {
      // Thin cross over the whole lens, thick posts outside, a dot every 5 milliradians.
      const post = Math.max(2, r * 0.008), inner = r * 0.55;
      g.fillRect(cx - r, cy - 0.5, r * 2, 1);
      g.fillRect(cx - 0.5, cy - r, 1, r * 2);
      g.fillRect(cx - r, cy - post / 2, r - inner, post);
      g.fillRect(cx + inner, cy - post / 2, r - inner, post);
      g.fillRect(cx - post / 2, cy - r, post, r - inner);
      g.fillRect(cx - post / 2, cy + inner, post, r - inner);
      const step = 0.005 * k;
      if (step >= 5) {
        for (let i = 1; i * step < inner - 3; i++) {
          for (const [x, y] of [[cx + i * step, cy], [cx - i * step, cy], [cx, cy - i * step]]) {
            g.beginPath(); g.arc(x, y, Math.max(1.3, step * 0.14), 0, Math.PI * 2); g.fill();
          }
        }
      }
      g.lineWidth = 1.2;
      for (const m of marks) { g.beginPath(); g.arc(cx, m.y, 3.2, 0, Math.PI * 2); g.stroke(); }
      label(cx + 9, marks);
      break;
    }
    case 'fine': {
      g.fillRect(cx - r, cy - 0.5, r * 2, 1);
      g.fillRect(cx - 0.5, cy - r, 1, r * 2);
      g.beginPath(); g.arc(cx, cy, 1.8, 0, Math.PI * 2); g.fill();
      const thick = Math.max(3, r * 0.012), inner = r * 0.75;
      g.fillRect(cx - r, cy - thick / 2, r - inner, thick);
      g.fillRect(cx + inner, cy - thick / 2, r - inner, thick);
      g.fillRect(cx - thick / 2, cy + inner, thick, r - inner);
      for (const m of marks) g.fillRect(cx - 5, m.y - 0.5, 10, 1);
      label(cx + 9, marks);
      break;
    }
    case 'dot': {
      // Glowing red dot in a thin ring; faint drop dots under it.
      g.shadowColor = 'rgba(255,40,20,0.9)';
      g.shadowBlur = 8;
      g.beginPath(); g.arc(cx, cy, Math.max(2.2, h / 330), 0, Math.PI * 2); g.fill();
      g.lineWidth = 1.4;
      g.globalAlpha = 0.8;
      g.beginPath(); g.arc(cx, cy, Math.min(w, h) * 0.065, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 0.55;
      for (const m of marks) { g.beginPath(); g.arc(cx, m.y, 1.2, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
      g.shadowBlur = 0;
      break;
    }
    case 'chevron': {
      // Amber chevron: its tip is the aim point. Ticks for 100, 150 and 200 m under it.
      const size = Math.max(9, Math.min(w, h) * 0.022);
      g.shadowColor = 'rgba(255,170,40,0.8)';
      g.shadowBlur = 6;
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(cx - size, cy + size * 0.95);
      g.lineTo(cx, cy);
      g.lineTo(cx + size, cy + size * 0.95);
      g.stroke();
      g.shadowBlur = 0;
      g.lineWidth = 1.4;
      for (const m of marks) { g.beginPath(); g.moveTo(cx - 4, m.y); g.lineTo(cx + 4, m.y); g.stroke(); }
      g.fillRect(cx - r * 0.9, cy - 0.75, r * 0.45, 1.5);
      g.fillRect(cx + r * 0.45, cy - 0.75, r * 0.45, 1.5);
      label(cx + size + 6, marks, d => String(d / 100));
      break;
    }
  }
  if (labels) {
    g.fillStyle = s.reticle === 'thermal' || s.reticle === 'night' ? color : 'rgba(10,10,10,0.9)';
    if (s.reticle === 'dot' || s.reticle === 'chevron') g.fillStyle = 'rgba(230,230,230,0.75)';
    const at = s.wide ? [cx + Math.min(w * 0.9, h * 1.5) * 0.4, cy + Math.min(h * 0.82, Math.min(w * 0.9, h * 1.5) * 0.68) * 0.4] : [cx + r * 0.62, cy + r * 0.62];
    g.fillText(`${scopeZoom(s, level)}×`, at[0], at[1]);
  }
}

/** A tile of noise for the grain over thermal and night vision views. */
function grainTile() {
  const n = 192;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = Math.random() * 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = Math.random() < 0.5 ? 26 : 0;
  }
  g.putImageData(img, 0, 0);
  // Scan lines.
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < n; y += 3) g.fillRect(0, y, n, 1);
  return c.toDataURL();
}

/** The overlay reaches this far past each edge, so shaking it never shows a gap. */
const PAD = 40;

export class ScopeOverlay {
  readonly root = document.createElement('div');
  readonly canvas = document.createElement('canvas');
  private grain = document.createElement('div');
  private key = '';

  constructor(parent: HTMLElement) {
    this.root.className = 'scope';
    this.root.hidden = true;
    this.grain.className = 'scope-grain';
    this.grain.style.backgroundImage = `url(${grainTile()})`;
    this.root.append(this.grain, this.canvas);
    parent.append(this.root);
  }

  /** `shake`: offset of the scope in pixels (recoil and the bolt being worked). */
  update(scope: ScopeDef, level: number, fov: number, width: number, height: number, shake = { x: 0, y: 0, roll: 0 }) {
    this.root.hidden = level === 0;
    if (level === 0) return;
    this.root.style.transform = shake.x || shake.y || shake.roll
      ? `translate(${shake.x.toFixed(1)}px, ${shake.y.toFixed(1)}px) rotate(${shake.roll.toFixed(3)}rad)` : '';
    const grainy = !!(scope.thermal || scope.night);
    this.grain.hidden = !grainy;
    if (grainy) this.grain.style.backgroundPosition = `${Math.floor(Math.random() * 192)}px ${Math.floor(Math.random() * 192)}px`;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const key = [scope.id, level, fov.toFixed(5), width, height, ratio].join();
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas;
    c.width = Math.round((width + PAD * 2) * ratio);
    c.height = Math.round((height + PAD * 2) * ratio);
    const g = c.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, PAD * ratio, PAD * ratio);
    drawScope(g, scope, level, width, height, fov);
    g.fillStyle = scope.wide ? '#0b0c0d' : '#000';
    g.fillRect(-PAD, -PAD, width + PAD * 2, PAD);
    g.fillRect(-PAD, height, width + PAD * 2, PAD);
    g.fillRect(-PAD, 0, PAD, height);
    g.fillRect(width, 0, PAD, height);
  }
}
