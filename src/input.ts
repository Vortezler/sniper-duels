// Keyboard and mouse, with pointer lock. Works inside Game Hub's sandboxed iframe
// (allow-pointer-lock): the first click focuses the frame and locks the pointer.
export class Input {
  private keys = new Set<string>();
  locked = false;
  /** Accumulated mouse movement since the last read, in pixels. */
  dx = 0;
  dy = 0;
  firePressed = false;
  fireHeld = false;
  zoomPresses = 0;
  reloadPressed = false;
  onLockChange?: (locked: boolean) => void;
  private abort = new AbortController();

  constructor(private target: HTMLElement) {
    const opts = { signal: this.abort.signal };
    const doc = target.ownerDocument;
    doc.addEventListener('keydown', e => {
      if (!this.locked) return;
      // Keep the page from scrolling or the browser from handling game keys.
      if (['Space', 'ControlLeft', 'ControlRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyR'].includes(e.code)) e.preventDefault();
      if (e.code === 'KeyR' && !e.repeat) this.reloadPressed = true;
      this.keys.add(e.code);
    }, opts);
    doc.addEventListener('keyup', e => this.keys.delete(e.code), opts);
    window.addEventListener('blur', () => this.keys.clear(), opts);
    doc.addEventListener('mousemove', e => {
      if (!this.locked) return;
      // Ignore the occasional huge spike some browsers report on lock.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    }, opts);
    doc.addEventListener('mousedown', e => {
      if (!this.locked) return;
      if (e.button === 0) { this.firePressed = true; this.fireHeld = true; }
      if (e.button === 2) this.zoomPresses++;
    }, opts);
    doc.addEventListener('mouseup', e => { if (e.button === 0) this.fireHeld = false; }, opts);
    doc.addEventListener('contextmenu', e => e.preventDefault(), opts);
    doc.addEventListener('pointerlockchange', () => {
      this.locked = doc.pointerLockElement === this.target;
      if (!this.locked) { this.keys.clear(); this.fireHeld = false; }
      this.onLockChange?.(this.locked);
    }, opts);
  }

  async lock() {
    try {
      await (this.target.requestPointerLock as (o?: unknown) => Promise<void> | void).call(this.target, { unadjustedMovement: true });
    } catch {
      try { await this.target.requestPointerLock(); } catch { /* user must click again */ }
    }
  }

  unlock() {
    if (this.target.ownerDocument.pointerLockElement) this.target.ownerDocument.exitPointerLock();
  }

  held(code: string) {
    return this.keys.has(code);
  }

  get moveX() {
    return Number(this.held('KeyD')) - Number(this.held('KeyA'));
  }

  get moveZ() {
    return Number(this.held('KeyW')) - Number(this.held('KeyS'));
  }

  get jump() {
    return this.held('Space');
  }

  get crouch() {
    return this.held('ControlLeft') || this.held('ControlRight') || this.held('KeyC');
  }

  takeMouse() {
    const d = { x: this.dx, y: this.dy };
    this.dx = this.dy = 0;
    return d;
  }

  dispose() {
    this.abort.abort();
    this.unlock();
  }
}
