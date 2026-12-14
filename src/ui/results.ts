// End of match: winner, final score, and the way back to Game Hub.
export class ResultsPanel {
  readonly root = document.createElement('section');
  private title = document.createElement('h1');
  private score = document.createElement('p');
  private table = document.createElement('ol');
  private again = document.createElement('button');
  private change = document.createElement('button');
  private wait = document.createElement('p');
  onAgain?: () => void;
  onChange?: () => void;
  onLeave?: () => void;

  constructor(parent: HTMLElement, host: boolean, exitUrl: string, exitLabel = 'Back to Game Hub') {
    this.root.className = 'panel results';
    this.root.hidden = true;
    this.score.className = 'results-score';
    this.table.className = 'results-table';
    this.again.type = this.change.type = 'button';
    this.again.className = 'button';
    this.again.id = 'play-again';
    this.again.textContent = 'Play again';
    this.change.className = 'secondary';
    this.change.textContent = 'Change settings';
    this.again.onclick = () => this.onAgain?.();
    this.change.onclick = () => this.onChange?.();
    this.wait.textContent = 'The host can start another match.';
    const back = document.createElement('a');
    back.className = 'secondary';
    back.href = exitUrl;
    back.textContent = exitLabel;
    back.onclick = event => {
      event.preventDefault();
      this.onLeave?.();
    };
    const actions = document.createElement('div');
    actions.className = 'actions';
    if (host) actions.append(this.again, this.change);
    actions.append(back);
    this.root.append(this.title, this.score, this.table);
    if (!host) this.root.append(this.wait);
    this.root.append(actions);
    parent.append(this.root);
  }

  show(winner: number, names: string[], me: number, score: number[]) {
    this.root.hidden = false;
    this.title.textContent = winner === me ? 'Victory' : 'Defeat';
    if (names.length === 2 && me >= 0) {
      this.score.textContent = `${names[me]} ${score[me]} – ${score[1 - me]} ${names[1 - me]}`;
      this.table.hidden = true;
      return;
    }
    this.score.textContent = `${names[winner] ?? 'Nobody'} wins with ${score[winner] ?? 0} rounds.`;
    const order = names.map((_, i) => i).sort((a, b) => score[b] - score[a] || a - b);
    this.table.replaceChildren(...order.map(i => {
      const li = document.createElement('li');
      const n = document.createElement('span');
      n.textContent = names[i];
      const v = document.createElement('span');
      v.textContent = String(score[i]);
      li.append(n, v);
      if (i === me) li.className = 'me';
      return li;
    }));
    this.table.hidden = false;
  }

  hide() {
    this.root.hidden = true;
  }
}
