// Scope overlay with drop marks. Mark positions come from the rifle constants and the
// current field of view, so they stay right after retuning either.
import { RIFLE } from '../shared/constants';
import { holdAngle } from '../sim/ballistics';

/** Pixels below the centre where a target at `distance` sits when held on the drop mark. */
export function dropMarkOffset(distance: number, verticalFovRad: number, viewportHeight: number) {
  return (Math.tan(holdAngle(distance)) / Math.tan(verticalFovRad / 2)) * (viewportHeight / 2);
}

export class ScopeOverlay {
  readonly canvas = document.createElement('canvas');
  private key = '';

  constructor(parent: HTMLElement) {
    this.canvas.className = 'scope';
    this.canvas.hidden = true;
    parent.append(this.canvas);
  }

  update(zoom: number, fov: number, width: number, height: number) {
    this.canvas.hidden = zoom === 0;
    if (zoom === 0) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const key = [zoom, fov.toFixed(5), width, height, ratio].join();
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas;
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
    const g = c.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const cx = width / 2, cy = height / 2, r = Math.min(width, height) * 0.47;
    g.clearRect(0, 0, width, height);
    // Black outside the lens, soft dark rim inside it.
    g.fillStyle = '#000';
    g.beginPath();
    g.rect(0, 0, width, height);
    g.arc(cx, cy, r, 0, Math.PI * 2, true);
    g.fill();
    const rim = g.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
    rim.addColorStop(0, 'rgba(0,0,0,0)');
    rim.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = rim;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    // Reticle: thick outer posts, fine centre cross.
    g.fillStyle = '#050505';
    const post = 3, gap = r * 0.18;
    g.fillRect(cx - r, cy - post / 2, r - gap, post);
    g.fillRect(cx + gap, cy - post / 2, r - gap, post);
    g.fillRect(cx - post / 2, cy - r, post, r - gap);
    g.fillRect(cx - post / 2, cy + gap * 2.2, post, r - gap * 2.2);
    g.fillRect(cx - gap, cy - 0.5, gap * 2, 1);
    g.fillRect(cx - 0.5, cy - gap, 1, gap * 2.2);
    // Drop marks.
    g.font = '11px system-ui, sans-serif';
    g.textBaseline = 'middle';
    // Marks for every distance; labels only where there is room (at 4× the near marks sit
    // close together), keeping the farthest.
    let lastLabel = Infinity;
    for (const d of [...RIFLE.dropMarks].reverse()) {
      const y = cy + dropMarkOffset(d, fov, height);
      const w = d === RIFLE.dropMarks[0] ? 22 : 14;
      g.fillRect(cx - w / 2, y - 0.75, w, 1.5);
      if (lastLabel - y >= 12 && y - cy >= 8) {
        g.fillStyle = 'rgba(10,10,10,0.9)';
        g.fillText(String(d), cx + w / 2 + 4, y);
        g.fillStyle = '#050505';
        lastLabel = y;
      }
    }
    g.fillText(`${RIFLE.zooms[zoom]}×`, cx + r * 0.62, cy + r * 0.62);
  }
}
