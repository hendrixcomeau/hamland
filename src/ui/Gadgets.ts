/**
 * Things you can USE in the Build Yard:
 *  - 🎹 The piano: two octaves you can play with the mouse or the keyboard (and a song to learn).
 *  - 🖥️ The gaming PC: a little desktop with apps: Arcade, Paint, Notes, Calculator and the Piano.
 * Pure UI; the game opens them and gets told when they close.
 */

type Bus = () => { ctx: AudioContext; bus: GainNode } | null;

const WHITE = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
/** Which white key each black key sits after (C#, D#, F#, G#, A#). */
const BLACK_AFTER = [0, 1, 3, 4, 5];
/** Computer keys for the white keys (two octaves) and for the black keys. */
const WHITE_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', 'KeyZ', 'KeyX', 'KeyC'];
const BLACK_KEYS = ['KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyO', 'KeyP', 'BracketRight', 'Digit1', 'Digit2'];
const label = (code: string) => code.replace('Key', '').replace('Semicolon', ';').replace('Quote', "'").replace('BracketRight', ']').replace('Digit', '');

/** Semitones above middle C for white key i (0..13) and black key j (0..9). */
function whiteSemi(i: number): number {
  const oct = Math.floor(i / 7), n = i % 7;
  return oct * 12 + [0, 2, 4, 5, 7, 9, 11][n];
}
function blackSemi(j: number): number {
  const oct = Math.floor(j / 5), n = j % 5;
  return oct * 12 + [1, 3, 6, 8, 10][n];
}

/** A soft piano-ish note: a couple of oscillators with a quick attack and a long fade. */
function playNote(bus: Bus, semi: number): void {
  const b = bus();
  if (!b) return;
  const { ctx } = b;
  const f = 261.63 * Math.pow(2, semi / 12), t = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.35, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.12, t + 0.25);
  g.gain.exponentialRampToValueAtTime(0.0008, t + 1.8);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(f * 8, t);
  lp.frequency.exponentialRampToValueAtTime(f * 2, t + 1.2);
  g.connect(lp).connect(b.bus);
  for (const [type, mul, vol] of [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]] as [OscillatorType, number, number][]) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f * mul;
    const og = ctx.createGain();
    og.gain.value = vol;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + 1.9);
  }
}

/**
 * Songs the piano can play for you: [semitones above middle C (-1 = rest), beats], and ms per beat.
 * The classics are old public-domain tunes; the others are written just for HamLand.
 */
const SONGS: Record<string, { name: string; beat: number; notes: [number, number][] }> = {
  twinkle: { name: '⭐ Twinkle, Twinkle', beat: 380, notes: [
    [0, 1], [0, 1], [7, 1], [7, 1], [9, 1], [9, 1], [7, 2], [5, 1], [5, 1], [4, 1], [4, 1], [2, 1], [2, 1], [0, 2],
    [7, 1], [7, 1], [5, 1], [5, 1], [4, 1], [4, 1], [2, 2], [7, 1], [7, 1], [5, 1], [5, 1], [4, 1], [4, 1], [2, 2],
    [0, 1], [0, 1], [7, 1], [7, 1], [9, 1], [9, 1], [7, 2], [5, 1], [5, 1], [4, 1], [4, 1], [2, 1], [2, 1], [0, 2]] },
  rat: { name: '🐀 Rat Shuffle (a HamLand original)', beat: 250, notes: [
    [0, 0.5], [12, 0.5], [10, 0.5], [7, 0.5], [5, 0.5], [7, 0.5], [3, 1], [0, 0.5], [0, 0.5], [3, 0.5], [5, 0.5], [6, 0.5], [7, 1.5],
    [7, 0.5], [10, 0.5], [12, 0.5], [10, 0.5], [7, 0.5], [5, 0.5], [3, 0.5], [5, 0.5], [7, 0.5], [3, 0.5], [0, 1.5], [-1, 0.5],
    [0, 0.5], [12, 0.5], [10, 0.5], [7, 0.5], [5, 0.5], [7, 0.5], [3, 1], [0, 0.5], [0, 0.5], [3, 0.5], [5, 0.5], [6, 0.5], [7, 1.5],
    [12, 0.5], [12, 0.5], [15, 0.5], [12, 0.5], [10, 0.5], [7, 0.5], [10, 0.5], [12, 0.5], [7, 0.5], [3, 0.5], [0, 2]] },
  rainy: { name: '🌧️ Slow Rainy Day (a HamLand original)', beat: 450, notes: [
    [9, 1], [12, 1], [16, 2], [14, 1], [12, 1], [11, 2], [12, 1], [9, 1], [7, 2], [9, 3], [-1, 1],
    [9, 1], [12, 1], [17, 2], [16, 1], [14, 1], [12, 2], [11, 1], [12, 1], [14, 1], [16, 1], [12, 3], [-1, 1],
    [16, 1], [19, 1], [21, 2], [19, 1], [16, 1], [14, 2], [12, 1], [14, 1], [16, 2], [9, 1], [11, 1], [12, 2], [9, 4]] },
  joy: { name: '🎶 Ode to Joy (Beethoven)', beat: 360, notes: [
    [4, 1], [4, 1], [5, 1], [7, 1], [7, 1], [5, 1], [4, 1], [2, 1], [0, 1], [0, 1], [2, 1], [4, 1], [4, 1.5], [2, 0.5], [2, 2],
    [4, 1], [4, 1], [5, 1], [7, 1], [7, 1], [5, 1], [4, 1], [2, 1], [0, 1], [0, 1], [2, 1], [4, 1], [2, 1.5], [0, 0.5], [0, 2]] },
  birthday: { name: '🎂 Happy Birthday', beat: 330, notes: [
    [7, 0.75], [7, 0.25], [9, 1], [7, 1], [12, 1], [11, 2], [7, 0.75], [7, 0.25], [9, 1], [7, 1], [14, 1], [12, 2],
    [7, 0.75], [7, 0.25], [19, 1], [16, 1], [12, 1], [11, 1], [9, 2], [17, 0.75], [17, 0.25], [16, 1], [12, 1], [14, 1], [12, 2]] },
};

