// One match session in the page: rendering, input, and either the authoritative host
// simulation (with any bots) or a guest's prediction and interpolation. Free-for-all: slot 0
// is the host, then the other people, then bots.
import * as THREE from 'three';
import { DEG, DT, FOOTSTEP_RANGE, MAX_BOTS, NEAR_MISS_RADIUS, NET, PLAYER, RIFLE, ROUND, TICK_RATE } from './shared/constants';
import type { Command, GameEvent, MapId, PlayerView, RoundView, Settings, Vec3 } from './shared/types';
import type { Transport } from './net/transport';
import { LOCAL_HUBS } from './net/hub';
import { decodeCommands, decodeSnapshot, encodeCommands, encodeSnapshot, packetFits, type Snapshot } from './net/protocol';
import { getMap } from './maps';
import type { MapDef } from './maps/types';
import { PhysicsWorld } from './sim/physics';
import { aimDir, closestOnSegment, dist, scale, spreadAim, spreadFor } from './sim/ballistics';
import { blankPlayer, eyeOf, movePlayer, Sim, type SimPlayer } from './sim/world';
import { Bot } from './sim/bot';
import { buildMapScene, followSun, type MapScene } from './render/scene';
import { PlayerModel } from './render/player-model';
import { loadRifle, ViewModel } from './render/rifle';
import { SKINS, skinIndex } from './render/skins';
import { Glint, glintStrength } from './render/glint';
import { Effects, type Tracer } from './render/effects';
import { Audio } from './audio';
import { Input } from './input';
import { Hud } from './ui/hud';
import { ScopeOverlay } from './ui/scope';
import { SetupPanel } from './ui/setup';
import { ResultsPanel } from './ui/results';
import { loadPrefs, PausePanel, type Prefs, savePrefs } from './ui/settings';
import { glintFactor, scopeAt, scopeIndex, scopeLevels, scopeZoom, SCOPES, type ScopeDef } from './shared/scopes';
import { calmWeather, windPush, WEATHER_KINDS, type WeatherKind, type WeatherView } from './shared/weather';
import { WeatherFX } from './render/weather';

const r5 = (n: number) => Math.round(n * 100000) / 100000;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Replay { path: Vec3[]; length: number; round: number; by: number; victim: number; }
interface Buffered { t: number; players: PlayerView[]; }

/** What the host keeps for each guest. */
interface GuestState {
  key: string;
  slot: number;
  queue: Command[];
  last: Command | null;
  seq: number;
  fires: { id: number; yaw: number; pitch: number; seq: number }[];
  fireSeen: number;
  ack: number;
  rtt: number;
  lastPacket: number;
  /** Rifle skin the guest last told us. */
  skin: number;
  /** And their scope. */
  scope: number;
}

export interface GameOptions {
  transport: Transport;
  base: string;
  dev: boolean;
}

export class Game {
  readonly root: HTMLElement;
  private transport: Transport;
  private readonly host: boolean;
  /** This page's slot (the host is 0; a guest learns it from the snapshots, -1 until then). */
  private me: number;
  private dev: boolean;

  // Rendering.
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private mapScene: MapScene | null = null;
  private mapId: MapId | null = null;
  private map: MapDef | null = null;
  private models: PlayerModel[] = [];
  private view: ViewModel | null = null;
  private glint: Glint;
  private weatherFX: WeatherFX;
  /** Materials for the thermal scope: the world cool and grey, people white-hot. */
  private coolMat = new THREE.MeshLambertMaterial({ color: 0x6e6e6e, emissive: 0x2a2a2a });
  private hotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  private effects: Effects;
  private audio = new Audio();
  private input: Input;
  private hud: Hud;
  private scope: ScopeOverlay;
  private setup: SetupPanel;
  private results: ResultsPanel;
  private pause: PausePanel;
  private prefs: Prefs;
  private ended = false;
  private endedPanel: HTMLElement | null = null;

  // Look and controls.
  private yaw = 0;
  private pitch = 0;
  private wantZoom = 0;
  private fov = 75;
  private seq = 0;
  private crackedTracers = new WeakSet<Tracer>();

  // Shared view state.
  private names: string[];
  /** Per slot: rifle skin (index into SKINS). */
  private skins: number[] = [];
  /** Per slot: scope (index into SCOPES). */
  private scopes: number[] = [];
  /** The weather now (the host's simulation, or the last snapshot). */
  private weather: WeatherView = calmWeather();
  /** When my last shot went off (performance.now ms), for the recoil and bolt shake. */
  private shotAt = -1e9;
  private round: RoundView | null = null;
  private replay: Replay | null = null;
  private lastPhase = '';
  private lastCountdown = -1;
  private stepDist: number[] = [];
  private lastPos: Vec3[] = [];
  /** Kill feed: newest last. */
  private feed: { text: string; at: number }[] = [];
  /** Whom a dead player watches. */
  private watching = -1;
  private killer = -1;

  // Host.
  private sim: Sim | null = null;
  /** Computer players, each driving its own slot. */
  private bots: Bot[] = [];
  /** Per slot: the guest's key ('' for the host and bots). */
  private keys: string[] = [];
  private guests = new Map<string, GuestState>();
  private prev: Vec3[] = [];
  private rtt = 0.1;
  private lobbyTimer = 0;

  // Guest.
  private local: SimPlayer | null = null;
  private physics: PhysicsWorld | null = null;
  private pending: Command[] = [];
  private sentCommands: Command[] = [];
  private fires: { id: number; yaw: number; pitch: number; seq: number }[] = [];
  private lastEvent = 0;
  private matchId = -1;
  private seed = 0;
  private gtick = 0;
  private boltUntil = 0;
  private reloadUntil = 0;
  private correction = new THREE.Vector3();
  private buffer: Buffered[] = [];
  private clockOffset: number | null = null;
  private hostTime = 0;
  private hostTimeAt = 0;
  private lastSnapAt = 0;
  private localRound = -1;

  // Clock.
  private worker: Worker;
  private acc = 0;
  private lastClock = 0;
  private frame = 0;
  private lastFrame = performance.now();

