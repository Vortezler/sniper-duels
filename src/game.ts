// One match session in the page: rendering, input, and either the authoritative host
// simulation or the guest's prediction and interpolation.
import * as THREE from 'three';
import { DEG, DT, FOOTSTEP_RANGE, NEAR_MISS_RADIUS, NET, PLAYER, RIFLE, ROUND, TICK_RATE } from './shared/constants';
import type { Command, GameEvent, MapId, PlayerView, RoundView, Settings, Vec3 } from './shared/types';
import type { Transport } from './net/transport';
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
import { Glint, glintStrength } from './render/glint';
import { Effects, type Tracer } from './render/effects';
import { Audio } from './audio';
import { Input } from './input';
import { Hud } from './ui/hud';
import { ScopeOverlay } from './ui/scope';
import { SetupPanel } from './ui/setup';
import { ResultsPanel } from './ui/results';
import { loadPrefs, PausePanel, type Prefs } from './ui/settings';

const r5 = (n: number) => Math.round(n * 100000) / 100000;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Replay { path: Vec3[]; length: number; round: number; by: number; victim: number; }
interface Buffered { t: number; players: [PlayerView, PlayerView]; }

export interface GameOptions {
  transport: Transport;
  base: string;
  dev: boolean;
}

export class Game {
  readonly root: HTMLElement;
  private transport: Transport;
  private readonly host: boolean;
  private readonly me: number;
  private readonly foe: number;
  private dev: boolean;

