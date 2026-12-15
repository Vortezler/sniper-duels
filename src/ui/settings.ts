// Pause screen: click to play, settings saved in this browser, controls and leaving.
import { SKINS } from '../render/skins';
import { SkinPicker } from './skin-picker';
import { ScopePicker } from './scope-picker';
import { SCOPES } from '../shared/scopes';
export interface Prefs {
  sensitivity: number;
  scopedSensitivity: number;
  fov: number;
  volume: number;
  /** Go full screen (and lock browser keys where allowed) when play starts. */
  fullscreen: boolean;
  /** Rifle skin id (see SKINS). */
  skin: string;
  /** Scope id (see SCOPES). */
  scope: string;
}

const KEY = 'sniper-duels-settings';
const defaults: Prefs = { sensitivity: 1, scopedSensitivity: 1, fov: 75, volume: 0.8, fullscreen: true, skin: 'factory', scope: 'standard' };

export function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const num = (x: unknown, lo: number, hi: number, d: number) =>
      typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
    return {
      sensitivity: num(v.sensitivity, 0.1, 5, defaults.sensitivity),
      scopedSensitivity: num(v.scopedSensitivity, 0.1, 3, defaults.scopedSensitivity),
      fov: num(v.fov, 60, 100, defaults.fov),
      volume: num(v.volume, 0, 1, defaults.volume),
      fullscreen: typeof v.fullscreen === 'boolean' ? v.fullscreen : defaults.fullscreen,
      skin: SKINS.some(s => s.id === v.skin) ? v.skin : defaults.skin,
      scope: SCOPES.some(s => s.id === v.scope) ? v.scope : defaults.scope,
    };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(p: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ }
}

export class PausePanel {
  readonly root = document.createElement('section');
  private resume = document.createElement('button');
  readonly skins: SkinPicker;
  readonly scopes: ScopePicker;
  onResume?: () => void;
  onLeave?: () => void;
  onChange?: (p: Prefs) => void;

  constructor(parent: HTMLElement, public prefs: Prefs) {
    type NumKey = 'sensitivity' | 'scopedSensitivity' | 'fov' | 'volume';
    this.root.className = 'panel pause';
    const h = document.createElement('h2');
    h.textContent = 'Paused';
    this.resume.type = 'button';
    this.resume.className = 'button';
    this.resume.id = 'resume';
    this.resume.textContent = 'Click to play';
    this.resume.onclick = () => this.onResume?.();
    const form = document.createElement('div');
    form.className = 'settings';
    const slider = (label: string, key: NumKey, min: number, max: number, step: number, fmt: (v: number) => string) => {
      const row = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(this.prefs[key]);
      const value = document.createElement('output');
      value.textContent = fmt(this.prefs[key]);
      input.oninput = () => {
        this.prefs = { ...this.prefs, [key]: Number(input.value) };
        value.textContent = fmt(this.prefs[key]);
        savePrefs(this.prefs);
        this.onChange?.(this.prefs);
      };
      row.append(name, input, value);
      form.append(row);
    };
    slider('Mouse sensitivity', 'sensitivity', 0.1, 5, 0.05, v => v.toFixed(2));
    slider('Scoped sensitivity', 'scopedSensitivity', 0.1, 3, 0.05, v => v.toFixed(2) + '×');
    slider('Field of view', 'fov', 60, 100, 1, v => `${v}°`);
    slider('Volume', 'volume', 0, 1, 0.05, v => `${Math.round(v * 100)}%`);
    const full = document.createElement('label');
    full.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.prefs.fullscreen;
    box.onchange = () => {
      this.prefs = { ...this.prefs, fullscreen: box.checked };
      savePrefs(this.prefs);
      this.onChange?.(this.prefs);
    };
    const fullName = document.createElement('span');
    fullName.textContent = 'Full screen while playing';
    full.append(box, fullName);
    form.append(full);
    this.skins = new SkinPicker(this.prefs.skin);
    this.skins.onPick = id => {
      this.prefs = { ...this.prefs, skin: id };
      savePrefs(this.prefs);
      this.onChange?.(this.prefs);
    };
    form.append(this.skins.root);
    this.scopes = new ScopePicker(this.prefs.scope);
    this.scopes.onPick = id => {
      this.prefs = { ...this.prefs, scope: id };
      savePrefs(this.prefs);
      this.onChange?.(this.prefs);
    };
    form.append(this.scopes.root);
    const controls = document.createElement('p');
    controls.className = 'controls';
    controls.textContent = 'WASD move · Space jump · Shift crouch · C slide (while running) · Left click fire · Right click scope (each power of your scope, then off) · R reload · Esc pause.';
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.className = 'secondary';
    leave.textContent = 'Leave match';
    leave.onclick = () => this.onLeave?.();
    this.root.append(h, this.resume, form, controls, leave);
    parent.append(this.root);
  }

  set hidden(v: boolean) {
    this.root.hidden = v;
  }
}