  constructor(parent: HTMLElement, private opts: GameOptions) {
    this.transport = opts.transport;
    this.host = opts.transport.host;
    this.me = this.host ? 0 : -1;
    this.dev = opts.dev;
    this.names = opts.transport.members.map(m => m.name);
    this.prefs = loadPrefs();
    this.audio.setVolume(this.prefs.volume);

    this.root = document.createElement('div');
    this.root.className = 'game';
    parent.append(this.root);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'view';
    this.root.append(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(this.prefs.fov, 1, 0.05, 1200);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.glint = new Glint(this.scene);
    (this.glint.sprite.material as THREE.Material).allowOverride = false;
    this.weatherFX = new WeatherFX(this.scene);
    this.weatherFX.onLightning = delay => this.audio.thunder(delay);
    this.effects = new Effects(this.scene, (a, b) => this.worldPhysics()?.segment(a, b) ?? null);
    this.input = new Input(this.renderer.domElement);
    this.hud = new Hud(this.root);
    this.scope = new ScopeOverlay(this.root);
    this.setup = new SetupPanel(this.root, this.host, this.names[0] ?? 'the host', this.dev, !!this.transport.offline, this.prefs.skin, this.prefs.scope);
    this.setup.skins.onPick = id => this.pickSkin(id);
    this.setup.scopes.onPick = id => this.pickScope(id);
    this.setup.setPlayers(this.names);
    this.setup.onStart = settings => this.startMatch(settings);
    this.results = new ResultsPanel(this.root, this.host, this.transport.exitUrl, this.transport.exitLabel);
    this.results.onAgain = () => this.sim && this.startMatch(this.sim.match.settings);
    this.results.onChange = () => this.toSetup();
    this.results.onLeave = () => this.leave();
    this.pause = new PausePanel(this.root, this.prefs);
    this.pause.hidden = true;
    this.pause.onResume = () => this.capture();
    this.pause.onLeave = () => this.leave();
    this.pause.onChange = p => {
      const skinChanged = p.skin !== this.prefs.skin, scopeChanged = p.scope !== this.prefs.scope;
      this.prefs = p;
      if (skinChanged) { this.setup.skins.set(p.skin); this.applyOwnSkin(); }
      if (scopeChanged) { this.setup.scopes.set(p.scope); this.applyOwnScope(); }
      this.audio.setVolume(p.volume);
      if (!p.fullscreen) this.input.exitFullscreen();
    };
    this.renderer.domElement.addEventListener('click', () => this.capture());
    this.input.onLockChange = locked => {
      this.pause.hidden = locked || !this.inMatch();
    };

    const resize = () => {
      const w = this.root.clientWidth || window.innerWidth, h = this.root.clientHeight || window.innerHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(this.root);
    resize();

    this.transport.onPacket = (p, from) => this.receive(p, from);
    this.transport.onStatus = m => this.hud.setStatus(m);
    this.transport.onEnd = m => this.end(m);
    this.transport.onOpen = key => this.connected(key);
    this.transport.onRoster = () => this.rosterChanged();

    void loadRifle(opts.base).then(() => {
      if (!this.view) this.view = new ViewModel(this.camera, skinIndex(this.prefs.skin));
      else this.view.replaceModel(skinIndex(this.prefs.skin));
      this.rebuildModels();
    });

    this.worker = new Worker(new URL('./sim/tick.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<number>) => this.clock(data);
    this.worker.postMessage('start');
    this.frame = requestAnimationFrame(this.render);
    if (this.dev) (window as unknown as { __sniper: Game }).__sniper = this;
    if (this.dev && window.parent !== window) {
      // Dev builds inside the local fake hub: let that page call the test hooks (it cannot
      // script a cross-origin frame directly).
      window.addEventListener('message', event => {
        const d = event.data;
        if (!LOCAL_HUBS.includes(event.origin) || d?.type !== 'sniper-debug' || typeof d.call !== 'string') return;
        const hooks: Record<string, (...a: never[]) => unknown> = {
          state: () => this.debugState(), shoot: (part: 'head' | 'body', who: number) => this.debugShootAt(part, who),
          teleport: (i: number, x: number, y: number, z: number) => this.debugTeleport(i, x, y, z),
          weather: (kind: WeatherKind) => this.debugWeather(kind),
          start: (settings: Settings) => this.startMatch(settings), leave: () => this.leave(),
        };
        let result: unknown;
        try {
          const raw = hooks[d.call]?.(...((d.args ?? []) as never[]));
          result = JSON.parse(JSON.stringify(raw ?? null, (k, v) => (k === 'body' ? undefined : v)));
        } catch (error) {
          result = { error: String(error) };
        }
        (event.source as Window | null)?.postMessage({ type: 'sniper-debug-result', id: d.id, result }, event.origin);
      });
    }
    this.hud.setStatus(this.host ? '' : 'Connecting to the host…');
  }

  // ---------------------------------------------------------------- lifecycle

  private inMatch() {
    return !!this.round && this.round.phase !== 'setup' && this.round.phase !== 'finished' && !this.ended;
  }

  private capture() {
    this.audio.resume();
    if (!this.inMatch()) return;
    // Both requests start inside the same click; full screen also locks Ctrl+W and friends.
    if (this.prefs.fullscreen) void this.input.fullscreen(this.root);
    void this.input.lock();
  }

  private connected(key: string) {
    this.hud.setStatus('');
    if (!this.sim) {
      this.names = this.transport.members.map(m => m.name);
      this.setup.setPlayers(this.names);
    }
    this.setup.setHostName(this.transport.members[0]?.name ?? 'the host');
    if (this.host) {
      // A guest (re)connected: it plays from the next round if it was sitting out.
      const slot = this.keys.indexOf(key);
      if (this.sim && slot > 0) this.sim.join(slot);
      const g = this.guests.get(key);
      if (g) { g.queue = []; g.seq = -1; g.last = null; }
      if (!this.sim) this.sendLobby();
    } else {
      // A fresh connection (or reconnect after a reload): accept the host's current state.
      this.matchId = -1;
      this.lastEvent = 0;
    }
  }

  /** Someone left the match for good (or the member list changed). */
  private rosterChanged() {
    const members = this.transport.members;
    if (!this.sim) {
      this.names = members.map(m => m.name);
      this.setup.setPlayers(this.names);
      if (this.host) this.sendLobby();
      return;
    }
    if (!this.host) return;
    this.keys.forEach((key, slot) => {
      if (key && !members.some(m => m.key === key)) {
        this.sim!.leave(slot);
        this.guests.delete(key);
        this.feed.push({ text: `${this.names[slot]} left`, at: performance.now() });
      }
    });
  }

  private startMatch(settings: Settings) {
    if (!this.host) return;
    const people = this.transport.members;
    const bots = Math.max(this.transport.offline ? 1 : 0, Math.min(MAX_BOTS, Math.floor(settings.bots) || 0));
    settings = { ...settings, bots };
    this.names = [...people.map(m => m.name), ...Array.from({ length: bots }, (_, i) => `Bot ${i + 1}`)];
    this.keys = [...people.map((m, i) => (i === 0 ? '' : m.key)), ...Array(bots).fill('')];
    // People not connected yet sit out until they are.
    const absent = this.keys.map((k, i) => (k && !this.transport.connected.has(k) ? i : -1)).filter(i => i > 0);
    this.sim?.free();
    this.sim = new Sim({ settings, names: this.names, absent });
    this.sim.onEvent = e => this.handleEvent(e);
    this.bots = this.names.map((_, i) => i).filter(i => i >= people.length).map(i => new Bot(this.sim!, i));
    const old = this.guests;
    this.guests = new Map();
    this.keys.forEach((key, slot) => {
      if (!key) return;
      this.guests.set(key, { key, slot, queue: [], last: null, seq: -1, fires: [], fireSeen: 0, ack: 0,
        rtt: old.get(key)?.rtt ?? 0.1, lastPacket: 0, skin: old.get(key)?.skin ?? 0, scope: old.get(key)?.scope ?? 0 });
    });
    // Skins: mine, each guest's, and a spread of skins for the bots.
    this.skins = this.names.map((_, slot) => slot === 0 ? skinIndex(this.prefs.skin)
      : this.keys[slot] ? this.guests.get(this.keys[slot])?.skin ?? 0 : 1 + ((slot * 5) % (SKINS.length - 1)));
    // Scopes: mine and each guest's; bots use the standard one.
    this.scopes = this.names.map((_, slot) => slot === 0 ? scopeIndex(this.prefs.scope)
      : this.keys[slot] ? this.guests.get(this.keys[slot])?.scope ?? 0 : 0);
    this.sim.scopes = this.scopes;
    this.models = [];
    this.rebuildModels();
    this.replay = null;
    this.feed = [];
    this.results.hide();
    this.setup.hidden = true;
    this.effects.clear();
    this.syncRound();
    this.capture();
  }

  private toSetup() {
    this.sim?.free();
    this.sim = null;
    this.bots = [];
    this.round = null;
    this.names = this.transport.members.map(m => m.name);
    this.setup.setPlayers(this.names);
    this.results.hide();
    this.setup.hidden = false;
    this.input.unlock();
    this.sendLobby();
  }

  leave() {
    this.transport.close(true);
    this.end('You left the match.');
  }

  private end(message: string) {
    if (this.ended) return;
    this.ended = true;
    this.input.unlock();
    this.input.exitFullscreen();
    this.worker.postMessage('stop');
    this.pause.hidden = true;
    this.setup.hidden = true;
    this.results.hide();
    const panel = document.createElement('section');
    panel.className = 'panel ended';
    const p = document.createElement('p');
    p.textContent = message;
    const a = document.createElement('a');
    a.className = 'button';
    a.href = this.transport.exitUrl;
    a.textContent = this.transport.exitLabel ?? 'Back to Game Hub';
    a.onclick = event => {
      // Inside Game Hub, the hub page removes this frame once the seat is released.
      if (window.parent !== window) event.preventDefault();
      this.transport.close(true);
    };
    panel.append(p, a);
    this.root.append(panel);
    this.endedPanel = panel;
  }

  destroy() {
    this.ended = true;
    cancelAnimationFrame(this.frame);
    this.worker.terminate();
    this.input.dispose();
    this.audio.dispose();
    this.effects.dispose();
    this.glint.dispose();
    this.weatherFX.dispose();
    this.coolMat.dispose();
    this.hotMat.dispose();
    this.mapScene?.dispose();
    this.sim?.free();
    this.physics?.free();
    this.renderer.dispose();
    this.root.remove();
    this.endedPanel?.remove();
  }

  // ---------------------------------------------------------------- map

  /** The physics world used for client-side rays (trails, glint). */
  private worldPhysics() {
    return this.host ? this.sim?.physics ?? null : this.physics;
  }

  private loadMap(id: MapId) {
    if (this.mapId === id) return;
    this.mapId = id;
    this.map = getMap(id);
    this.mapScene?.dispose();
    this.mapScene = buildMapScene(this.map, this.scene);
    this.weatherFX.setMap(this.mapScene, this.map.env);
    this.effects.clear();
    if (!this.host) {
      this.physics?.free();
      this.physics = new PhysicsWorld(this.map);
      this.local = blankPlayer(this.physics.createBody({ x: 0, y: 0, z: 0 }), this.names[this.me] ?? '');
    }
    this.rebuildModels();
  }

  /** My skin from the setup screen's picker (the pause screen's goes through its onChange). */
  private pickSkin(id: string) {
    this.prefs = { ...this.prefs, skin: id };
    savePrefs(this.prefs);
    this.pause.prefs = this.prefs;
    this.pause.skins.set(id);
    this.applyOwnSkin();
  }

  /** My scope from the setup screen's picker. */
  private pickScope(id: string) {
    this.prefs = { ...this.prefs, scope: id };
    savePrefs(this.prefs);
    this.pause.prefs = this.prefs;
    this.pause.scopes.set(id);
    this.applyOwnScope();
  }

  private myScope(): ScopeDef {
    return scopeAt(scopeIndex(this.prefs.scope));
  }

  private applyOwnScope() {
    this.wantZoom = Math.min(this.wantZoom, scopeLevels(this.myScope()));
    if (this.host && this.scopes.length) this.scopes[0] = scopeIndex(this.prefs.scope);
  }

  private applyOwnSkin() {
    const k = skinIndex(this.prefs.skin);
    this.view?.replaceModel(k);
    if (this.host && this.skins.length) {
      this.skins[0] = k;
      this.applySkins();
    }
  }

  /** Puts each player's chosen skin on their model's rifle. */
  private applySkins() {
    this.models.forEach((m, i) => m.setSkin(this.skins[i] ?? 0));
    this.markHot();
  }

  /** Players are also on layer 1: the thermal scope draws that layer white-hot. */
  private markHot() {
    for (const m of this.models) m.root.traverse(o => o.layers.enable(1));
  }

  private rebuildModels() {
    if (!this.map) return;
    for (const m of this.models) { this.scene.remove(m.root); m.dispose(); }
    const colors = this.map.ghillie ? this.map.ghillieColors ?? [0x3f5f2a, 0x55703a, 0x2f4421] : null;
    this.models = this.names.map((_, i) => new PlayerModel(colors, this.skins[i] ?? 0));
    for (const m of this.models) this.scene.add(m.root);
    this.markHot();
    this.stepDist = this.names.map(() => 0);
    this.lastPos = this.names.map(() => ({ x: 0, y: 0, z: 0 }));
  }

  // ---------------------------------------------------------------- clock

  private clock(now: number) {
    if (this.ended) return;
    if (!this.lastClock) this.lastClock = now;
    this.acc += Math.min(0.25, (now - this.lastClock) / 1000);
    this.lastClock = now;
    let n = 0;
    while (this.acc >= DT && n++ < 16) {
      this.acc -= DT;
      if (this.host) this.hostTick();
      else this.guestTick();
    }
  }

  /** One tick of local input as a command. Mouse look is applied every frame in render(). */
  private command(alive: boolean): Command {
    const cmd: Command = {
      seq: ++this.seq, moveX: this.input.moveX, moveZ: this.input.moveZ, yaw: r5(this.yaw), pitch: r5(this.pitch),
      jump: this.input.jump, crouch: this.input.crouch, zoom: this.wantZoom,
    };
    if (this.input.slidePressed) {
      this.input.slidePressed = false;
      cmd.slide = true;
    }
    if (this.input.reloadPressed) {
      this.input.reloadPressed = false;
      if (alive) { cmd.reload = true; this.wantZoom = 0; cmd.zoom = 0; }
    }
    return cmd;
  }

  // ---------------------------------------------------------------- host

  private hostTick() {
    const sim = this.sim;
    if (!sim) {
      if (++this.lobbyTimer % 32 === 0) this.sendLobby();
      return;
    }
    const me = sim.players[0];
    const cmds: (Command | null)[] = sim.players.map(() => null);
    const cmd = this.command(me.alive);
    if (this.input.firePressed) {
      this.input.firePressed = false;
      if (sim.canFire(me)) cmd.fire = { id: me.lastShot + 1, yaw: cmd.yaw, pitch: cmd.pitch };
    }
    cmds[0] = cmd;
    for (const bot of this.bots) cmds[bot.slot] = bot.command();
    // Guest input: one queued command per tick; hold the last one if none arrived.
    const depth = this.transport.relayed ? NET.commandTicksRelay + 3 : 3;
    for (const g of this.guests.values()) {
      while (g.queue.length > depth * 3) g.queue.shift();
      let guest: Command | null = null;
      if (g.queue.length) {
        guest = g.queue.shift()!;
        g.last = guest;
        g.seq = guest.seq;
      } else if (g.last) {
        guest = { ...g.last, fire: undefined, reload: false, slide: false };
      }
      // Fires ride separately so a lost packet cannot drop one; fire at the command they went with.
      const due = g.fires.filter(f => f.seq <= g.seq);
      if (due.length && guest) {
        const f = due[0];
        guest = { ...guest, fire: { id: f.id, yaw: f.yaw, pitch: f.pitch } };
        g.fires = g.fires.filter(x => x !== f);
        g.fireSeen = Math.max(g.fireSeen, f.id);
      }
      const rewind = Math.min(NET.lagCompCap, g.rtt + this.interpDelay());
      sim.rewind[g.slot] = Math.round(rewind * TICK_RATE);
      cmds[g.slot] = guest;
    }
    this.prev = sim.players.map(p => ({ x: p.x, y: p.y, z: p.z }));
    this.stepHost(sim, cmds);
    const every = this.transport.relayed ? NET.snapshotTicksRelay : NET.snapshotTicksDirect;
    if (this.guests.size && sim.tick % every === 0) this.sendSnapshot();
  }

  /** Advances the authoritative simulation one tick and follows round changes. */
  private stepHost(sim: Sim, cmds: (Command | null)[]) {
    const before = { round: sim.match.round, phase: sim.match.phase };
    sim.step(cmds);
    if (sim.match.round !== before.round || (sim.match.phase === 'countdown' && before.phase !== 'countdown')) {
      this.prev = sim.players.map(p => ({ x: p.x, y: p.y, z: p.z }));
      this.yaw = sim.players[0].yaw;
      this.pitch = 0;
      this.wantZoom = 0;
      this.effects.clear();
    }
    this.syncRound();
  }

  private interpDelay() {
    return this.transport.relayed ? Math.max(NET.interpDelay, 1.5 * NET.snapshotTicksRelay * DT) : NET.interpDelay;
  }

  private syncRound() {
    const sim = this.sim;
    if (!sim) return;
    const m = sim.match;
    this.round = {
      phase: m.phase, number: m.round, left: m.timer, map: m.map, score: [...m.score],
      target: m.target, choice: m.settings.map, winner: m.winner, result: m.result, limit: m.limit,
    };
    this.loadMap(m.map);
  }

  private sendLobby() {
    if (!this.host || this.sim || this.transport.offline) return;
    const names = this.transport.members.map(m => m.name);
    const lobby: Snapshot = {
      t: 'snap', matchId: 0, seed: 0, tick: 0, keys: names.map(() => ''), acks: names.map(() => [-1, 0]),
      hostTime: performance.now(), names,
      round: { phase: 'setup', number: 0, left: 0, map: 'skyscrapers', score: names.map(() => 0), target: 5, choice: 'skyscrapers', winner: -1, result: '', limit: ROUND.limit },
      players: null, events: [],
    };
    this.transport.send(encodeSnapshot(lobby));
  }

  private sendSnapshot() {
    const sim = this.sim!;
    const view = (p: SimPlayer): PlayerView => ({
      x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch,
      ground: p.ground, zoom: p.zoom, hp: p.hp, alive: p.alive, ammo: p.ammo, reloadLeft: p.reloadLeft,
      boltLeft: p.boltLeft, lastShot: p.lastShot, slide: p.slide, slideCool: p.slideCool,
    });
    // Events every connected guest has not confirmed yet.
    let ack = Infinity;
    for (const g of this.guests.values()) if (this.transport.connected.has(g.key)) ack = Math.min(ack, g.ack);
    if (ack === Infinity) ack = 0;
    const events = sim.events.filter(e => e.id > ack).slice(0, 24);
    const acks = sim.players.map((p, slot): [number, number] => {
      const g = this.guests.get(this.keys[slot]);
      return g ? [g.seq, Math.max(g.fireSeen, p.lastShot)] : [-1, 0];
    });
    const snap: Snapshot = {
      t: 'snap', matchId: sim.matchId, seed: sim.seed, tick: sim.tick, keys: this.keys, acks,
      hostTime: performance.now(), names: this.names, skins: this.skins, scopes: this.scopes, weather: sim.weatherView, round: this.round!, players: sim.players.map(view), events,
    };
    const packet = encodeSnapshot(snap);
    if (packetFits(packet)) this.transport.send(packet);
    else this.transport.send(encodeSnapshot({ ...snap, events: events.slice(0, 4) }));
  }

  private receiveCommands(raw: unknown, from: string) {
    const p = decodeCommands(raw);
    const g = this.guests.get(from);
    if (!p || !g) return;
    g.lastPacket = performance.now();
    const last = Math.max(g.seq, g.queue.at(-1)?.seq ?? -1);
    // A reloaded guest starts its sequence again.
    if (p.cmds.length && p.cmds[p.cmds.length - 1].seq < g.seq - 200) {
      g.seq = -1;
      g.queue = [];
    }
    for (const c of p.cmds) if (c.seq > Math.max(last, g.seq)) g.queue.push(c);
    g.queue.sort((a, b) => a.seq - b.seq);
    const shot = this.sim?.players[g.slot]?.lastShot ?? 0;
    for (const f of p.fires) {
      if (f.id > shot && f.id > g.fireSeen && !g.fires.some(x => x.id === f.id)) g.fires.push(f);
    }
    g.fires.sort((a, b) => a.id - b.id);
    g.fires = g.fires.slice(0, 5);
    g.ack = p.ack;
    if (p.scope !== undefined && p.scope !== g.scope && p.scope < SCOPES.length) {
      g.scope = p.scope;
      this.scopes[g.slot] = p.scope;
    }
    if (p.skin !== undefined && p.skin !== g.skin && p.skin < SKINS.length) {
      g.skin = p.skin;
      this.skins[g.slot] = p.skin;
      this.applySkins();
    }
    if (p.echo > 0) {
      const sample = (performance.now() - p.echo - p.hold) / 1000;
      if (sample >= 0 && sample < 2) g.rtt += (sample - g.rtt) * 0.2;
    }
    this.rtt = Math.max(...[...this.guests.values()].map(x => x.rtt));
  }

  // ---------------------------------------------------------------- guest

  private guestTick() {
    const me = this.local, physics = this.physics, round = this.round;
    if (!me || !physics || !round || round.phase === 'setup' || this.me < 0) return;
    this.gtick++;
    const now = this.gtick * DT;
    const live = round.phase === 'live' && me.alive;
    const cmd = this.command(me.alive);
    if (cmd.reload && me.ammo < RIFLE.magazine && this.reloadUntil === 0) {
      this.reloadUntil = Math.max(now, this.boltUntil) + RIFLE.reload;
    }
    const busy = now < this.boltUntil || this.reloadUntil > 0;
    // The scope stays up while the bolt is worked; a reload drops it.
    me.zoom = this.reloadUntil > 0 || !me.alive ? 0 : cmd.zoom;
    if (me.alive) movePlayer(physics, me, cmd, live);
    // Predicted fire: trail and sound at once; the host decides the hit.
    if (this.input.firePressed) {
      this.input.firePressed = false;
      if (live && me.ammo > 0 && !busy) {
        const id = me.lastShot + 1;
        me.lastShot = id;
        me.ammo--;
        this.boltUntil = now + RIFLE.boltCycle;
        const fire = { id, yaw: cmd.yaw, pitch: cmd.pitch, seq: cmd.seq };
        this.fires.push(fire);
        const cone = spreadFor(me.zoom, Math.hypot(me.vx, me.vz), me.ground);
        const aim = spreadAim(fire.yaw, fire.pitch, cone, this.seed, this.me, id);
        this.ownShot(eyeOf(me), scale(aimDir(aim.yaw, aim.pitch), RIFLE.muzzleVelocity), id);
      }
    }
    if (me.ammo <= 0 && this.reloadUntil === 0 && now >= this.boltUntil && me.alive) this.reloadUntil = now + RIFLE.reload;
    if (this.reloadUntil > 0 && now >= this.reloadUntil) { me.ammo = RIFLE.magazine; this.reloadUntil = 0; }
    me.boltLeft = Math.max(0, this.boltUntil - now);
    me.reloadLeft = this.reloadUntil > 0 ? this.reloadUntil - now : 0;
    this.pending.push(cmd);
    if (this.pending.length > 128) this.pending.shift();
    this.sentCommands.push(cmd);
    if (this.sentCommands.length > NET.commandRedundancy) this.sentCommands.shift();
    const every = this.transport.relayed ? NET.commandTicksRelay : NET.commandTicksDirect;
    if (this.gtick % every === 0) {
      this.transport.send(encodeCommands({
        t: 'cmd', cmds: this.sentCommands, fires: this.fires.slice(0, 5), ack: this.lastEvent,
        echo: this.hostTime, hold: this.hostTime ? performance.now() - this.hostTimeAt : 0, skin: skinIndex(this.prefs.skin),
        scope: scopeIndex(this.prefs.scope),
      }));
    }
  }

  private receiveSnapshot(raw: unknown) {
    const s = decodeSnapshot(raw);
    if (!s) return;
    const now = performance.now();
    this.names = s.names;
    if (s.skins) this.skins = s.skins.map(k => (k < SKINS.length ? k : 0));
    if (s.scopes) this.scopes = s.scopes.map(k => (k < SCOPES.length ? k : 0));
    this.weather = s.weather ?? calmWeather();
    this.setup.setHostName(this.names[0]);
    if (s.round.phase === 'setup') this.setup.setPlayers(s.names);
    this.hostTime = s.hostTime;
    this.hostTimeAt = now;
    if (s.round.phase === 'setup' || !s.players) {
      this.round = s.round;
      this.setup.hidden = false;
      this.results.hide();
      this.matchId = -1;
      return;
    }
    const slot = s.keys.indexOf(this.transport.self);
    if (slot < 0) {
      // Not in this match (joined after it started): wait for the next one.
      this.setup.hidden = true;
      this.hud.setStatus('A match is under way. You join when the host starts the next one.');
      this.me = -1;
      return;
    }
    if (this.me !== slot || this.models.length !== s.names.length) {
      this.me = slot;
      this.models = [];
      this.rebuildModels();
      if (this.physics && this.local) this.local.name = s.names[slot];
    }
    this.applySkins();
    this.setup.hidden = true;
    this.loadMap(s.round.map);
    const me = this.local!, physics = this.physics!;
    const fresh = s.matchId !== this.matchId;
    const newRound = fresh || s.round.number !== this.localRound;
    if (!fresh && this.buffer.length && s.tick <= this.buffer[this.buffer.length - 1].t * TICK_RATE) return;
    this.round = s.round;
    this.seed = s.seed;
    const mine = s.players[slot];
    const [ackSeq, ackFire] = s.acks[slot];
    if (fresh) {
      this.matchId = s.matchId;
      this.buffer = [];
      this.clockOffset = null;
      this.results.hide();
      this.replay = null;
      this.feed = [];
      this.lastEvent = 0;
    }
    // Events first, in order.
    for (const e of s.events.sort((a, b) => a.id - b.id)) {
      if (e.id <= this.lastEvent) continue;
      this.lastEvent = e.id;
      this.handleEvent(e);
    }
    // Interpolation buffer and host clock estimate.
    const t = s.tick * DT;
    const sample = now / 1000 - t;
    if (this.clockOffset === null || sample < this.clockOffset) this.clockOffset = sample;
    else this.clockOffset += (sample - this.clockOffset) * 0.02;
    this.buffer.push({ t, players: s.players });
    while (this.buffer.length > 40) this.buffer.shift();
    this.lastSnapAt = now;

    // Fires the host has seen are done; a rejected one rolls back our count.
    this.fires = this.fires.filter(f => f.id > ackFire);
    if (newRound) {
      this.localRound = s.round.number;
      this.pending = [];
      me.lastShot = mine.lastShot;
      me.ammo = mine.ammo;
      this.boltUntil = 0;
      this.reloadUntil = 0;
      this.fires = [];
      this.correction.set(0, 0, 0);
      this.yaw = mine.yaw;
      this.pitch = 0;
      this.wantZoom = 0;
      this.effects.clear();
    } else if (!this.fires.length && ackFire >= me.lastShot) {
      if (mine.lastShot < me.lastShot) me.lastShot = mine.lastShot;
      if (this.reloadUntil === 0 && mine.reloadLeft === 0) me.ammo = mine.ammo;
      if (mine.reloadLeft > 0 && this.reloadUntil === 0) this.reloadUntil = this.gtick * DT + mine.reloadLeft;
    }
    me.hp = mine.hp;
    const wasAlive = me.alive;
    me.alive = mine.alive;
    physics.enable(me.body, me.alive);

    // Reconcile: take the host's position and replay our unacknowledged commands.
    const before = { x: me.x, y: me.y, z: me.z };
    Object.assign(me, { x: mine.x, y: mine.y, z: mine.z, vx: mine.vx, vy: mine.vy, vz: mine.vz, ground: mine.ground,
      slide: mine.slide, slideCool: mine.slideCool });
    physics.setCrouch(me.body, mine.crouch);
    me.crouch = mine.crouch;
    physics.place(me.body, me);
    this.pending = this.pending.filter(c => c.seq > ackSeq);
    const live = s.round.phase === 'live' && me.alive;
    if (me.alive) for (const c of this.pending) movePlayer(physics, me, c, live);
    const d = new THREE.Vector3(before.x - me.x, before.y - me.y, before.z - me.z);
    if (!newRound && wasAlive && me.alive && d.length() < 1.25) this.correction.add(d);
    else this.correction.set(0, 0, 0);
  }

  /** Another player's pose for rendering on a guest: ~100 ms behind the host. */
  private interpolated(i: number): PlayerView | null {
    if (!this.buffer.length || this.clockOffset === null) return null;
    const target = performance.now() / 1000 - this.clockOffset - this.interpDelay();
    const b = this.buffer;
    let k = b.length - 1;
    while (k > 0 && b[k - 1].t > target) k--;
    const hi = b[k], lo = b[Math.max(0, k - 1)];
    const p0 = lo.players[i], p1 = hi.players[i];
    if (!p0 || !p1) return p1 ?? null;
    const span = hi.t - lo.t;
    const f = span > 0 ? Math.max(0, Math.min(1, (target - lo.t) / span)) : 1;
    const big = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) > 6;
    const w = big ? 1 : f;
    return {
      ...p1,
      x: p0.x + (p1.x - p0.x) * w, y: p0.y + (p1.y - p0.y) * w, z: p0.z + (p1.z - p0.z) * w,
      yaw: p0.yaw + wrapAngle(p1.yaw - p0.yaw) * w, pitch: p0.pitch + (p1.pitch - p0.pitch) * w,
    };
  }

  // ---------------------------------------------------------------- network in

  private receive(packet: unknown, from: string) {
    if (this.ended) return;
    if (this.host) this.receiveCommands(packet, from);
    else this.receiveSnapshot(packet);
  }

  // ---------------------------------------------------------------- events

  private ownShot(origin: Vec3, vel: Vec3, shot: number) {
    // Own trail starts just under the view so it reads from first person.
    const fwd = new THREE.Vector3(vel.x, vel.y, vel.z).normalize();
    const start = new THREE.Vector3(origin.x, origin.y - 0.12, origin.z).addScaledVector(fwd, 0.8);
    this.effects.tracer(this.me, shot, origin, vel, start);
    this.audio.shot(origin, null);
    this.view?.fire();
    this.shotAt = performance.now();
    window.setTimeout(() => this.audio.bolt(), 150);
    this.audio.shell(null, 0.5);
  }

  private handleEvent(e: GameEvent) {
    const myEye = this.eye();
    switch (e.kind) {
      case 'shot': {
        if (e.by === this.me) {
          if (this.host) this.ownShot(e.o, e.v, e.shot);
          return;
        }
        const model = this.models[e.by];
        const muzzle = model?.muzzleWorld() ?? new THREE.Vector3(e.o.x, e.o.y, e.o.z);
        model?.fire();
        this.effects.muzzle(muzzle, 0.6);
        this.effects.tracer(e.by, e.shot, e.o, e.v, muzzle);
        this.audio.shot(e.o, myEye);
        // Close enough to hear them work the bolt and the case land.
        if (dist(e.o, myEye) < FOOTSTEP_RANGE) this.audio.shell(e.o, 0.5, true);
        return;
      }
      case 'hit': {
        for (const t of this.effects.tracers) if (t.owner === e.by && !t.done) { t.done = true; t.points.push(e.pos); break; }
        const v = { x: e.pos.x - myEye.x, y: 0, z: e.pos.z - myEye.z };
        const l = Math.hypot(v.x, v.z) || 1;
        this.effects.bleed(e.pos, { x: v.x / l, y: 0, z: v.z / l });
        if (e.by === this.me) { this.hud.hitMarker(e.head); this.audio.hit(e.head); }
        if (e.victim === this.me) {
          this.hud.hurt();
          this.audio.hurt();
          // Point at the shooter: where they are now, or where the shot came from.
          const from = this.player(e.by) ?? this.effects.tracers.find(t => t.owner === e.by)?.start;
          if (from) this.hud.hurtFrom(from.x, from.z);
        }
        return;
      }
      case 'death': {
        if (e.text) {
          this.feed.push({ text: e.text, at: performance.now() });
          if (this.feed.length > 5) this.feed.shift();
        }
        if (e.victim === this.me) { this.killer = e.by; this.watching = -1; }
        if (e.path.length >= 2) {
          let length = 0;
          for (let i = 1; i < e.path.length; i++) length += dist(e.path[i - 1], e.path[i]);
          this.replay = { path: e.path, length, round: e.round, by: e.by, victim: e.victim };
        } else this.replay = null;
        if (e.victim === this.me) this.wantZoom = 0;
        return;
      }
      case 'impact':
        return;
    }
  }

  // ---------------------------------------------------------------- view state

  /** Local player for rendering: the host's own sim player, or the guest's prediction. */
  private mine(): (PlayerView & { name?: string }) | null {
    if (this.host) return this.sim?.players[0] ?? null;
    return this.local;
  }

  /** Another player's state for rendering. */
  private player(i: number): PlayerView | null {
    if (i === this.me) return this.mine();
    if (this.host) return this.sim?.players[i] ?? null;
    return this.interpolated(i);
  }

  private renderPos(i: number, alpha: number): Vec3 | null {
    if (this.host) {
      const p = this.sim?.players[i];
      if (!p) return null;
      const q = this.prev[i] ?? p;
      return { x: q.x + (p.x - q.x) * alpha, y: q.y + (p.y - q.y) * alpha, z: q.z + (p.z - q.z) * alpha };
    }
    if (i === this.me && this.local) {
      return { x: this.local.x + this.correction.x, y: this.local.y + this.correction.y, z: this.local.z + this.correction.z };
    }
    const o = this.interpolated(i);
    return o ? { x: o.x, y: o.y, z: o.z } : null;
  }

  /** Dead during a live round: watch whoever got you, then anyone still up. */
  private spectateTarget(): number {
    const me = this.mine();
    if (!me || me.alive || this.round?.phase !== 'live') return -1;
    const up = (i: number) => i >= 0 && i !== this.me && !!this.player(i)?.alive;
    if (!up(this.watching)) {
      this.watching = up(this.killer) ? this.killer : this.names.findIndex((_, i) => up(i));
    }
    return this.watching;
  }

  private eye(): Vec3 {
    if (this.me < 0) return { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z };
    const p = this.renderPos(this.me, this.acc / DT);
    const me = this.mine();
    if (!p || !me) return { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z };
    return { x: p.x, y: p.y + (me.alive ? (me.crouch ? PLAYER.eyeCrouch : PLAYER.eyeStand) : 0.35), z: p.z };
  }

  // ---------------------------------------------------------------- frame

  private render = () => {
    this.frame = requestAnimationFrame(this.render);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.host) this.correction.multiplyScalar(Math.exp(-dt * 18));
    const me = this.mine();
    const round = this.round;
    const zoom = me?.alive ? me.zoom : 0;

    // Mouse look, scaled down while scoped.
    const mouse = this.input.takeMouse();
    const scope = this.myScope();
    const zoomFactor = scopeZoom(scope, zoom);
    const scopedScale = zoom > 0 ? this.prefs.scopedSensitivity / zoomFactor : 1;
    const k = 0.0022 * this.prefs.sensitivity * scopedScale;
    if (me?.alive && !this.showingReplay()) {
      this.yaw += mouse.x * k;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - mouse.y * k));
    }
    while (this.input.zoomPresses > 0) {
      this.input.zoomPresses--;
      if (me?.alive) this.wantZoom = (this.wantZoom + 1) % (scopeLevels(scope) + 1);
    }

    // Camera.
    const baseFov = this.prefs.fov;
    const targetFov = 2 * Math.atan(Math.tan((baseFov * DEG) / 2) / zoomFactor) / DEG;
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 22);
    if (Math.abs(this.fov - targetFov) < 0.01) this.fov = targetFov;
    if (Math.abs(this.camera.fov - this.fov) > 1e-4) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    const eye = this.eye();
    const watch = this.spectateTarget();
    const shake = this.shake((now - this.shotAt) / 1000);
    if (!this.updateReplay(round)) {
      const target = watch >= 0 ? this.player(watch) : null;
      const at = watch >= 0 ? this.renderPos(watch, this.acc / DT) : null;
      if (target && at) {
        // Over the shoulder of the player being watched.
        const f = aimDir(target.yaw, 0);
        const head = at.y + (target.crouch ? PLAYER.eyeCrouch : PLAYER.eyeStand);
        this.camera.position.set(at.x - f.x * 3.2, head + 0.9, at.z - f.z * 3.2);
        this.camera.lookAt(at.x + f.x * 20, head + Math.sin(target.pitch) * 20, at.z + f.z * 20);
      } else {
        this.camera.position.set(eye.x, eye.y, eye.z);
        // Recoil and the bolt being worked: the view kicks and shakes a little (aim is unchanged).
        const k = zoom > 0 ? 1 : 0.5;
        this.camera.rotation.set(this.pitch + shake.pitch * k, -this.yaw - shake.yaw * k, shake.roll * k);
      }
    }
    if (this.mapScene) followSun(this.mapScene, this.camera.position);

