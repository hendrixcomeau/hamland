/**
 * One frame of player intent. Kept as plain data so it can later be sent over the
 * network (input-based netcode) or recorded for replays.
 */
export interface InputFrame {
  moveX: number; // -1 (left) .. 1 (right)
  moveY: number; // -1 (back) .. 1 (forward)
  sprint: boolean;
  jumpPressed: boolean;
  jumpHeld: boolean;
  interactHeld: boolean;
  interactPressed: boolean;
  eatPressed: boolean;
  qualityPressed: boolean;
  homePressed: boolean;
  digHeld: boolean;
  decoyPressed: boolean;
  customizePressed: boolean;
  journalPressed: boolean;
  ballPressed: boolean;
  boostPressed: boolean;
  fireHeld: boolean;
  /** LMB went down this frame (catches clicks shorter than a frame). */
  firePressed: boolean;
  altPressed: boolean;
  /** 0-based weapon hotkey (1–5), or -1. */
  weaponSelect: number;
  /** Q tapped (cycles weapons in the battle ball). */
  cyclePressed: boolean;
  /** N: mute/unmute. */
  mutePressed: boolean;
  lanternPressed: boolean;
  pingPressed: boolean;
  glowstickPressed: boolean;
  /** Y: Seed Store. */
  storePressed: boolean;
  multiplayerPressed: boolean;
  /** T: teleport home (planting a flag) / back to your flag. */
  teleportPressed: boolean;
  /** P: plant your teleport flag here. */
  flagPressed: boolean;
  /** R: fire / release the grappling hook. */
  grapplePressed: boolean;
  /** U: Upgrade Bench. */
  upgradePressed: boolean;
  /** Q held: emote wheel (on foot). */
  emoteHeld: boolean;
  /** M: build a crate. */
  buildPressed: boolean;
  /** M held: sweep the crosshair to build a wall. */
  buildHeld: boolean;
  /** Delete (Mac: the delete key is Backspace) held: knocks down the Build Yard piece you're looking at. */
  deleteHeld: boolean;
  /** ⌘C / Ctrl+C. */
  copyPressed: boolean;
  /** ⌘Z / Ctrl+Z. */
  undoPressed: boolean;
  /** I held: push-to-talk (voice chat). */
  talkHeld: boolean;
  /** 0: mute / unmute everyone in voice chat. */
  muteAllPressed: boolean;
  lookDX: number;
  lookDY: number;
  zoomDelta: number;
}

