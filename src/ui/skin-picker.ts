// Rifle skin picker: a grid of swatches (radio buttons underneath, so it works with the
// keyboard and screen readers). Used on the setup screen and the pause screen.
import { SKINS } from '../render/skins';

let made = 0;

export class SkinPicker {
  readonly root = document.createElement('fieldset');
  private inputs = new Map<string, HTMLInputElement>();
  onPick?: (id: string) => void;

  constructor(current: string) {
    this.root.className = 'skins';
    const legend = document.createElement('legend');
    legend.textContent = 'Rifle skin';
    const grid = document.createElement('div');
    grid.className = 'skin-grid';
    const group = 'skin-' + ++made;
    for (const s of SKINS) {
      const label = document.createElement('label');
      label.className = 'skin-choice';
      label.title = s.name;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = group;
      input.value = s.id;
      input.checked = s.id === current;
      input.onchange = () => { if (input.checked) this.onPick?.(s.id); };
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = s.swatch;
      swatch.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'skin-name';
      name.textContent = s.name;
      label.append(input, swatch, name);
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