    // Weather: fog, light, particles, sound, and the wind on visible bullets.
    if (this.host) this.weather = this.sim?.weatherView ?? calmWeather();
    const pxScale = this.root.clientHeight / (2 * Math.tan((this.camera.fov * DEG) / 2));
    const seeTo = this.weatherFX.update(dt, this.weather, this.scene, this.camera.position, pxScale, now / 1000);
    this.effects.wind = windPush(this.weather);
    const level = (k: WeatherKind) => this.weather.events.find(e => e.kind === k)?.strength ?? 0;
    this.audio.ambience(Math.min(1, Math.hypot(this.weather.wind.x, this.weather.wind.z) / 14), level('rain'),
      Math.max(level('blizzard'), level('sandstorm')), now / 1000);

    // Players.
    const alpha = this.acc / DT;
    const replaying = this.showingReplay();
    let glint: { lens: THREE.Vector3; s: number } | null = null;
    for (let i = 0; i < this.models.length; i++) {
      const model = this.models[i];
      const state = this.player(i);
      const pos = this.renderPos(i, alpha);
      if (!state || !pos || (round && this.host && this.sim && !this.sim.match.present[i])) { model.root.visible = false; continue; }
      model.root.visible = i !== this.me || replaying || !state.alive || watch >= 0;
      const yaw = i === this.me ? this.yaw : state.yaw;
      const pitch = i === this.me ? this.pitch : state.pitch;
      const moved = dist(pos, this.lastPos[i] ?? pos);
      const speed = Math.min(12, moved / Math.max(dt, 1e-3));
      this.lastPos[i] = pos;
      model.update(dt, { ...pos, yaw, pitch, crouch: state.crouch, ground: state.ground, speed, alive: state.alive });
      // Footsteps.
      if (state.alive && state.ground && !state.crouch && speed > 2.5 && round?.phase === 'live') {
        this.stepDist[i] = (this.stepDist[i] ?? 0) + moved;
        if (this.stepDist[i] > PLAYER.stepSpacing) {
          this.stepDist[i] = 0;
          if (i === this.me) this.audio.step(null, true);
          else if (dist(pos, eye) < FOOTSTEP_RANGE) this.audio.step(pos);
        }
      }
      // Scope glint: the brightest one pointed at us.
      const shine = glintFactor(scopeAt(this.scopes[i] ?? 0), state.zoom);
      if (i !== this.me && state.alive && shine > 0 && !replaying) {
        const lens = model.lensWorld();
        // Low-power scopes never glint; fog, rain and snow dim it with distance.
        const haze = Number.isFinite(seeTo) ? Math.max(0, 1 - dist(lens, eye) / seeTo) : 1;
        const g = glintStrength(lens, aimDir(state.yaw, state.pitch), eye, true) * shine * haze;
        if (g > 0 && (!glint || g > glint.s)) glint = { lens, s: g };
      }
    }
    if (glint) {
      const camPos = this.camera.position;
      const clear = this.worldPhysics()?.clear(glint.lens, { x: camPos.x, y: camPos.y, z: camPos.z }) ?? false;
      this.glint.update(glint.lens, glint.s, camPos, clear, now / 1000);
    } else this.glint.sprite.visible = false;

