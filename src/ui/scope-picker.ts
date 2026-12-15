// Scope picker: a thumbnail of each reticle with its name and what it is good at (radio
// buttons underneath, for the keyboard and screen readers). On the setup and pause screens.
import { DEG } from '../shared/constants';
import { SCOPES, scopeZoom } from '../shared/scopes';
import { drawScope } from './scope';

let made = 0;

export class ScopePicker {
  readonly root = document.createElement('fieldset');
  private inputs = new Map<string, HTMLInputElement>();
  onPick?: (id: string) => void;

  constructor(current: string) {
    this.root.className = 'scopes';
    const legend = document.createElement('legend');
    legend.textContent = 'Scope';
    const grid = document.createElement('div');
    grid.className = 'scope-grid';
    const group = 'scope-' + ++made;
    for (const s of SCOPES) {
      const label = document.createElement('label');
      label.className = 'scope-choice';
      label.title = s.hint;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = group;
      input.value = s.id;
      input.checked = s.id === current;
      input.onchange = () => { if (input.checked) this.onPick?.(s.id); };
      const thumb = document.createElement('canvas');
      thumb.className = 'scope-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      const w = 72, h = 54, ratio = Math.min(2, window.devicePixelRatio || 1);
      thumb.width = w * ratio;
      thumb.height = h * ratio;
      const g = thumb.getContext('2d')!;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      // A view of a sky and a ground, as if looking through it at its top power.
      g.fillStyle = s.thermal ? '#2a2a2a' : s.night ? '#2f5a2a' : '#9fb5c9';
      g.fillRect(0, 0, w, h);
      g.fillStyle = s.thermal ? '#444' : s.night ? '#3f7a36' : '#7c8a5c';
      g.fillRect(0, h * 0.56, w, h);
      const fov = 2 * Math.atan(Math.tan(37.5 * DEG) / scopeZoom(s, s.zooms.length));
      const layer = document.createElement('canvas');
      layer.width = thumb.width;
      layer.height = thumb.height;
      const lg = layer.getContext('2d')!;
      lg.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawScope(lg, s, s.zooms.length, w, h, fov, false);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(layer, 0, 0);
      const text = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = s.name;
      const small = document.createElement('small');
      small.textContent = s.hint;
      text.append(strong, small);
      label.append(input, thumb, text);
      grid.append(label);
      this.inputs.set(s.id, input);
    }
    this.root.append(legend, grid);
  }

  set(id: string) {
    const input = this.inputs.get(id);
    if (input) input.checked = true;
  }
}