/** The piano keyboard, as an element you can put anywhere (its own panel, or inside the PC). */
class PianoKeys {
  readonly el = document.createElement('div');
  private timers: number[] = [];

  constructor(private readonly bus: Bus) {
    this.el.className = 'pk';
    const keys = document.createElement('div');
    keys.className = 'pk-keys';
    for (let i = 0; i < 14; i++) {
      const k = document.createElement('button');
      k.className = 'pk-w';
      k.dataset.semi = String(whiteSemi(i));
      k.innerHTML = `<span>${WHITE[i % 7]}</span><small>${label(WHITE_KEYS[i])}</small>`;
      keys.appendChild(k);
    }
    for (let j = 0; j < 10; j++) {
      const k = document.createElement('button');
      k.className = 'pk-b';
      k.dataset.semi = String(blackSemi(j));
      const after = Math.floor(j / 5) * 7 + BLACK_AFTER[j % 5];
      k.style.left = `calc(${((after + 1) / 14) * 100}% - 3.2%)`;
      k.innerHTML = `<small>${label(BLACK_KEYS[j])}</small>`;
      keys.appendChild(k);
    }
    const bar = document.createElement('div');
    bar.className = 'pk-bar';
    bar.innerHTML = `<select class="pk-song">${Object.entries(SONGS).map(([id, sg]) => `<option value="${id}">${sg.name}</option>`).join('')}</select><button class="ghost" data-song>▶ Play song</button><button class="ghost" data-stop>⏹ Stop</button><span>Click the keys, or play with your keyboard: <b>A S D F G H J K L ; ' Z X C</b> (white) · <b>W E T Y U O P ] 1 2</b> (black)</span>`;
    this.el.append(keys, bar);
    keys.addEventListener('pointerdown', (e) => {
      const k = (e.target as HTMLElement).closest<HTMLElement>('[data-semi]');
      if (k) this.hit(k);
    });
    bar.querySelector('[data-song]')!.addEventListener('click', () => this.song(bar.querySelector<HTMLSelectElement>('.pk-song')!.value));
    bar.querySelector('[data-stop]')!.addEventListener('click', () => this.stop());
  }

  private hit(k: HTMLElement): void {
    playNote(this.bus, Number(k.dataset.semi));
    k.classList.add('on');
    setTimeout(() => k.classList.remove('on'), 160);
  }