    // Near-miss cracks from the opponent's bullets.
    for (const t of this.effects.tracers) {
      if (t.owner === this.me || this.crackedTracers.has(t) || t.points.length < 2 || !me?.alive) continue;
      const a = t.points[t.points.length - 2], b = t.points[t.points.length - 1];
      const c = closestOnSegment(a, b, eye);
      if (c.distance < NEAR_MISS_RADIUS && c.t < 1) {
        this.crackedTracers.add(t);
        this.audio.crack(c.point);
      }
    }

    this.effects.update(dt);
    const f = aimDir(this.yaw, this.pitch);
    this.audio.listen(eye, f);

    // View model and HUD.
    const bolt = me?.boltLeft ?? 0, reload = me?.reloadLeft ?? 0;
    const speed = me ? Math.hypot(me.vx, me.vz) : 0;
    this.view?.update(dt, { visible: !!me?.alive && zoom === 0 && !replaying && !!round && round.phase !== 'setup', bolt, reload, moving: Math.min(1, speed / PLAYER.runSpeed), aimDown: false });
    const cone = me ? spreadFor(zoom, speed, me.ground) : 0;
    const spreadPx = (Math.tan(cone) / Math.tan((this.camera.fov * DEG) / 2)) * (this.root.clientHeight / 2);
    const { banner, small } = this.banners(round);
    const states = this.names.map((_, i) => this.player(i));
    const presentCount = this.host && this.sim ? this.sim.match.present.filter(Boolean).length : states.filter(p => p && (p.alive || p.hp >= 0)).length;
    this.feed = this.feed.filter(f => now - f.at < 6000);
    this.hud.update(dt, {
      names: this.names, me: this.me, round, hp: me?.hp ?? 0, ammo: me?.ammo ?? 0, reloadLeft: reload, boltLeft: bolt,
      zoom, spreadPx, alive: !!me?.alive, replay: replaying, banner, small,
      left: states.filter(p => p?.alive).length, playing: presentCount,
      feed: this.feed.map(f => f.text), spectating: watch >= 0 && !replaying ? this.names[watch] : '',
      view: { x: eye.x, z: eye.z, yaw: this.yaw }, weather: this.weather,
    });
    const kick = zoom > 0 ? { x: shake.yaw / DEG * -30, y: shake.pitch / DEG * 22, roll: shake.roll * 0.5 } : undefined;
    this.scope.update(scope, replaying ? 0 : zoom, this.camera.fov * DEG, this.root.clientWidth, this.root.clientHeight, kick);
    if (round?.phase === 'finished') {
      if (this.results.root.hidden) {
        this.input.unlock();
        this.results.show(round.winner, this.names, this.me, round.score);
      }
    }
    if (!this.host && this.round && this.round.phase !== 'setup' && this.lastSnapAt && now - this.lastSnapAt > 3000 && !this.ended) {
      this.hud.setStatus('Connection interrupted. Waiting for the host…');
    } else if (!this.host && this.lastSnapAt && now - this.lastSnapAt < 1000 && this.hudStatusIsInterrupt) {
      this.hud.setStatus('');
    }
    if (this.host && this.sim) {
      const lost = [...this.guests.values()].filter(g => g.lastPacket && now - g.lastPacket > 3000).map(g => this.names[g.slot]);
      if (lost.length) {
        this.hud.setStatus(`Waiting for ${lost.join(', ')} to reconnect…`);
        this.waitingGuest = true;
      } else if (this.waitingGuest) {
        this.hud.setStatus('');
        this.waitingGuest = false;
      }
    }
    this.hudStatusIsInterrupt = !this.host && !!this.lastSnapAt && now - this.lastSnapAt > 3000;

