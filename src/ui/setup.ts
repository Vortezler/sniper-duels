// Host chooses map and target score; the guest waits. Game Hub already handled names,
// lobbies and seats, so this is the only pre-match screen.
import { DEFAULT_TARGET, TARGET_SCORES } from '../shared/constants';
import type { MapChoice, Settings } from '../shared/types';

const MAPS: [MapChoice, string, string][] = [
  ['skyscrapers', 'Skyscrapers', 'Rooftops, beams and cranes. Long angles; the gaps are lethal.'],
  ['jungle', 'Jungle', 'Dense trees, cabins and a river. Ghillie suits for both players.'],
  ['desert', 'Desert Town', 'Adobe houses, a market street and a water tower.'],
  ['rotate', 'Rotate', 'A different map each round.'],
];

export class SetupPanel {
  readonly root = document.createElement('section');
  private choice: Settings = { map: 'skyscrapers', target: DEFAULT_TARGET };
  onStart?: (s: Settings) => void;
  private wait?: HTMLParagraphElement;

  constructor(parent: HTMLElement, host: boolean, hostName: string, dev: boolean) {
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
      this.root.append(p);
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
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'button';
    start.id = 'start-match';
    start.textContent = 'Start match';
    start.onclick = () => this.onStart?.({ ...this.choice });
    this.root.append(maps, score, start);
    parent.append(this.root);
  }

  set hidden(v: boolean) {
    this.root.hidden = v;
  }

  /** The guest learns the host's name once connected. */
  setHostName(name: string) {
    if (this.wait) this.wait.textContent = `Waiting for ${name} to choose the map and score…`;
  }
}
