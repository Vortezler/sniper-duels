// Host chooses map, target score and bots; guests wait. Game Hub already handled names,
// lobbies and seats, so this is the only pre-match screen.
import { DEFAULT_TARGET, MAX_BOTS, TARGET_SCORES } from '../shared/constants';
import type { MapChoice, Settings } from '../shared/types';
import { SkinPicker } from './skin-picker';
import { ScopePicker } from './scope-picker';

const MAPS: [MapChoice, string, string][] = [
  ['skyscrapers', 'Skyscrapers', 'Rooftops, beams and cranes. Long angles; the gaps are lethal.'],
  ['jungle', 'Jungle', 'Dense trees, cabins and a river. Ghillie suits for everyone.'],
  ['desert', 'Desert Town', 'Adobe houses, a market street and a water tower.'],
  ['harbour', 'Frozen Harbour', 'Snowy docks, container stacks and an icebreaker locked in the bay.'],
  ['canyon', 'Red Canyon', 'Mesas, cliff trails and rope bridges over a dry riverbed.'],
  ['temple', 'Moonlit Temple', 'A stepped pyramid and ruins by night, lit by braziers.'],
  ['railyard', 'Rail Yard', 'Trains, a footbridge over the tracks and a dusk sky.'],
  ['rotate', 'Rotate', 'A different map each round.'],
];

export class SetupPanel {
  readonly root = document.createElement('section');
  private choice: Settings;
  onStart?: (s: Settings) => void;
  private wait?: HTMLParagraphElement;
  private players = document.createElement('p');
  private minBots: number;

  /** `offline`: no people to wait for, so at least one bot. */
  /** Everyone picks their own rifle skin here, host or not. */
  readonly skins: SkinPicker;
  /** And their own scope. */
  readonly scopes: ScopePicker;

  constructor(parent: HTMLElement, host: boolean, hostName: string, dev: boolean, offline = false, skin = 'factory', scope = 'standard') {
    this.skins = new SkinPicker(skin);
    this.scopes = new ScopePicker(scope);
    this.minBots = offline ? 1 : 0;
    this.choice = { map: 'skyscrapers', target: DEFAULT_TARGET, bots: offline ? 1 : 0, weather: true, overlap: false };
    this.players.className = 'setup-players';
    this.root.className = 'panel setup';
    this.root.setAttribute('aria-labelledby', 'setup-title');
    const title = document.createElement('h1');
    title.id = 'setup-title';
    title.textContent = 'Sniper Duels';
    this.root.append(title);
    if (!host) {
      const p = document.createElement('p');
      p.className = 'setup-wait';
      this.wait = p;
      this.setHostName(hostName);
      this.root.append(p, this.players, this.skins.root, this.scopes.root);
      parent.append(this.root);
      return;
    }
    const maps = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Map';
    maps.append(legend);
    const options = dev ? [...MAPS, ['range', 'Test Range', 'Flat gray-box range (development only).'] as [MapChoice, string, string]] : MAPS;
    for (const [id, name, hint] of options) {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'map';
      input.value = id;
      input.checked = id === this.choice.map;
      input.onchange = () => { this.choice.map = id; };
      const text = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = name;
      const small = document.createElement('small');
      small.textContent = hint;
      text.append(strong, small);
      label.append(input, text);
      maps.append(label);
    }
    const score = document.createElement('fieldset');
    const legend2 = document.createElement('legend');
    legend2.textContent = 'First to';
    score.append(legend2);
    const row = document.createElement('div');
    row.className = 'score-row';
    for (const n of TARGET_SCORES) {
      const label = document.createElement('label');
      label.className = 'pill';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'target';
      input.value = String(n);
      input.checked = n === this.choice.target;
      input.onchange = () => { this.choice.target = n; };
      label.append(input, document.createTextNode(String(n)));
      row.append(label);
    }
    score.append(row);
    // Bots: any number up to the cap, on top of the people.
    const bots = document.createElement('fieldset');
    const legend3 = document.createElement('legend');
    legend3.textContent = 'Bots';
    const stepper = document.createElement('div');
    stepper.className = 'stepper';
    const less = document.createElement('button');
    const more = document.createElement('button');
    less.type = more.type = 'button';
    less.className = more.className = 'secondary';
    less.textContent = '−';
    more.textContent = '+';
    less.setAttribute('aria-label', 'Fewer bots');
    more.setAttribute('aria-label', 'More bots');
    const count = document.createElement('output');
    count.id = 'bot-count';
    const show = () => {
      count.textContent = String(this.choice.bots);
      less.disabled = this.choice.bots <= this.minBots;
      more.disabled = this.choice.bots >= MAX_BOTS;
    };
    less.onclick = () => { this.choice.bots = Math.max(this.minBots, this.choice.bots - 1); show(); };
    more.onclick = () => { this.choice.bots = Math.min(MAX_BOTS, this.choice.bots + 1); show(); };
    show();
    stepper.append(less, count, more);
    bots.append(legend3, stepper);
    // Weather: random events on or off, and whether two can happen at once.
    const weather = document.createElement('fieldset');
    const legend4 = document.createElement('legend');
    legend4.textContent = 'Weather';
    const wbox = document.createElement('div');
    wbox.className = 'weather-options';
    const check = (id: string, text: string, hint: string, on: boolean, change: (v: boolean) => void) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.checked = on;
      input.onchange = () => change(input.checked);
      const span = document.createElement('span');
      span.textContent = text + ' ';
      const small = document.createElement('small');
      small.textContent = hint;
      span.append(small);
      label.append(input, span);
      wbox.append(label);
      return input;
    };
    let overlap: HTMLInputElement | null = null;
    check('weather-on', 'Random weather events', 'Wind that pushes bullets; fog, rain, blizzards and sandstorms that hide players.', true, v => {
      this.choice.weather = v;
      if (overlap) overlap.disabled = !v;
    });
    overlap = check('weather-overlap', 'Events can overlap', 'Say, a gale in the fog.', false, v => { this.choice.overlap = v; });
    weather.append(legend4, wbox);
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'button';
    start.id = 'start-match';
    start.textContent = 'Start match';
    start.onclick = () => this.onStart?.({ ...this.choice });
    this.root.append(this.players, maps, score, bots, weather, this.skins.root, this.scopes.root, start);
    parent.append(this.root);
  }

  set hidden(v: boolean) {
    this.root.hidden = v;
  }

  /** The guest learns the host's name once connected. */
  setHostName(name: string) {
    if (this.wait) this.wait.textContent = `Waiting for ${name} to choose the map, score and bots…`;
  }

  /** Who is in: the people (marking any not connected yet). */
  setPlayers(names: string[]) {
    this.players.textContent = names.length > 1 ? `Players: ${names.join(', ')}` : '';
    this.players.hidden = names.length <= 1;
  }
}