    // Night vision brightens and greens the whole view; thermal redraws it in heat.
    const through = zoom > 0 && !replaying && watch < 0 && !!me?.alive;
    const filter = through && scope.night ? 'grayscale(1) brightness(2.6) contrast(1.25) sepia(1) hue-rotate(58deg) saturate(2.4)' : '';
    if (filter !== this.filter) { this.filter = filter; this.renderer.domElement.style.filter = filter; }
    if (through && scope.thermal) this.renderThermal();
    else this.renderer.render(this.scene, this.camera);
  };

  private filter = '';

  /**
   * Thermal view in two passes: the world in flat cool greys (its own short fog, so weather
   * hardly hides anything), then only the players' layer, white-hot, against that depth.
   */
  private renderThermal() {
    const s = this.scene, r = this.renderer, cam = this.camera;
    const fog = s.fog as THREE.Fog | null;
    const saved = { near: fog?.near ?? 0, far: fog?.far ?? 0, color: fog?.color.getHex() ?? 0, bg: s.background,
      glint: this.glint.sprite.visible };
    if (fog) { fog.color.set(0x3a3a3a); fog.near = 140; fog.far = 700; }
    s.background = this.thermalBg;
    this.weatherFX.group.visible = false;
    this.glint.sprite.visible = false;
    s.overrideMaterial = this.coolMat;
    r.render(s, cam);
    s.overrideMaterial = this.hotMat;
    s.background = null;
    cam.layers.set(1);
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    r.render(s, cam);
    r.shadowMap.autoUpdate = true;
    r.autoClear = true;
    cam.layers.set(0);
    s.overrideMaterial = null;
    s.background = saved.bg;
    if (fog) { fog.color.setHex(saved.color); fog.near = saved.near; fog.far = saved.far; }
    this.weatherFX.group.visible = true;
    this.glint.sprite.visible = saved.glint;
  }

  private thermalBg = new THREE.Color(0x3a3a3a);

  /**
   * View kick (radians) `e` seconds after my shot: a sharp climb that settles, then small
   * jolts as the bolt is lifted, drawn back, pushed home and locked (the case flies out on the
   * way back).
   */
  private shake(e: number) {
    const out = { pitch: 0, yaw: 0, roll: 0 };
    if (e < 0 || e > 1.6) return out;
    const rise = Math.min(1, e / 0.035), fall = Math.exp(-Math.max(0, e - 0.035) / 0.13);
    out.pitch += 0.55 * DEG * rise * fall;
    out.yaw += 0.1 * DEG * Math.sin(e * 31) * fall;
    for (const [t0, a] of [[0.15, 1], [0.35, 0.7], [0.75, 0.8], [0.95, 1]] as const) {
      const d = e - t0;
      if (d < 0) continue;
      const env = Math.exp(-d / 0.07);
      out.pitch += a * 0.07 * DEG * Math.sin(d * 90) * env;
      out.yaw += a * 0.05 * DEG * Math.sin(d * 70 + 1) * env;
      out.roll += a * 0.45 * DEG * Math.sin(d * 55) * env;
    }
    return out;
  }

  private hudStatusIsInterrupt = false;
  private waitingGuest = false;

  private banners(round: RoundView | null) {
    let banner = '', small = '';
    if (!round) return { banner, small };
    if (round.phase !== this.lastPhase) {
      if (round.phase === 'live') this.audio.beep(true);
      this.lastPhase = round.phase;
    }
    if (round.phase === 'countdown') {
      const n = Math.ceil(round.left);
      banner = String(n);
      small = `Round ${round.number}`;
      if (n !== this.lastCountdown) { this.lastCountdown = n; this.audio.beep(false); }
    } else if (round.phase === 'live' && round.limit - round.left < 0.8) {
      banner = 'Go';
    } else if (round.phase === 'result') {
      small = round.result;
    }
    if (round.phase !== 'countdown') this.lastCountdown = -1;
    return { banner, small };
  }

  // ---------------------------------------------------------------- replay

  private showingReplay() {
    const r = this.round;
    return !!r && r.phase === 'result' && !!this.replay && this.replay.round === r.number && ROUND.result - r.left > 0.6;
  }

  /** Flies the camera along the winning bullet's path during the result phase. */
  private replayLine: THREE.Line | null = null;
  private updateReplay(round: RoundView | null) {
    const active = this.showingReplay();
    if (!active || !this.replay || !round) {
      if (this.replayLine) { this.scene.remove(this.replayLine); this.replayLine.geometry.dispose(); this.replayLine = null; }
      return false;
    }
    const rp = this.replay;
    const elapsed = ROUND.result - round.left - 0.6;
    const duration = Math.max(1.2, Math.min(2.4, rp.length / 60));
    const u = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - u, 2);
    const at = this.pointAlong(rp, eased * rp.length);
    const dir = new THREE.Vector3(at.dir.x, at.dir.y, at.dir.z);
    const pos = new THREE.Vector3(at.p.x, at.p.y, at.p.z).addScaledVector(dir, -1.6).add(new THREE.Vector3(0, 0.35, 0));
    this.camera.position.copy(pos);
    this.camera.lookAt(at.p.x + dir.x * 6, at.p.y + dir.y * 6, at.p.z + dir.z * 6);
    if (!this.replayLine) {
      const geo = new THREE.BufferGeometry().setFromPoints(rp.path.map(p => new THREE.Vector3(p.x, p.y, p.z)));
      this.replayLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85 }));
      this.replayLine.frustumCulled = false;
      this.scene.add(this.replayLine);
    }
    const count = Math.max(2, Math.ceil(eased * rp.path.length));
    this.replayLine.geometry.setDrawRange(0, count);
    return true;
  }

  private pointAlong(rp: Replay, distance: number) {
    let left = distance;
    for (let i = 1; i < rp.path.length; i++) {
      const a = rp.path[i - 1], b = rp.path[i];
      const l = dist(a, b);
      const dir = l > 0 ? { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l } : { x: 0, y: 0, z: -1 };
      if (left <= l || i === rp.path.length - 1) {
        const f = l > 0 ? Math.min(1, left / l) : 0;
        return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, dir };
      }
      left -= l;
    }
    return { p: rp.path[0], dir: { x: 0, y: 0, z: -1 } };
  }

  // ---------------------------------------------------------------- test hooks (dev builds)

  debugState() {
    const foe = this.nearestOther();
    return {
      host: this.host, round: this.round, me: this.mine(), foe: foe >= 0 ? this.player(foe) : null, ended: this.ended,
      relayed: this.transport.relayed, rtt: this.rtt, slot: this.me, names: this.names,
    };
  }

  private nearestOther() {
    const me = this.mine();
    let best = -1, bestD = Infinity;
    this.names.forEach((_, i) => {
      const p = this.player(i);
      if (i === this.me || !p?.alive || !me) return;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /** Dev only: aim at a player's head (holding over for drop) and fire. Defaults to the nearest. */
  debugShootAt(part: 'head' | 'body' = 'head', who = -1) {
    if (!this.dev) return false;
    const target = who >= 0 ? who : this.nearestOther();
    const me = this.mine(), foe = target >= 0 ? this.player(target) : null;
    if (!me || !foe) return false;
    const eye = eyeOf(me);
    const h = part === 'head' ? (foe.crouch ? PLAYER.eyeCrouch : 1.62) : 1.15;
    const dx = foe.x - eye.x, dz = foe.z - eye.z, dy = foe.y + h - eye.y;
    const flat = Math.hypot(dx, dz);
    this.yaw = Math.atan2(dx, -dz);
    this.pitch = Math.atan2(dy, flat) + 0.5 * Math.asin(Math.min(1, (RIFLE.gravity * flat) / RIFLE.muzzleVelocity ** 2));
    this.wantZoom = 1;
    window.setTimeout(() => { this.input.firePressed = true; }, 120);
    return true;
  }

  /** Dev only: start a weather event now (host, live round). */
  debugWeather(kind: WeatherKind) {
    if (!this.dev || !this.sim || !WEATHER_KINDS.includes(kind)) return false;
    this.sim.weather.start(kind, 600);
    return true;
  }

  /** Dev only: put a player somewhere (host only). */
  debugTeleport(i: number, x: number, y: number, z: number) {
    if (!this.dev || !this.sim) return;
    const p = this.sim.players[i];
    Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0 });
    this.sim.physics.place(p.body, p);
  }
}