const PREVENT_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  private keys = new Set<string>();
  private mouseDown = new Set<number>();
  private mousePressed = new Set<number>();
  private pressed = new Set<string>();
  private dx = 0;
  private dy = 0;
  private zoom = 0;
  private lockListeners: Array<(locked: boolean) => void> = [];
  pointerLocked = false;

  constructor(private readonly el: HTMLElement) {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    };
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      // ⌘/Ctrl shortcuts aren't game input — and macOS never sends keyup for keys
      // released while ⌘ is held, which used to leave movement keys "stuck".
      if (e.metaKey || e.ctrlKey) {
        // ⌘C / Ctrl+C: copy the Build Yard piece you're looking at (unless you've selected some text)
        if (e.code === 'KeyC' && !e.repeat && !window.getSelection()?.toString()) this.pressed.add('Copy');
        // ⌘Z / Ctrl+Z: undo the last thing you built or knocked down
        if (e.code === 'KeyZ' && !e.shiftKey) { if (!e.repeat) this.pressed.add('Undo'); e.preventDefault(); }
        return;
      }
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') this.releaseAll();
    });
    // Any time we might miss a keyup, forget everything that's held.
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
    document.addEventListener('mousedown', (e) => {
      if (!this.pointerLocked && e.target !== el) return;
      this.mouseDown.add(e.button);
      this.mousePressed.add(e.button);
      if (e.button === 1) e.preventDefault(); // no auto-scroll on middle click
    });
    document.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    document.addEventListener('mouseup', (e) => this.mouseDown.delete(e.button));
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('mousemove', (e) => {
      // Pointer-lock look, with click-drag as a fallback when lock is unavailable.
      if (this.pointerLocked || (e.buttons & 1) === 1) {
        this.dx += e.movementX;
        this.dy += e.movementY;
      }
    });
    el.addEventListener(
      'wheel',
      (e) => {
        this.zoom += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === el;
      this.releaseAll();
      for (const fn of this.lockListeners) fn(this.pointerLocked);
    });
  }

  onLockChange(fn: (locked: boolean) => void): void {
    this.lockListeners.push(fn);
  }

  requestLock(): void {
    try {
      const result = this.el.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      /* pointer lock unsupported — drag-to-look still works */
    }
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  /** Drop all held keys/buttons (focus lost, menus, pause). Prevents "moving by itself". */
  releaseAll(): void {
    this.keys.clear();
    this.mouseDown.clear();
    // (a ⌘C that's still waiting to be read survives letting go of ⌘)
    const keep = ['Copy', 'Undo'].filter((k) => this.pressed.has(k));
    this.pressed.clear();
    for (const k of keep) this.pressed.add(k);
    this.mousePressed.clear();
    this.dx = this.dy = this.zoom = 0;
  }

  /** Read and reset edge-triggered state. Call exactly once per rendered frame. */
  sample(): InputFrame {
    if (!document.hasFocus() && this.keys.size) this.releaseAll();
    const frame: InputFrame = {
      moveX: (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0),
      moveY: (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0),
      sprint: this.down('ShiftLeft', 'ShiftRight'),
      jumpPressed: this.pressed.has('Space'),
      jumpHeld: this.down('Space'),
      interactHeld: this.down('KeyE'),
      interactPressed: this.pressed.has('KeyE'),
      eatPressed: this.pressed.has('KeyL'),
      qualityPressed: this.pressed.has('KeyO'),
      homePressed: this.pressed.has('KeyH'),
      digHeld: this.down('KeyG'),
      decoyPressed: this.pressed.has('KeyX'),
      customizePressed: this.pressed.has('KeyC'),
      journalPressed: this.pressed.has('KeyJ'),
      ballPressed: this.pressed.has('KeyB'),
      boostPressed: this.pressed.has('ShiftLeft') || this.pressed.has('ShiftRight'),
      fireHeld: this.mouseDown.has(0),
      firePressed: this.mousePressed.has(0),
      altPressed: this.mousePressed.has(2),
      weaponSelect: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'].findIndex((c) => this.pressed.has(c)),
      cyclePressed: this.pressed.has('KeyQ'),
      mutePressed: this.pressed.has('KeyN'),
      lanternPressed: this.pressed.has('KeyF'),
      pingPressed: this.pressed.has('KeyV'),
      glowstickPressed: this.pressed.has('KeyZ'),
      storePressed: this.pressed.has('KeyY'),
      multiplayerPressed: this.pressed.has('KeyK'),
      teleportPressed: this.pressed.has('KeyT'),
      flagPressed: this.pressed.has('KeyP'),
      grapplePressed: this.pressed.has('KeyR'),
      upgradePressed: this.pressed.has('KeyU'),
      emoteHeld: this.down('KeyQ'),
      buildPressed: this.pressed.has('KeyM'),
      buildHeld: this.down('KeyM'),
      deleteHeld: this.down('Delete') || this.down('Backspace'),
      copyPressed: this.pressed.has('Copy'),
      undoPressed: this.pressed.has('Undo'),
      talkHeld: this.down('KeyI'),
      muteAllPressed: this.pressed.has('Digit0'),
      lookDX: this.dx,
      lookDY: this.dy,
      zoomDelta: this.zoom,
    };
    this.pressed.clear();
    this.mousePressed.clear();
    this.dx = this.dy = this.zoom = 0;
    return frame;
  }
}