  /** A key on the computer keyboard (true if it played a note). */
  key(code: string): boolean {
    const wi = WHITE_KEYS.indexOf(code), bi = BLACK_KEYS.indexOf(code);
    const sel = wi >= 0 ? `.pk-w:nth-of-type(${wi + 1})` : bi >= 0 ? `[data-semi="${blackSemi(bi)}"].pk-b` : '';
    if (!sel) return false;
    const k = wi >= 0 ? this.el.querySelectorAll<HTMLElement>('.pk-w')[wi] : this.el.querySelector<HTMLElement>(sel);
    if (k) this.hit(k);
    return true;
  }

  song(id: string): void {
    this.stop();
    const sg = SONGS[id] ?? SONGS.twinkle;
    let t = 0;
    for (const [semi, beats] of sg.notes) {
      const k = semi >= 0 ? this.el.querySelector<HTMLElement>(`[data-semi="${semi}"]`) : null;
      if (k) this.timers.push(window.setTimeout(() => this.hit(k), t));
      t += beats * sg.beat;
    }
  }

  stop(): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
  }
}

/** One overlay panel (a .menu like the others). */
class Overlay {
  readonly el: HTMLElement;
  isOpen = false;
  protected onClose: () => void = () => {};

  constructor(id: string) {
    this.el = document.createElement('div');
    this.el.id = id;
    this.el.className = 'menu';
    (document.getElementById('store')?.parentElement ?? document.body).appendChild(this.el);
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
  }

  protected show(onClose: () => void): void {
    this.onClose = onClose;
    this.isOpen = true;
    this.el.classList.add('show');
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    this.closed();
    this.onClose();
  }

  protected closed(): void {}
}

export class PianoPanel extends Overlay {
  private readonly keys: PianoKeys;

  constructor(bus: Bus) {
    super('piano-panel');
    this.keys = new PianoKeys(bus);
    const card = document.createElement('div');
    card.className = 'menu-card gadget-card';
    card.innerHTML = '<div class="gadget-head"><h2>🎹 Piano</h2><button class="ghost" data-x>Close (Esc)</button></div>';
    card.appendChild(this.keys.el);
    this.el.appendChild(card);
    card.querySelector('[data-x]')!.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.repeat || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Escape') { this.close(); return; }
      if (this.keys.key(e.code)) e.preventDefault();
    });
  }

  open(onClose: () => void): void {
    this.show(onClose);
  }

  protected closed(): void {
    this.keys.stop();
  }
}

const NOTES_KEY = 'hamster-sim/pc-notes', PAINT_KEY = 'hamster-sim/pc-paint', WALL_KEY = 'hamster-sim/pc-wallpaper';
type App = 'desk' | 'paint' | 'notes' | 'calc' | 'piano' | 'settings' | 'music' | 'stats';

/** What the PC needs from the game. */
export interface PcBackend {
  /** Open the arcade (straight into a game if `start` is given). */
  arcade(start?: string): void;
  quality(): string;
  setQuality(q: string): void;
  muted(): boolean;
  setMuted(m: boolean): void;
  /** Mouse look speed, 0.25–3 (1 = normal). */
  sens(): number;
  setSens(v: number): void;
  stats(): [string, string][];
}

const WALLPAPERS: Record<string, [string, string]> = {
  ham: ['🌌 Purple sky', 'linear-gradient(160deg, #3a6ad8, #8a4ad8)'],
  sunset: ['🌅 Sunset', 'linear-gradient(160deg, #ff9a5a, #d84a8a)'],
  forest: ['🌲 Forest', 'linear-gradient(160deg, #2a8a4a, #1a4a3a)'],
  ocean: ['🌊 Ocean', 'linear-gradient(160deg, #3ad0ff, #1a4ad8)'],
  candy: ['🍬 Candy', 'linear-gradient(160deg, #ffb8e0, #b8e8ff)'],
  night: ['🌙 Night', 'linear-gradient(160deg, #10142a, #3a2a5a)'],
};

export class PcPanel extends Overlay {
  private app: App = 'desk';
  private readonly keys: PianoKeys;
  private be: PcBackend | null = null;
  private clock = 0;

