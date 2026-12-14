// The bolt-action rifle: CC0 model by Polyy (public/models/LICENSE-polyy-guns.txt), fitted
// with Counter-Attack Web's `awp` numbers from src/gunModels.ts (MIT, see THIRD_PARTY.md).
// Also the first-person view model with its fire, bolt and reload motion.
import * as THREE from 'three';
import { GLTFLoader, type GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { RIFLE } from '../shared/constants';
import { SKINS, skinMaterial } from './skins';

const FIT = { file: 'bolt_action_sniper_rifle', length: 1.18, grip: [-0.05, 0.316] as const };
/** Where the fitted model puts the pistol grip (matches CS Web's GRIP). */
const GRIP = new THREE.Vector3(0, -0.075, 0.035);

let source: THREE.Object3D | null = null;
let pending: Promise<void> | null = null;

/**
 * Decodes the GLB's embedded textures straight from its bytes. The stock loader fetches a
 * blob: URL, which the page's Content-Security-Policy refuses (same fix as CS Web).
 */
function inlineImages(parser: GLTFParser) {
  const images = new Map<number, Promise<THREE.Texture>>();
  parser.loadImageSource = (index: number) => {
    let made = images.get(index);
    if (!made) {
      const def = parser.json.images[index];
      made = parser.getDependency('bufferView', def.bufferView)
        .then((bytes: ArrayBuffer) => createImageBitmap(new Blob([bytes], { type: def.mimeType })))
        .then((bitmap: ImageBitmap) => {
          const t = new THREE.Texture(bitmap);
          t.needsUpdate = true;
          return t;
        });
      images.set(index, made);
    }
    return made.then(t => t.clone());
  };
  return { name: 'inline_images' };
}

export function loadRifle(base: string) {
  pending ??= (async () => {
    try {
      const loader = new GLTFLoader().register(parser => inlineImages(parser));
      const gltf = await loader.loadAsync(`${base}models/${FIT.file}.glb`);
      gltf.scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.geometry.userData.shared = true;
        (m.material as THREE.Material).userData.shared = true;
      });
      source = gltf.scene;
    } catch (err) {
      console.warn('Rifle model unavailable, using the built-in shape.', err);
    }
  })();
  return pending;
}

/** A simple stand-in if the model failed to load. */
function fallback() {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0x3a3a33 });
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.7, 8), mat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0, -0.55);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.65), wood);
  stock.position.set(0, -0.04, 0.05);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 10), mat);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.06, -0.12);
  g.add(barrel, stock, scope);
  return g;
}

/** A fitted copy: barrel along -z, pistol grip at the origin's GRIP point. `skin` indexes SKINS. */
export function rifleModel(skin = 0): THREE.Object3D {
  if (!source) return fallback();
  const inner = source.clone(true);
  const turn = new THREE.Group();
  const outer = new THREE.Group();
  turn.add(inner);
  turn.rotation.y = Math.PI / 2;
  turn.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(turn);
  const size = box.getSize(new THREE.Vector3());
  turn.scale.setScalar(FIT.length / size.z);
  turn.updateMatrixWorld(true);
  box.setFromObject(turn);
  const c = box.getCenter(new THREE.Vector3());
  turn.position.set(-c.x, -c.y + GRIP.y - FIT.grip[0], -c.z + GRIP.z - FIT.grip[1]);
  const look = SKINS[skin] ?? SKINS[0];
  if (look.pattern) {
    turn.updateMatrixWorld(true);
    const scale = new THREE.Vector3();
    inner.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.getWorldScale(scale);
      mesh.material = skinMaterial(mesh.material as THREE.Material, look, scale.x); // scale.x: metres per model unit
    });
  }
  outer.add(turn);
  return outer;
}

/** Muzzle position in the fitted model's frame. */
export const MUZZLE = new THREE.Vector3(0, 0.0, -0.86);
/** Scope lens (front) in the fitted model's frame, where the glint shows. */
export const LENS = new THREE.Vector3(0, 0.07, -0.33);

/** First-person rifle on the camera, with recoil, bolt and reload motion. */
export class ViewModel {
  readonly root = new THREE.Group();
  private gun: THREE.Object3D;
  private skin = 0;
  private kick = 0;
  private sway = 0;

  constructor(camera: THREE.Camera, skin = 0) {
    this.skin = skin;
    this.gun = rifleModel(skin);
    this.gun.traverse(o => { o.castShadow = false; if ((o as THREE.Mesh).isMesh) o.renderOrder = 5; });
    this.root.add(this.gun);
    this.root.scale.setScalar(0.62);
    camera.add(this.root);
  }

  /** Rebuilds the rifle (after the model loads, or with another skin). */
  replaceModel(skin = this.skin) {
    this.skin = skin;
    this.root.remove(this.gun);
    this.gun = rifleModel(skin);
    this.gun.traverse(o => { o.castShadow = false; if ((o as THREE.Mesh).isMesh) o.renderOrder = 5; });
    this.root.add(this.gun);
  }

  fire() {
    this.kick = 1;
  }

  /** `bolt` and `reload` are seconds left (0 when idle). */
  update(dt: number, opts: { visible: boolean; bolt: number; reload: number; moving: number; aimDown: boolean }) {
    this.root.visible = opts.visible;
    this.kick = Math.max(0, this.kick - dt * 6);
    this.sway += dt * (2 + opts.moving * 6);
    const boltPhase = opts.bolt > 0 ? 1 - opts.bolt / RIFLE.boltCycle : 0;
    const boltArc = opts.bolt > 0 ? Math.sin(Math.min(1, boltPhase * 1.4) * Math.PI) : 0;
    const reloadPhase = opts.reload > 0 ? 1 - opts.reload / RIFLE.reload : 0;
    const reloadDip = opts.reload > 0 ? Math.sin(reloadPhase * Math.PI) : 0;
    const bob = Math.sin(this.sway) * 0.006 * (0.3 + opts.moving);
    this.root.position.set(0.17 + bob * 0.5, -0.19 + Math.abs(bob) - reloadDip * 0.12 - boltArc * 0.02, -0.42 + this.kick * 0.08);
    this.root.rotation.set(this.kick * 0.12 + reloadDip * 0.5, 0.04, boltArc * 0.35 + reloadDip * 0.3);
  }
}