  // Rendering.
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private mapScene: MapScene | null = null;
  private mapId: MapId | null = null;
  private map: MapDef | null = null;
  private models: [PlayerModel | null, PlayerModel | null] = [null, null];
  private view: ViewModel | null = null;
  private glint: Glint;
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
  private names: [string, string];
  private round: RoundView | null = null;
  private replay: Replay | null = null;
  private lastPhase = '';
  private lastCountdown = -1;
  private stepDist = [0, 0];
  private lastPos: Vec3[] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];

  // Host.
  private sim: Sim | null = null;
  /** Offline play: the computer player in seat 1. */
  private bot: Bot | null = null;
  private prev: Vec3[] = [];
  private guestQueue: Command[] = [];
  private guestLast: Command | null = null;
  private guestSeq = -1;
  private guestFires: { id: number; yaw: number; pitch: number; seq: number }[] = [];
  private guestFireSeen = 0;
  private guestAck = 0;
  private guestEcho = 0;
  private guestEchoAt = 0;
  private rtt = 0.1;
  private lobbyTimer = 0;
  private lastGuestPacket = 0;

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
    this.me = this.host ? 0 : 1;
    this.foe = 1 - this.me;
    this.dev = opts.dev;
    this.names = [...opts.transport.names] as [string, string];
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
    this.effects = new Effects(this.scene, (a, b) => this.worldPhysics()?.segment(a, b) ?? null);
    this.input = new Input(this.renderer.domElement);
    this.hud = new Hud(this.root);
    this.scope = new ScopeOverlay(this.root);
    this.setup = new SetupPanel(this.root, this.host, this.names[0], this.dev);
    this.setup.onStart = settings => this.startMatch(settings);
    this.results = new ResultsPanel(this.root, this.host, this.transport.exitUrl, this.transport.exitLabel);
    this.results.onAgain = () => this.sim && this.startMatch(this.sim.match.settings);
    this.results.onChange = () => this.toSetup();
    this.results.onLeave = () => this.leave();
    this.pause = new PausePanel(this.root, this.prefs);
    this.pause.hidden = true;
    this.pause.onResume = () => this.capture();
    this.pause.onLeave = () => this.leave();
    this.pause.onChange = p => { this.prefs = p; this.audio.setVolume(p.volume); };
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

    this.transport.onPacket = p => this.receive(p);
    this.transport.onStatus = m => this.hud.setStatus(m);
    this.transport.onEnd = m => this.end(m);
    this.transport.onOpen = () => this.connected();

    void loadRifle(opts.base).then(() => {
      if (!this.view) this.view = new ViewModel(this.camera);
      else this.view.replaceModel();
      this.rebuildModels();
    });

    this.worker = new Worker(new URL('./sim/tick.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<number>) => this.clock(data);
    this.worker.postMessage('start');
    this.frame = requestAnimationFrame(this.render);
    if (this.dev) (window as unknown as { __sniper: Game }).__sniper = this;
    this.hud.setStatus('Connecting to the other player…');
  }

  // ---------------------------------------------------------------- lifecycle

  private inMatch() {
    return !!this.round && this.round.phase !== 'setup' && this.round.phase !== 'finished' && !this.ended;
  }

  private capture() {
    this.audio.resume();
    if (this.inMatch()) void this.input.lock();
  }

  private connected() {
    this.hud.setStatus('');
    this.names = [...this.transport.names] as [string, string];
    if (this.sim) this.sim.names = this.names;
    this.setup.setHostName(this.names[0]);
    if (this.host && !this.sim) this.sendLobby();
    if (!this.host) {
      // A fresh connection (or reconnect after a reload): accept the host's current state.
      this.matchId = -1;
      this.lastEvent = 0;
    }
  }

  private startMatch(settings: Settings) {
    if (!this.host) return;
    if (this.sim) this.sim.restart(settings);
    else {
      this.sim = new Sim({ settings, names: this.names });
      this.sim.onEvent = e => this.handleEvent(e);
    }
    this.bot = this.transport.offline ? new Bot(this.sim) : null;
    this.guestQueue = [];
    this.guestLast = null;
    this.guestFires = [];
    this.replay = null;
    this.results.hide();
    this.setup.hidden = true;
    this.effects.clear();
    this.syncRound();
    this.capture();
  }

  private toSetup() {
    this.sim?.free();
    this.sim = null;
    this.bot = null;
    this.round = null;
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
    this.effects.clear();
    if (!this.host) {
      this.physics?.free();
      this.physics = new PhysicsWorld(this.map);
      this.local = blankPlayer(this.physics.createBody({ x: 0, y: 0, z: 0 }), this.names[this.me]);
    }
    this.rebuildModels();
  }

  private rebuildModels() {
    if (!this.map) return;
    for (const m of this.models) { if (m) { this.scene.remove(m.root); m.dispose(); } }
    const colors = this.map.ghillie ? this.map.ghillieColors ?? [0x3f5f2a, 0x55703a, 0x2f4421] : null;
    this.models = [new PlayerModel(colors), new PlayerModel(colors)];
    for (const m of this.models) this.scene.add(m!.root);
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
    const cmd = this.command(me.alive);
    if (this.input.firePressed) {
      this.input.firePressed = false;
      if (sim.canFire(me)) cmd.fire = { id: me.lastShot + 1, yaw: cmd.yaw, pitch: cmd.pitch };
    }
    if (this.bot) {
      this.prev = sim.players.map(p => ({ x: p.x, y: p.y, z: p.z }));
      this.stepHost(sim, cmd, this.bot.command());
      return;
    }
    // Guest input: one queued command per tick; hold the last one if none arrived.
    let guest: Command | null = null;
    const depth = this.transport.relayed ? NET.commandTicksRelay + 3 : 3;
    while (this.guestQueue.length > depth * 3) this.guestQueue.shift();
    if (this.guestQueue.length) {
      guest = this.guestQueue.shift()!;
      this.guestLast = guest;
      this.guestSeq = guest.seq;
    } else if (this.guestLast) {
      guest = { ...this.guestLast, fire: undefined, reload: false };
    }
    // Fires ride separately so a lost packet cannot drop one; fire at the command they went with.
    const due = this.guestFires.filter(f => f.seq <= this.guestSeq);
    if (due.length && guest) {
      const f = due[0];
      guest = { ...guest, fire: { id: f.id, yaw: f.yaw, pitch: f.pitch } };
      this.guestFires = this.guestFires.filter(x => x !== f);
      this.guestFireSeen = Math.max(this.guestFireSeen, f.id);
    }
    const rewind = Math.min(NET.lagCompCap, this.rtt + this.interpDelay());
    sim.rewind[1] = Math.round(rewind * TICK_RATE);
    this.prev = sim.players.map(p => ({ x: p.x, y: p.y, z: p.z }));
    this.stepHost(sim, cmd, guest);
    const every = this.transport.relayed ? NET.snapshotTicksRelay : NET.snapshotTicksDirect;
    if (sim.tick % every === 0) this.sendSnapshot();
  }

  /** Advances the authoritative simulation one tick and follows round changes. */
  private stepHost(sim: Sim, cmd: Command, guest: Command | null) {
    const before = { round: sim.match.round, phase: sim.match.phase };
    sim.step([cmd, guest]);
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
      phase: m.phase, number: m.round, left: m.timer, map: m.map, swap: m.swap, score: [...m.score] as [number, number],
      target: m.target, choice: m.settings.map, winner: m.winner, result: m.result,
    };
    this.loadMap(m.map);
  }

  private sendLobby() {
    if (!this.host || this.sim) return;
    const lobby: Snapshot = {
      t: 'snap', matchId: 0, seed: 0, tick: 0, ackSeq: -1, ackFire: 0, hostTime: performance.now(), names: this.names,
      round: { phase: 'setup', number: 0, left: 0, map: 'skyscrapers', swap: 0, score: [0, 0], target: 5, choice: 'skyscrapers', winner: -1, result: '' },
      players: null, events: [],
    };
    this.transport.send(encodeSnapshot(lobby));
  }

  private sendSnapshot() {
    const sim = this.sim!;
    const view = (p: SimPlayer): PlayerView => ({
      x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch,
      ground: p.ground, zoom: p.zoom, hp: p.hp, alive: p.alive, ammo: p.ammo, reloadLeft: p.reloadLeft,
      boltLeft: p.boltLeft, lastShot: p.lastShot,
    });
    const events = sim.events.filter(e => e.id > this.guestAck).slice(0, 24);
    const snap: Snapshot = {
      t: 'snap', matchId: sim.matchId, seed: sim.seed, tick: sim.tick, ackSeq: this.guestSeq,
      ackFire: Math.max(this.guestFireSeen, sim.players[1].lastShot), hostTime: performance.now(), names: this.names,
      round: this.round!, players: [view(sim.players[0]), view(sim.players[1])], events,
    };
    const packet = encodeSnapshot(snap);
    if (packetFits(packet)) this.transport.send(packet);
    else this.transport.send(encodeSnapshot({ ...snap, events: events.slice(0, 4) }));
  }

  private receiveCommands(raw: unknown) {
    const p = decodeCommands(raw);
    if (!p) return;
    this.lastGuestPacket = performance.now();
    const last = Math.max(this.guestSeq, this.guestQueue.at(-1)?.seq ?? -1);
    // A reloaded guest starts its sequence again.
    if (p.cmds.length && p.cmds[p.cmds.length - 1].seq < this.guestSeq - 200) {
      this.guestSeq = -1;
      this.guestQueue = [];
    }
    for (const c of p.cmds) if (c.seq > Math.max(last, this.guestSeq)) this.guestQueue.push(c);
    this.guestQueue.sort((a, b) => a.seq - b.seq);
    const shot = this.sim?.players[1].lastShot ?? 0;
    for (const f of p.fires) {
      if (f.id > shot && f.id > this.guestFireSeen && !this.guestFires.some(x => x.id === f.id)) this.guestFires.push(f);
    }
    this.guestFires.sort((a, b) => a.id - b.id);
    this.guestFires = this.guestFires.slice(0, 5);
    this.guestAck = p.ack;
    if (p.echo > 0) {
      const sample = (performance.now() - p.echo - p.hold) / 1000;
      if (sample >= 0 && sample < 2) this.rtt += (sample - this.rtt) * 0.2;
    }
  }

  // ---------------------------------------------------------------- guest

  private guestTick() {
    const me = this.local, physics = this.physics, round = this.round;
    if (!me || !physics || !round || round.phase === 'setup') return;
    this.gtick++;
    const now = this.gtick * DT;
    const live = round.phase === 'live' && me.alive;
    const cmd = this.command(me.alive);
    if (cmd.reload && me.ammo < RIFLE.magazine && this.reloadUntil === 0) {
      this.reloadUntil = Math.max(now, this.boltUntil) + RIFLE.reload;
    }
    const busy = now < this.boltUntil || this.reloadUntil > 0;
    me.zoom = busy || !me.alive ? 0 : cmd.zoom;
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
        me.zoom = 0;
        const aim = spreadAim(fire.yaw, fire.pitch, cone, this.seed, 1, id);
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
        echo: this.hostTime, hold: this.hostTime ? performance.now() - this.hostTimeAt : 0,
      }));
    }
  }

  private receiveSnapshot(raw: unknown) {
    const s = decodeSnapshot(raw);
    if (!s) return;
    const now = performance.now();
    this.names = s.names;
    this.setup.setHostName(this.names[0]);
    this.hostTime = s.hostTime;
    this.hostTimeAt = now;
    if (s.round.phase === 'setup' || !s.players) {
      this.round = s.round;
      this.setup.hidden = false;
      this.results.hide();
      this.matchId = -1;
      return;
    }
    this.setup.hidden = true;
    this.loadMap(s.round.map);
    const me = this.local!, physics = this.physics!;
    const fresh = s.matchId !== this.matchId;
    const newRound = fresh || s.round.number !== this.localRound;
    if (!fresh && this.buffer.length && s.tick <= this.buffer[this.buffer.length - 1].t * TICK_RATE) return;
    this.round = s.round;
    this.seed = s.seed;
    const mine = s.players[1];
    if (fresh) {
      this.matchId = s.matchId;
      this.buffer = [];
      this.clockOffset = null;
      this.results.hide();
      this.replay = null;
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
    this.fires = this.fires.filter(f => f.id > s.ackFire);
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
    } else if (!this.fires.length && s.ackFire >= me.lastShot) {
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
    Object.assign(me, { x: mine.x, y: mine.y, z: mine.z, vx: mine.vx, vy: mine.vy, vz: mine.vz, ground: mine.ground });
    physics.setCrouch(me.body, mine.crouch);
    me.crouch = mine.crouch;
    physics.place(me.body, me);
    this.pending = this.pending.filter(c => c.seq > s.ackSeq);
    const live = s.round.phase === 'live' && me.alive;
    if (me.alive) for (const c of this.pending) movePlayer(physics, me, c, live);
    const d = new THREE.Vector3(before.x - me.x, before.y - me.y, before.z - me.z);
    if (!newRound && wasAlive && me.alive && d.length() < 1.25) this.correction.add(d);
    else this.correction.set(0, 0, 0);
  }

  /** Opponent pose for rendering on the guest: ~100 ms behind the host. */
  private interpolated(): PlayerView | null {
    if (!this.buffer.length || this.clockOffset === null) return null;
    const target = performance.now() / 1000 - this.clockOffset - this.interpDelay();
    const b = this.buffer;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > target) i--;
    const hi = b[i], lo = b[Math.max(0, i - 1)];
    const p0 = lo.players[0], p1 = hi.players[0];
    const span = hi.t - lo.t;
    const f = span > 0 ? Math.max(0, Math.min(1, (target - lo.t) / span)) : 1;
    const big = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) > 6;
    const k = big ? 1 : f;
    return {
      ...p1,
      x: p0.x + (p1.x - p0.x) * k, y: p0.y + (p1.y - p0.y) * k, z: p0.z + (p1.z - p0.z) * k,
      yaw: p0.yaw + wrapAngle(p1.yaw - p0.yaw) * k, pitch: p0.pitch + (p1.pitch - p0.pitch) * k,
    };
  }

  // ---------------------------------------------------------------- network in

  private receive(packet: unknown) {
    if (this.ended) return;
    if (this.host) this.receiveCommands(packet);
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
    window.setTimeout(() => this.audio.bolt(), 150);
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
        return;
      }
      case 'hit': {
        for (const t of this.effects.tracers) if (t.owner === e.by && !t.done) { t.done = true; t.points.push(e.pos); break; }
        const v = { x: e.pos.x - myEye.x, y: 0, z: e.pos.z - myEye.z };
        const l = Math.hypot(v.x, v.z) || 1;
        this.effects.bleed(e.pos, { x: v.x / l, y: 0, z: v.z / l });
        if (e.by === this.me) { this.hud.hitMarker(e.head); this.audio.hit(e.head); }
        if (e.victim === this.me) { this.hud.hurt(); this.audio.hurt(); }
        return;
      }
      case 'death': {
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

  private opponent(): PlayerView | null {
    if (this.host) return this.sim?.players[1] ?? null;
    return this.interpolated();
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
    const o = this.interpolated();
    return o ? { x: o.x, y: o.y, z: o.z } : null;
  }

  private eye(): Vec3 {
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
    const zoomFactor = RIFLE.zooms[zoom];
    const scopedScale = zoom > 0 ? this.prefs.scopedSensitivity / zoomFactor : 1;
    const k = 0.0022 * this.prefs.sensitivity * scopedScale;
    if (me?.alive && !this.showingReplay()) {
      this.yaw += mouse.x * k;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - mouse.y * k));
    }
    while (this.input.zoomPresses > 0) {
      this.input.zoomPresses--;
      if (me?.alive) this.wantZoom = (this.wantZoom + 1) % 3;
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
    if (!this.updateReplay(round)) {
      this.camera.position.set(eye.x, eye.y, eye.z);
      this.camera.rotation.set(this.pitch, -this.yaw, 0);
    }
    if (this.mapScene) followSun(this.mapScene, this.camera.position);

    // Players.
    const alpha = this.acc / DT;
    const replaying = this.showingReplay();
    for (const i of [0, 1]) {
      const model = this.models[i];
      const state = i === this.me ? me : this.opponent();
      const pos = this.renderPos(i, alpha);
      if (!model || !state || !pos) { if (model) model.root.visible = false; continue; }
      model.root.visible = i !== this.me || replaying || !state.alive;
      const yaw = i === this.me ? this.yaw : state.yaw;
      const pitch = i === this.me ? this.pitch : state.pitch;
      const moved = dist(pos, this.lastPos[i]);
      const speed = Math.min(12, moved / Math.max(dt, 1e-3));
      this.lastPos[i] = pos;
      model.update(dt, { ...pos, yaw, pitch, crouch: state.crouch, ground: state.ground, speed, alive: state.alive });
      // Footsteps.
      if (state.alive && state.ground && !state.crouch && speed > 2.5 && round?.phase === 'live') {
        this.stepDist[i] += moved;
        if (this.stepDist[i] > PLAYER.stepSpacing) {
          this.stepDist[i] = 0;
          if (i === this.me) this.audio.step(null, true);
          else if (dist(pos, eye) < FOOTSTEP_RANGE) this.audio.step(pos);
        }
      }
    }

    // Glint on the opponent's scope.
    const foe = this.opponent();
    const foeModel = this.models[this.foe];
    if (foe && foeModel && foe.alive && foe.zoom > 0 && !replaying) {
      const lens = foeModel.lensWorld();
      const s = glintStrength(lens, aimDir(foe.yaw, foe.pitch), eye, true);
      const camPos = this.camera.position;
      const clear = s > 0 && (this.worldPhysics()?.clear(lens, { x: camPos.x, y: camPos.y, z: camPos.z }) ?? false);
      this.glint.update(lens, s, camPos, clear, now / 1000);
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
    this.hud.update(dt, {
      names: this.names, me: this.me, round, hp: me?.hp ?? 0, ammo: me?.ammo ?? 0, reloadLeft: reload, boltLeft: bolt,
      zoom, spreadPx, alive: !!me?.alive, replay: replaying, banner, small,
    });
    this.scope.update(replaying ? 0 : zoom, this.camera.fov * DEG, this.root.clientWidth, this.root.clientHeight);
    if (round?.phase === 'finished') {
      if (this.results.root.hidden) {
        this.input.unlock();
        this.results.show(round.winner === this.me, this.names, this.me, round.score);
      }
    }
    if (!this.host && this.round && this.round.phase !== 'setup' && this.lastSnapAt && now - this.lastSnapAt > 3000 && !this.ended) {
      this.hud.setStatus('Connection interrupted. Waiting for the host…');
    } else if (!this.host && this.lastSnapAt && now - this.lastSnapAt < 1000 && this.hudStatusIsInterrupt) {
      this.hud.setStatus('');
    }
    if (this.host && this.sim && this.lastGuestPacket && now - this.lastGuestPacket > 3000) {
      this.hud.setStatus(`Waiting for ${this.names[1]} to reconnect…`);
      this.waitingGuest = true;
    } else if (this.host && this.waitingGuest && now - this.lastGuestPacket < 1000) {
      this.hud.setStatus('');
      this.waitingGuest = false;
    }
    this.hudStatusIsInterrupt = !this.host && !!this.lastSnapAt && now - this.lastSnapAt > 3000;

    this.renderer.render(this.scene, this.camera);
  };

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
    } else if (round.phase === 'live' && ROUND.limit - round.left < 0.8) {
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
    return {
      host: this.host, round: this.round, me: this.mine(), foe: this.opponent(), ended: this.ended,
      relayed: this.transport.relayed, rtt: this.rtt,
    };
  }

  /** Dev only: aim at the opponent's head (holding over for drop) and fire. */
  debugShootAt(part: 'head' | 'body' = 'head') {
    if (!this.dev) return false;
    const me = this.mine(), foe = this.opponent();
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

  /** Dev only: put a player somewhere (host only). */
  debugTeleport(i: number, x: number, y: number, z: number) {
    if (!this.dev || !this.sim) return;
    const p = this.sim.players[i];
    Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0 });
    this.sim.physics.place(p.body, p);
  }
}