  constructor(bus: Bus) {
    super('pc-panel');
    this.keys = new PianoKeys(bus);
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.repeat || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Escape') { if (this.app !== 'desk') this.go('desk'); else this.close(); return; }
      if (this.app === 'piano' && this.keys.key(e.code)) e.preventDefault();
      if (this.app === 'calc') {
        const k = e.key === 'Enter' ? '=' : e.key === 'Backspace' ? 'C' : e.key;
        const b = this.el.querySelector<HTMLButtonElement>(`[data-calc="${CSS.escape(k)}"]`);
        if (b) { b.click(); e.preventDefault(); }
      }
    });
  }

  open(onClose: () => void, backend: PcBackend): void {
    this.be = backend;
    this.show(onClose);
    this.go('desk');
    clearInterval(this.clock);
    this.clock = window.setInterval(() => {
      const c = this.el.querySelector('.pc-clock');
      if (c) c.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }, 1000);
  }

  protected closed(): void {
    clearInterval(this.clock);
    this.keys.stop();
    this.saveNotes();
  }

  private saveNotes(): void {
    const ta = this.el.querySelector<HTMLTextAreaElement>('.pc-notes');
    if (ta) localStorage.setItem(NOTES_KEY, ta.value.slice(0, 20000));
  }

  private go(app: App): void {
    this.saveNotes();
    this.keys.stop();
    this.app = app;
    const titles: Record<App, string> = { desk: 'HamOS', paint: '🎨 Paint', notes: '📝 Notes', calc: '🧮 Calculator', piano: '🎹 Piano', settings: '⚙️ Settings', music: '🎵 Music', stats: '📊 My Stats' };
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.el.innerHTML = `
      <div class="menu-card pc-card">
        <div class="pc-screen">
          <div class="pc-title"><span>${titles[app]}</span><span class="pc-clock">${time}</span>${app !== 'desk' ? '<button class="ghost" data-go="desk">⬅ Desktop</button>' : ''}<button class="ghost" data-x>⏻ Close</button></div>
          <div class="pc-body"></div>
        </div>
      </div>`;
    this.el.querySelector('[data-x]')!.addEventListener('click', () => this.close());
    this.el.querySelector('[data-go]')?.addEventListener('click', () => this.go('desk'));
    const body = this.el.querySelector<HTMLElement>('.pc-body')!;
    if (app === 'desk') this.desk(body);
    else if (app === 'paint') this.paint(body);
    else if (app === 'notes') this.notes(body);
    else if (app === 'calc') this.calc(body);
    else if (app === 'settings') this.settings(body);
    else if (app === 'music') this.music(body);
    else if (app === 'stats') this.stats(body);
    else body.appendChild(this.keys.el);
    const scr = this.el.querySelector<HTMLElement>('.pc-screen')!;
    scr.style.background = (WALLPAPERS[localStorage.getItem(WALL_KEY) ?? 'ham'] ?? WALLPAPERS.ham)[1];
  }

  private desk(body: HTMLElement): void {
    body.classList.add('pc-desk');
    const apps: [string, string, string][] = [['arcade', '🕹️', 'Arcade'], ['g:roadhop', '🛣️', 'Road Hopper'], ['g:muncher', '🧀', 'Maze Muncher'], ['g:snake', '🐍', 'Seed Snake'], ['g:bonk', '🧱', 'Brick Bonk'],
      ['paint', '🎨', 'Paint'], ['notes', '📝', 'Notes'], ['calc', '🧮', 'Calculator'], ['piano', '🎹', 'Piano'], ['music', '🎵', 'Music'], ['stats', '📊', 'My Stats'], ['settings', '⚙️', 'Settings']];
    body.innerHTML = `<div class="pc-hello">🐹 Welcome to HamOS! Pick an app.</div><div class="pc-icons">${apps.map(([id, ic, name]) => `<button class="pc-icon" data-app="${id}"><span>${ic}</span>${name}</button>`).join('')}</div>`;
    body.querySelectorAll<HTMLElement>('[data-app]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.app!;
      if (id === 'arcade' || id.startsWith('g:')) { const be = this.be; this.close(); be?.arcade(id.startsWith('g:') ? id.slice(2) : undefined); return; }
      this.go(id as App);
    }));
  }

  private paint(body: HTMLElement): void {
    const colors = ['#1a1a1a', '#ffffff', '#e8413a', '#ff9a2a', '#ffd23a', '#3ad06a', '#3a8aff', '#9a5aff', '#ff7ac0', '#8a5a32'];
    body.innerHTML = `<div class="pc-paint-tools">${colors.map((c, i) => `<button class="pc-swatch${i === 0 ? ' on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
      <label>Size <input type="range" min="2" max="40" value="8" class="pc-size"></label>
      <button class="ghost" data-fill>🪣 Fill</button><button class="ghost" data-clear>🧽 Clear</button></div>
      <canvas class="pc-canvas" width="640" height="380"></canvas>`;
    const cv = body.querySelector<HTMLCanvasElement>('canvas')!, g = cv.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    const saved = localStorage.getItem(PAINT_KEY);
    if (saved) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0); im.src = saved; }
    let color = colors[0], down = false, last: [number, number] | null = null;
    const size = body.querySelector<HTMLInputElement>('.pc-size')!;
    const save = () => { try { localStorage.setItem(PAINT_KEY, cv.toDataURL('image/png')); } catch { /* (too big to keep) */ } };
    body.querySelectorAll<HTMLElement>('[data-c]').forEach((b) => b.addEventListener('click', () => {
      color = b.dataset.c!;
      body.querySelectorAll('.pc-swatch').forEach((s) => s.classList.toggle('on', s === b));
    }));
    body.querySelector('[data-clear]')!.addEventListener('click', () => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height); save(); });
    body.querySelector('[data-fill]')!.addEventListener('click', () => { g.fillStyle = color; g.fillRect(0, 0, cv.width, cv.height); save(); });
    const at = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height]; };
    cv.addEventListener('pointerdown', (e) => { down = true; last = at(e); cv.setPointerCapture(e.pointerId); const [x, y] = last; g.fillStyle = color; g.beginPath(); g.arc(x, y, Number(size.value) / 2, 0, Math.PI * 2); g.fill(); });
    cv.addEventListener('pointermove', (e) => {
      if (!down || !last) return;
      const p = at(e);
      g.strokeStyle = color; g.lineWidth = Number(size.value); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
      last = p;
    });
    const up = () => { if (down) save(); down = false; last = null; };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }

  private notes(body: HTMLElement): void {
    body.innerHTML = '<textarea class="pc-notes" placeholder="Write anything! It saves by itself."></textarea>';
    const ta = body.querySelector<HTMLTextAreaElement>('textarea')!;
    ta.value = localStorage.getItem(NOTES_KEY) ?? '';
    ta.addEventListener('input', () => this.saveNotes());
    setTimeout(() => ta.focus(), 0);
  }

  private settings(body: HTMLElement): void {
    const be = this.be!;
    const q = be.quality(), wall = localStorage.getItem(WALL_KEY) ?? 'ham';
    body.innerHTML = `<div class="pc-set">
      <div class="pc-row"><b>🖼️ Graphics</b><div>${['low', 'medium', 'high'].map((v) => `<button class="pc-opt${v === q ? ' on' : ''}" data-q="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div></div>
      <div class="pc-row"><b>🔊 Sound</b><div><button class="pc-opt${!be.muted() ? ' on' : ''}" data-snd="on">On</button><button class="pc-opt${be.muted() ? ' on' : ''}" data-snd="off">Off</button></div></div>
      <div class="pc-row"><b>🖱️ Mouse look speed</b><div><input type="range" min="0.25" max="3" step="0.05" value="${be.sens()}" class="pc-sens"> <span class="pc-sens-v">${be.sens().toFixed(2)}×</span></div></div>
      <div class="pc-row"><b>🖥️ Wallpaper</b><div>${Object.entries(WALLPAPERS).map(([id, [name, css]]) => `<button class="pc-wall${id === wall ? ' on' : ''}" data-wall="${id}" title="${name}" style="background:${css}"></button>`).join('')}</div></div>
      <div class="pc-row"><b>🧽 Clean up</b><div><button class="pc-opt" data-wipe="paint">Clear my picture</button><button class="pc-opt" data-wipe="notes">Clear my notes</button></div></div>
      <div class="pc-saved"></div></div>`;
    const saved = body.querySelector<HTMLElement>('.pc-saved')!;
    const ok = (m: string) => { saved.textContent = `✔ ${m}`; };
    body.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.addEventListener('click', () => { be.setQuality(b.dataset.q!); body.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b)); ok(`Graphics: ${b.dataset.q}`); }));
    body.querySelectorAll<HTMLElement>('[data-snd]').forEach((b) => b.addEventListener('click', () => { be.setMuted(b.dataset.snd === 'off'); body.querySelectorAll('[data-snd]').forEach((x) => x.classList.toggle('on', x === b)); ok(`Sound ${b.dataset.snd}`); }));
    const sens = body.querySelector<HTMLInputElement>('.pc-sens')!;
    sens.addEventListener('input', () => { be.setSens(Number(sens.value)); body.querySelector('.pc-sens-v')!.textContent = `${Number(sens.value).toFixed(2)}×`; });
    body.querySelectorAll<HTMLElement>('[data-wall]').forEach((b) => b.addEventListener('click', () => {
      localStorage.setItem(WALL_KEY, b.dataset.wall!);
      body.querySelectorAll('[data-wall]').forEach((x) => x.classList.toggle('on', x === b));
      this.el.querySelector<HTMLElement>('.pc-screen')!.style.background = WALLPAPERS[b.dataset.wall!][1];
      ok(`Wallpaper: ${WALLPAPERS[b.dataset.wall!][0]}`);
    }));
    body.querySelectorAll<HTMLElement>('[data-wipe]').forEach((b) => b.addEventListener('click', () => {
      localStorage.removeItem(b.dataset.wipe === 'paint' ? PAINT_KEY : NOTES_KEY);
      ok(b.dataset.wipe === 'paint' ? 'Picture cleared' : 'Notes cleared');
    }));
  }

  private music(body: HTMLElement): void {
    body.innerHTML = `<div class="pc-hello" style="color:#333;text-shadow:none">🎵 Pick a song. Watch the keys to learn it!</div><div class="pc-songs">${Object.entries(SONGS).map(([id, sg]) => `<button class="pc-opt" data-play="${id}">${sg.name}</button>`).join('')}<button class="pc-opt" data-play="">⏹ Stop</button></div>`;
    body.appendChild(this.keys.el);
    body.querySelectorAll<HTMLElement>('[data-play]').forEach((b) => b.addEventListener('click', () => {
      body.querySelectorAll('[data-play]').forEach((x) => x.classList.toggle('on', x === b && !!b.dataset.play));
      if (b.dataset.play) this.keys.song(b.dataset.play); else this.keys.stop();
    }));
  }

  private stats(body: HTMLElement): void {
    const rows = this.be!.stats();
    body.innerHTML = `<div class="pc-stats">${rows.map(([k, v]) => `<div class="pc-stat"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  }

  private calc(body: HTMLElement): void {
    const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '=', '+', 'C', '(', ')'];
    body.innerHTML = `<div class="pc-calc"><div class="pc-calc-show">0</div><div class="pc-calc-keys">${keys.map((k) => `<button data-calc="${k}">${k === '*' ? '×' : k === '/' ? '÷' : k}</button>`).join('')}</div></div>`;
    const show = body.querySelector<HTMLElement>('.pc-calc-show')!;
    let expr = '';
    body.querySelectorAll<HTMLButtonElement>('[data-calc]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.calc!;
      if (k === 'C') expr = '';
      else if (k === '=') { const v = calculate(expr); expr = v === null ? '' : String(v); show.textContent = v === null ? 'Oops!' : expr; return; }
      else if (expr.length < 40) expr += k;
      show.textContent = expr || '0';
    }));
  }
}

/** A tiny calculator: + − × ÷ and brackets (no eval). Null if it doesn't make sense. */
export function calculate(src: string): number | null {
  const t = src.match(/\d+\.?\d*|\.\d+|[-+*/()]/g) ?? [];
  if (t.join('') !== src.replace(/\s/g, '')) return null;
  let i = 0;
  const expr = (): number => { let v = term(); while (t[i] === '+' || t[i] === '-') { const op = t[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; };
  const term = (): number => { let v = factor(); while (t[i] === '*' || t[i] === '/') { const op = t[i++]; const r = factor(); v = op === '*' ? v * r : v / r; } return v; };
  const factor = (): number => {
    const k = t[i++];
    if (k === '-') return -factor();
    if (k === '(') { const v = expr(); if (t[i++] !== ')') throw new Error('bracket'); return v; }
    const n = Number(k);
    if (k === undefined || Number.isNaN(n)) throw new Error('number');
    return n;
  };
  try {
    const v = expr();
    if (i !== t.length || !Number.isFinite(v)) return null;
    return Math.round(v * 1e10) / 1e10;
  } catch { return null; }
}
