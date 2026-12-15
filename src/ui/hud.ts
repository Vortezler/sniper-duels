// Score, health, ammo, timer, banners and hit markers. Names are always set with
// textContent. There are never name tags or outlines on players.
import { RIFLE } from '../shared/constants';
import type { RoundView } from '../shared/types';
import { WEATHER, type WeatherKind, type WeatherView } from '../shared/weather';

/** Seconds a hit direction arc stays up. */
const HIT_TIME = 2.2;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement) {
  const e = document.createElement(tag);
  e.className = className;
  parent?.append(e);
  return e;
}

export class Hud {
  readonly root: HTMLDivElement;
  private nameA: HTMLSpanElement;
  private nameB: HTMLSpanElement;
  private score: HTMLSpanElement;
  private sub: HTMLDivElement;
  private banner: HTMLDivElement;
  private bannerSmall: HTMLDivElement;
  private cross: HTMLDivElement;
  private marker: HTMLDivElement;
  private health: HTMLDivElement;
  private healthBar: HTMLDivElement;
  private ammo: HTMLDivElement;
  private ammoState: HTMLDivElement;
  private status: HTMLDivElement;
  private damage: HTMLDivElement;
  private replay: HTMLDivElement;
  private feed: HTMLDivElement;
  private spectate: HTMLDivElement;
  private markerT = 0;
  private damageT = 0;
  private pips: HTMLSpanElement[] = [];
  private hitsBox: HTMLDivElement;
  private hits: { x: number; z: number; t: number; el: HTMLDivElement }[] = [];
  private weatherBox: HTMLDivElement;
  private weatherNews: HTMLDivElement;
  private newsT = 0;
  private seen = new Set<WeatherKind>();
  private weatherKey = '';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', parent);
    const top = el('div', 'hud-top', this.root);
    const line = el('div', 'hud-scoreline', top);
    this.nameA = el('span', 'hud-name', line);
    this.score = el('span', 'hud-score', line);
    this.nameB = el('span', 'hud-name', line);
    this.sub = el('div', 'hud-sub', top);
    this.banner = el('div', 'hud-banner', this.root);
    this.bannerSmall = el('div', 'hud-banner-small', this.root);
    this.cross = el('div', 'hud-cross', this.root);
    el('span', 'hud-dot', this.cross);
    this.marker = el('div', 'hud-marker', this.root);
    const bl = el('div', 'hud-health', this.root);
    this.health = el('div', 'hud-health-value', bl);
    const bar = el('div', 'hud-health-bar', bl);
    this.healthBar = el('div', 'hud-health-fill', bar);
    const br = el('div', 'hud-ammo', this.root);
    this.ammo = el('div', 'hud-pips', br);
    for (let i = 0; i < RIFLE.magazine; i++) this.pips.push(el('span', 'hud-pip', this.ammo));
    this.ammoState = el('div', 'hud-ammo-state', br);
    this.status = el('div', 'hud-status', this.root);
    this.status.setAttribute('role', 'status');
    this.damage = el('div', 'hud-damage', this.root);
    this.hitsBox = el('div', 'hud-hits', this.root);
    this.weatherBox = el('div', 'hud-weather', this.root);
    this.weatherNews = el('div', 'hud-weather-news', this.root);
    this.replay = el('div', 'hud-replay', this.root);
    this.replay.textContent = 'Replay';
    this.feed = el('div', 'hud-feed', this.root);
    this.spectate = el('div', 'hud-spectate', this.root);
  }

  setStatus(text: string) {
    this.status.textContent = text;
    this.status.hidden = !text;
  }

  hitMarker(head: boolean) {
    this.marker.classList.toggle('head', head);
    this.markerT = head ? 0.5 : 0.3;
  }

  hurt() {
    this.damageT = 0.6;
  }

  /** A hit from a shooter at (x, z): an arc around the middle points toward them for a while. */
  hurtFrom(x: number, z: number) {
    const same = this.hits.find(h => Math.hypot(h.x - x, h.z - z) < 4);
    if (same) { same.t = HIT_TIME; same.x = x; same.z = z; return; }
    if (this.hits.length >= 6) this.hits.shift()!.el.remove();
    this.hits.push({ x, z, t: HIT_TIME, el: el('div', 'hud-hit', this.hitsBox) });
  }

  /** Points the hit arcs from where you stand and look (yaw 0 faces -z, positive turns right). */
  private updateHits(dt: number, at: { x: number; z: number; yaw: number }) {
    this.hits = this.hits.filter(h => {
      h.t -= dt;
      if (h.t <= 0) { h.el.remove(); return false; }
      const toward = Math.atan2(h.x - at.x, -(h.z - at.z));
      h.el.style.transform = `rotate(${(toward - at.yaw).toFixed(4)}rad)`;
      h.el.style.opacity = String(Math.min(1, h.t / 0.6));
      return true;
    });
  }

  /** What the weather is doing, the wind relative to your view, and news of a new event. */
  private updateWeather(dt: number, w: WeatherView, yaw: number, live: boolean) {
    const present = new Set(w.events.filter(e => e.strength > 0.02).map(e => e.kind));
    for (const k of present) {
      if (!this.seen.has(k) && live) {
        this.weatherNews.textContent = WEATHER[k].arrives;
        this.newsT = 3.5;
      }
    }
    this.seen = present;
    this.newsT = Math.max(0, this.newsT - dt);
    this.weatherNews.style.opacity = this.newsT > 0 ? '1' : '0';
    const speed = Math.hypot(w.wind.x, w.wind.z);
    const names = [...present].map(k => WEATHER[k].name);
    // The arrow shows where the wind blows: up is away from you, right is to your right.
    const toward = Math.atan2(w.wind.x, -w.wind.z);
    const key = names.join() + '|' + Math.round(speed) + '|' + Math.round((toward - yaw) * 30);
    if (key === this.weatherKey) return;
    this.weatherKey = key;
    const lines: HTMLElement[] = [];
    if (names.length) {
      const l = el('div', 'hud-weather-line');
      l.textContent = names.join(' · ');
      lines.push(l);
    }
    if (speed >= 1) {
      const l = el('div', 'hud-weather-line');
      const arrow = el('span', 'hud-wind-arrow', l);
      arrow.textContent = '↑';
      arrow.style.transform = `rotate(${(toward - yaw).toFixed(3)}rad)`;
      const text = el('span', '', l);
      text.textContent = `Wind ${Math.round(speed)} m/s`;
      l.setAttribute('aria-label', `Wind ${Math.round(speed)} metres per second`);
      lines.push(l);
    }
    this.weatherBox.replaceChildren(...lines);
  }

  update(dt: number, s: {
    names: string[]; me: number; round: RoundView | null; hp: number; ammo: number; reloadLeft: number;
    boltLeft: number; zoom: number; spreadPx: number; alive: boolean; replay: boolean; banner: string; small: string;
    /** Players still up this round, and in it. */
    left: number; playing: number;
    feed: string[]; spectating: string;
    /** Where you stand and look, for the hit arcs and the wind arrow. */
    view: { x: number; z: number; yaw: number };
    weather: WeatherView;
  }) {
    const r = s.round;
    this.root.hidden = !r || r.phase === 'setup';
    if (!r) return;
    const me = Math.max(0, s.me);
    if (s.names.length === 2) {
      // A duel: your name on the left.
      const other = 1 - me;
      this.nameA.textContent = s.names[me];
      this.nameB.textContent = s.names[other];
      this.score.textContent = `${r.score[me]} – ${r.score[other]}`;
    } else {
      // Free-for-all: your rounds, and whoever leads (or is closest behind you).
      let lead = -1;
      r.score.forEach((v, i) => { if (i !== me && (lead < 0 || v > r.score[lead])) lead = i; });
      this.nameA.textContent = s.names[me];
      this.score.textContent = `${r.score[me]} · ${lead >= 0 ? r.score[lead] : 0}`;
      this.nameB.textContent = lead >= 0 ? (r.score[lead] > r.score[me] ? 'Leader ' : 'Next ') + s.names[lead] : '';
    }
    const t = Math.max(0, Math.ceil(r.left));
    const clock = r.phase === 'live' ? ` · ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : '';
    const count = s.names.length > 2 && r.phase === 'live' ? ` · ${s.left} of ${s.playing} left` : '';
    this.sub.textContent = `Round ${r.number} · First to ${r.target}${clock}${count}`;
    this.feed.replaceChildren(...s.feed.map(line => { const d = el('div', 'hud-feed-line'); d.textContent = line; return d; }));
    this.spectate.textContent = s.spectating ? `Watching ${s.spectating}` : '';
    this.spectate.hidden = !s.spectating;
    this.health.textContent = String(Math.max(0, s.hp));
    this.healthBar.style.width = `${Math.max(0, s.hp)}%`;
    this.healthBar.classList.toggle('low', s.hp <= 50);
    this.pips.forEach((p, i) => p.classList.toggle('spent', i >= s.ammo));
    this.ammoState.textContent = s.reloadLeft > 0 ? 'Reloading' : s.boltLeft > 0 ? 'Bolt' : s.ammo === 0 ? 'Empty' : '';
    this.cross.hidden = s.zoom > 0 || !s.alive || s.replay;
    const size = Math.max(6, Math.min(160, s.spreadPx * 2));
    this.cross.style.width = this.cross.style.height = `${size}px`;
    this.banner.textContent = s.banner;
    this.banner.hidden = !s.banner;
    this.bannerSmall.textContent = s.small;
    this.bannerSmall.hidden = !s.small;
    this.replay.hidden = !s.replay;
    this.markerT = Math.max(0, this.markerT - dt);
    this.marker.style.opacity = String(Math.min(1, this.markerT * 5));
    this.damageT = Math.max(0, this.damageT - dt);
    this.damage.style.opacity = String(this.damageT);
    this.updateHits(dt, s.view);
    this.updateWeather(dt, s.weather, s.view.yaw, r.phase === 'live');
  }
}
