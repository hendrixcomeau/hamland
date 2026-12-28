/**
 * The gaming-room computer: little games you play for seeds. One comes free; buy more
 * with seeds. Each game pays out seeds from your score (capped per round).
 * Pure UI: the game supplies the wallet and does the buying and paying out.
 */
export const GAMES: Record<string, { name: string; icon: string; price: number; desc: string; how: string; cap: number }> = {
  seedcatch: { name: 'Seed Catch', icon: '🧺', price: 0, desc: 'Catch falling seeds in your bowl. Dodge the pebbles!', how: '←/→ or A/D (or the mouse) to move. 3 lives, 40 seconds.', cap: 25 },
  whack: { name: 'Bonk-a-Rat', icon: '🐀', price: 60, desc: 'Rats pop out of holes: bonk them! Don\'t bonk the bunnies.', how: 'Click the rats. 30 seconds.', cap: 25 },
  memory: { name: 'Snack Match', icon: '🃏', price: 80, desc: 'Flip cards to find matching snack pairs in as few tries as you can.', how: 'Click two cards to flip them. 90 seconds.', cap: 25 },
  hop: { name: 'Hamster Hop', icon: '🐹', price: 100, desc: 'Run, hop over pebbles and logs, and grab seeds on the way.', how: 'Space, ↑ or click to hop. How far can you go?', cap: 30 },
  roadhop: { name: 'Road Hopper', icon: '🛣️', price: 140, desc: 'An endless crossing: hop over roads and ride logs across rivers, as far as you can go. It gets faster the further you get!', how: 'Arrow keys or WASD to hop. 1 seed for every hop forward! Ride the logs, dodge the cars, grab seeds, and don\'t let the screen catch you!', cap: 100000 },
  muncher: { name: 'Maze Muncher', icon: '🧀', price: 160, desc: 'Munch every seed in the maze while rats chase you. Grab cheese and the rats run scared: bonk them!', how: 'Arrow keys or WASD to steer. 3 lives.', cap: 35 },
  snake: { name: 'Seed Snake', icon: '🐍', price: 100, desc: 'A hungry snake of hamsters: eat seeds to grow longer. Don\'t bump into the walls or yourself!', how: 'Arrow keys or WASD to turn.', cap: 30 },
  bonk: { name: 'Brick Bonk', icon: '🧱', price: 120, desc: 'Bounce a pea off your paddle to smash all the bricks.', how: 'Mouse or ←/→ to move. Space or click to launch. 3 lives.', cap: 30 },
  stack: { name: 'Sunflower Stack', icon: '🌻', price: 120, desc: 'Drop sliding blocks to build the tallest tower. Line them up!', how: 'Space or click to drop. Overhangs get chopped off.', cap: 30 },
};

/** Shop counters: work a shift making orders to earn seeds. */
export const JOBS: Record<string, { name: string; icon: string; desc: string; how: string; cap: number }> = {
  tacos: { name: 'Taco Shack', icon: '🌮', desc: 'Make tacos to order.', how: 'Click the ingredients (or press 1–9) to build each order. Faster = bigger tips!', cap: 40 },
  sushi: { name: 'Sushi Bar', icon: '🍣', desc: 'Roll sushi to order.', how: 'Click the ingredients (or press 1–9) to roll each order. Faster = bigger tips!', cap: 40 },
  icecream: { name: 'Ice Cream Parlor', icon: '🍨', desc: 'Scoop sundaes to order.', how: 'Click the ingredients (or press 1–9) to scoop each order. Faster = bigger tips!', cap: 40 },
  pizza: { name: 'Pizza Place', icon: '🍕', desc: 'Top pizzas to order.', how: 'Click the toppings (or press 1–9) to make each order. Faster = bigger tips!', cap: 40 },
};
const info = (id: string) => GAMES[id] ?? JOBS[id];

export interface ArcadeBackend {
  seeds(): number;
  owns(id: string): boolean;
  buy(id: string): { ok: boolean; msg: string };
  /** Pay out a round's seeds. */
  reward(id: string, seeds: number): void;
}

const CW = 640, CH = 400;
const BEST_KEY = 'hamster-sim/arcade/v1';

interface MiniGame {
  done: boolean;
  score: number;
  update(dt: number): void;
  draw(g: CanvasRenderingContext2D): void;
  key(code: string, down: boolean): void;
  click(x: number, y: number): void;
  move(x: number, y: number): void;
  /** Seeds this round earns (before the cap). */
  payout(): number;
  status(): string;
}

export class ArcadePanel {
  private readonly el: HTMLElement;
  isOpen = false;
  private backend: ArcadeBackend | null = null;
  private view: 'list' | 'play' | 'result' = 'list';
  private game: MiniGame | null = null;
  private gameId = '';
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private last = 0;
  private msg = '';
  private ok = true;
  private earned = 0;
  private best: Record<string, number> = {};
  /** Working a shop shift (not the arcade menu). */
  private shift = false;

  constructor(private readonly onClose: () => void, private readonly onEvent: (e: 'buy' | 'bad' | 'win' | 'start') => void) {
    this.el = document.getElementById('arcade')!;
    try { this.best = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>; } catch { this.best = {}; }
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.id === 'arcade' && this.view !== 'play') { this.close(); return; }
      if (t.id === 'ar-close') { this.close(); return; }
      if (t.id === 'ar-back') { if (this.shift) { this.close(); return; } this.stop(); this.view = 'list'; this.render(); return; }
      if (t.id === 'ar-again') { this.start(this.gameId); return; }
      const btn = t.closest<HTMLButtonElement>('button[data-game]');
      if (btn && !btn.disabled && this.backend) {
        const id = btn.dataset.game!;
        if (this.backend.owns(id)) { this.start(id); return; }
        const r = this.backend.buy(id);
        this.msg = r.msg;
        this.ok = r.ok;
        this.onEvent(r.ok ? 'buy' : 'bad');
        this.render();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.code === 'Escape') {
        if (this.view === 'play' && !this.shift) { this.stop(); this.view = 'list'; this.render(); } else this.close();
        return;
      }
      if (this.view === 'play' && this.game) {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!e.repeat) this.game.key(e.code, true);
      }
    });
    window.addEventListener('keyup', (e) => { if (this.isOpen && this.view === 'play' && this.game) this.game.key(e.code, false); });
  }

  /** Work a shift at a shop counter. */
  openShift(backend: ArcadeBackend, job: string): void {
    this.backend = backend;
    this.shift = true;
    this.isOpen = true;
    this.el.classList.add('show');
    this.start(job);
  }

  /** `start`: jump straight into this game (if you own it), e.g. from a PC desktop shortcut. */
  open(backend: ArcadeBackend, start?: string): void {
    this.backend = backend;
    this.shift = false;
    this.view = 'list';
    this.msg = '';
    this.isOpen = true;
    if (start && GAMES[start] && backend.owns(start)) { this.el.classList.add('show'); this.start(start); return; }
    if (start && GAMES[start]) this.msg = `${GAMES[start].icon} ${GAMES[start].name} costs 🌻${GAMES[start].price}: buy it below, then play!`;
    this.render();
    this.el.classList.add('show');
  }

  close(): void {
    if (!this.isOpen) return;
    this.stop();
    this.isOpen = false;
    this.el.classList.remove('show');
    this.onClose();
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.game = null;
  }

  private start(id: string): void {
    this.stop();
    this.gameId = id;
    this.view = 'play';
    this.render();
    this.canvas = this.el.querySelector('canvas');
    const make: Record<string, () => MiniGame> = { seedcatch: () => new SeedCatch(), whack: () => new BonkARat(), memory: () => new SnackMatch(), hop: () => new HamsterHop(), stack: () => new SunflowerStack(), roadhop: () => new RoadHopper(), muncher: () => new MazeMuncher(), snake: () => new SeedSnake(), bonk: () => new BrickBonk(),
      tacos: () => new OrderUp('tacos'), sushi: () => new OrderUp('sushi'), icecream: () => new OrderUp('icecream'), pizza: () => new OrderUp('pizza') };
    this.game = make[id]();
    this.onEvent('start');
    const c = this.canvas!;
    const toLocal = (e: MouseEvent) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * CW, ((e.clientY - r.top) / r.height) * CH] as const; };
    c.addEventListener('mousedown', (e) => { const [x, y] = toLocal(e); this.game?.click(x, y); });
    c.addEventListener('mousemove', (e) => { const [x, y] = toLocal(e); this.game?.move(x, y); });
    this.last = performance.now();
    const loop = (now: number) => {
      const g = this.game;
      if (!g || !this.canvas) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      g.update(dt);
      const ctx = this.canvas.getContext('2d')!;
      g.draw(ctx);
      const st = this.el.querySelector('#ar-status');
      if (st) st.textContent = g.status();
      if (g.done) { this.finish(); return; }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private finish(): void {
    const g = this.game!;
    this.earned = Math.max(0, Math.min(info(this.gameId).cap, Math.floor(g.payout())));
    const prev = this.best[this.gameId] ?? 0;
    const newBest = g.score > prev;
    if (newBest) { this.best[this.gameId] = g.score; try { localStorage.setItem(BEST_KEY, JSON.stringify(this.best)); } catch { /* ignore */ } }
    if (this.earned > 0) this.backend?.reward(this.gameId, this.earned);
    this.onEvent(this.earned > 0 ? 'win' : 'bad');
    this.game = null;
    this.view = 'result';
    this.msg = `${newBest && prev > 0 ? '🏅 New best! ' : ''}Score: ${g.score}`;
    this.render();
  }

  private render(): void {
    const b = this.backend!;
    const seeds = b.seeds();
    const head = `<div class="store-head"><h2>${this.shift ? `${info(this.gameId).icon} ${info(this.gameId).name}: work a shift` : '🖥️ HamPC Arcade'}</h2><div class="wallet">🌻 <b>${seeds}</b> seeds</div><button class="ghost" id="ar-close">Close (Esc)</button></div>`;
    if (this.view === 'play') {
      const g = info(this.gameId);
      this.el.innerHTML = `<div class="menu-card store-card arcade-card">${head}
        <div class="ar-bar"><b>${g.icon} ${g.name}</b><span id="ar-status"></span><button class="ghost" id="ar-back">${this.shift ? 'Clock out' : 'Quit'}</button></div>
        <canvas width="${CW}" height="${CH}" class="ar-canvas"></canvas>
        <div class="store-foot">${g.how}${g.cap < 10000 ? ` Earn up to 🌻${g.cap} a ${this.shift ? 'shift' : 'round'}.` : ' No limit on seeds!'}</div></div>`;
      return;
    }
    if (this.view === 'result') {
      const g = info(this.gameId);
      this.el.innerHTML = `<div class="menu-card store-card arcade-card">${head}
        <div class="ar-result"><div class="ar-big">${g.icon}</div><h3>${this.msg}</h3>
        <p>${this.earned > 0 ? `You earned <b>🌻 ${this.earned} seeds</b>! They went into your stash.` : 'No seeds this time. Have another go!'}</p>
        <p class="si-desc">Best: ${this.best[this.gameId] ?? 0}</p>
        <div class="ar-btns"><button id="ar-again">${this.shift ? 'Work another shift' : 'Play again'}</button><button class="ghost" id="${this.shift ? 'ar-close' : 'ar-back'}">${this.shift ? 'Done' : 'All games'}</button></div></div></div>`;
      return;
    }
    this.el.innerHTML = `<div class="menu-card store-card arcade-card">${head}
      <div class="store-msg ${this.ok ? 'ok' : 'bad'}">${this.msg || '&nbsp;'}</div>
      <div class="store-grid">${Object.entries(GAMES).map(([id, g]) => {
        const own = b.owns(id);
        const afford = g.price <= seeds;
        return `<div class="store-item"><div class="si-icon">${g.icon}</div>
          <div class="si-body"><div class="si-name">${g.name}${own && this.best[id] ? ` <span class="si-tag">Best ${this.best[id]}</span>` : ''}</div><div class="si-desc">${g.desc} ${g.cap < 10000 ? `Up to 🌻${g.cap} a round.` : '🌻 1 seed per hop, no limit!'}</div></div>
          <button data-game="${id}" ${own || afford ? '' : 'disabled'} class="${own || afford ? '' : 'poor'}">${own ? '▶ Play' : `Buy · 🌻${g.price}`}</button></div>`;
      }).join('')}</div>
      <div class="store-foot">Seeds you win go straight into your stash at home.</div></div>`;
  }
}

// ---------------------------------------------------------------------------
// Mini-games
// ---------------------------------------------------------------------------

function bg(g: CanvasRenderingContext2D, top: string, bottom: string): void {
  const grad = g.createLinearGradient(0, 0, 0, CH);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, CW, CH);
}
function emoji(g: CanvasRenderingContext2D, e: string, x: number, y: number, size: number): void {
  g.font = `${size}px serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(e, x, y);
}
function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size = 22, color = '#fff'): void {
  g.font = `bold ${size}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(s, x, y);
}

/** Catch seeds in a bowl; pebbles cost a life. */
class SeedCatch implements MiniGame {
  done = false;
  score = 0;
  private x = CW / 2;
  private target: number | null = null;
  private left = false;
  private right = false;
  private time = 40;
  private lives = 3;
  private spawn = 0;
  private items: { x: number; y: number; v: number; kind: 'seed' | 'nut' | 'rock' }[] = [];
  private pops: { x: number; y: number; t: number; s: string }[] = [];

  key(c: string, d: boolean): void {
    if (c === 'ArrowLeft' || c === 'KeyA') this.left = d;
    if (c === 'ArrowRight' || c === 'KeyD') this.right = d;
    if (d) this.target = null;
  }
  click(): void { /* moving is enough */ }
  move(x: number): void { this.target = x; }

  update(dt: number): void {
    this.time -= dt;
    const t = 1 - this.time / 40;
    if (this.target !== null) this.x += Math.max(-520 * dt, Math.min(520 * dt, this.target - this.x));
    else this.x += ((this.right ? 1 : 0) - (this.left ? 1 : 0)) * 460 * dt;
    this.x = Math.max(40, Math.min(CW - 40, this.x));
    this.spawn -= dt;
    if (this.spawn <= 0) {
      this.spawn = 0.55 - t * 0.3;
      const r = Math.random();
      this.items.push({ x: 30 + Math.random() * (CW - 60), y: -20, v: 150 + t * 200 + Math.random() * 60, kind: r < 0.22 + t * 0.1 ? 'rock' : r > 0.9 ? 'nut' : 'seed' });
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.y += it.v * dt;
      if (it.y > CH - 60 && it.y < CH - 25 && Math.abs(it.x - this.x) < 46) {
        if (it.kind === 'rock') { this.lives--; this.pops.push({ x: it.x, y: it.y, t: 0, s: '💥' }); }
        else { const n = it.kind === 'nut' ? 3 : 1; this.score += n; this.pops.push({ x: it.x, y: it.y, t: 0, s: `+${n}` }); }
        this.items.splice(i, 1);
      } else if (it.y > CH + 20) this.items.splice(i, 1);
    }
    for (const p of this.pops) p.t += dt;
    this.pops = this.pops.filter((p) => p.t < 0.7);
    if (this.time <= 0 || this.lives <= 0) this.done = true;
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#8fd3ff', '#d8f5c8');
    g.fillStyle = '#6fbf4a';
    g.fillRect(0, CH - 22, CW, 22);
    for (const it of this.items) emoji(g, it.kind === 'rock' ? '🪨' : it.kind === 'nut' ? '🌰' : '🌻', it.x, it.y, it.kind === 'seed' ? 30 : 34);
    emoji(g, '🥣', this.x, CH - 42, 64);
    emoji(g, '🐹', this.x, CH - 78, 40);
    for (const p of this.pops) text(g, p.s, p.x, p.y - p.t * 60, 24, p.s === '💥' ? '#c0392b' : '#2a8a3a');
  }

  payout(): number { return this.score / 3; }
  status(): string { return `🌻 ${this.score} · ${'❤️'.repeat(Math.max(0, this.lives))} · ⏱️ ${Math.ceil(Math.max(0, this.time))}s`; }
}

/** Bonk the rats that pop out of the holes; leave the bunnies alone. */
class BonkARat implements MiniGame {
  done = false;
  score = 0;
  private time = 30;
  private spawn = 0.5;
  private holes = Array.from({ length: 9 }, (_, i) => ({ x: 160 + (i % 3) * 160, y: 110 + Math.floor(i / 3) * 110, who: '' as '' | 'rat' | 'bunny', t: 0, life: 0, hit: 0 }));

  key(): void { /* mouse game */ }
  move(): void { /* */ }
  click(x: number, y: number): void {
    for (const h of this.holes) {
      if (!h.who || h.hit > 0 || Math.hypot(x - h.x, y - (h.y - 18)) > 52) continue;
      if (h.who === 'rat') this.score++;
      else this.score = Math.max(0, this.score - 2);
      h.hit = 0.3;
      return;
    }
  }

  update(dt: number): void {
    this.time -= dt;
    const t = 1 - this.time / 30;
    this.spawn -= dt;
    if (this.spawn <= 0) {
      this.spawn = 0.75 - t * 0.4;
      const free = this.holes.filter((h) => !h.who);
      if (free.length) {
        const h = free[Math.floor(Math.random() * free.length)];
        h.who = Math.random() < 0.18 ? 'bunny' : 'rat';
        h.t = 0;
        h.life = 1.15 - t * 0.5;
        h.hit = 0;
      }
    }
    for (const h of this.holes) {
      if (!h.who) continue;
      h.t += dt;
      if (h.hit > 0) { h.hit -= dt; if (h.hit <= 0) h.who = ''; }
      else if (h.t > h.life) h.who = '';
    }
    if (this.time <= 0) this.done = true;
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#a7e07a', '#6fbf4a');
    for (const h of this.holes) {
      g.fillStyle = '#3a2614';
      g.beginPath(); g.ellipse(h.x, h.y + 10, 56, 20, 0, 0, Math.PI * 2); g.fill();
      if (h.who) {
        const up = h.hit > 0 ? 1 : Math.min(1, h.t / 0.12, (h.life - h.t) / 0.12);
        g.save();
        g.beginPath(); g.rect(h.x - 60, h.y - 90, 120, 100); g.clip();
        emoji(g, h.who === 'rat' ? (h.hit > 0 ? '😵' : '🐀') : (h.hit > 0 ? '😢' : '🐰'), h.x, h.y + 30 - up * 48, 58);
        g.restore();
        if (h.hit > 0) text(g, h.who === 'rat' ? 'BONK!' : '-2', h.x, h.y - 62, 22, h.who === 'rat' ? '#fff' : '#c0392b');
      }
      g.fillStyle = '#6a4a2a';
      g.beginPath(); g.ellipse(h.x, h.y + 16, 58, 14, 0, 0, Math.PI); g.fill();
    }
  }

  payout(): number { return this.score / 2; }
  status(): string { return `🐀 ${this.score} bonked · ⏱️ ${Math.ceil(Math.max(0, this.time))}s`; }
}

/** Find the pairs. */
class SnackMatch implements MiniGame {
  done = false;
  score = 0;
  private time = 90;
  private moves = 0;
  private pairs = 0;
  private cards: { e: string; up: boolean; done: boolean }[];
  private open: number[] = [];
  private wait = 0;

  constructor() {
    const set = ['🌻', '🌰', '🍓', '🧀', '🥕', '🍎', '🥜', '🫐'];
    const deck = [...set, ...set].sort(() => Math.random() - 0.5);
    this.cards = deck.map((e) => ({ e, up: false, done: false }));
  }

  key(): void { /* */ }
  move(): void { /* */ }
  click(x: number, y: number): void {
    if (this.wait > 0) return;
    const col = Math.floor((x - 130) / 95), row = Math.floor((y - 12) / 95);
    if (col < 0 || col > 3 || row < 0 || row > 3) return;
    const i = row * 4 + col, c = this.cards[i];
    if (c.up || c.done) return;
    c.up = true;
    this.open.push(i);
    if (this.open.length === 2) {
      this.moves++;
      const [a, b] = this.open.map((n) => this.cards[n]);
      if (a.e === b.e) { a.done = b.done = true; this.pairs++; this.open = []; if (this.pairs === 8) this.done = true; }
      else this.wait = 0.8;
    }
  }

  update(dt: number): void {
    this.time -= dt;
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) { for (const n of this.open) this.cards[n].up = false; this.open = []; }
    }
    this.score = this.pairs === 8 ? Math.max(1, 40 - (this.moves - 8)) : this.pairs;
    if (this.time <= 0) this.done = true;
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#ffe7c2', '#f6c58a');
    this.cards.forEach((c, i) => {
      const x = 130 + (i % 4) * 95, y = 12 + Math.floor(i / 4) * 95;
      g.fillStyle = c.done ? '#c8f0c0' : c.up ? '#fffaf0' : '#e0703a';
      g.beginPath(); g.roundRect(x + 4, y + 4, 86, 86, 12); g.fill();
      if (c.up || c.done) emoji(g, c.e, x + 47, y + 49, 50);
      else text(g, '?', x + 47, y + 49, 40, '#ffe7c2');
    });
  }

  payout(): number { return this.pairs === 8 ? Math.max(6, 30 - (this.moves - 8) * 1.5) : this.pairs; }
  status(): string { return `Pairs ${this.pairs}/8 · Tries ${this.moves} · ⏱️ ${Math.ceil(Math.max(0, this.time))}s`; }
}

/** Side-scrolling run: hop the obstacles, grab the seeds. */
class HamsterHop implements MiniGame {
  done = false;
  score = 0;
  private y = 0;
  private vy = 0;
  private dist = 0;
  private seeds = 0;
  private speed = 300;
  private next = 1;
  private obs: { x: number; w: number; h: number; e: string }[] = [];
  private pickups: { x: number; y: number }[] = [];
  private dead = 0;
  private readonly GROUND = CH - 70;

  private hop(): void {
    if (this.y === 0 && this.dead === 0) this.vy = 640;
  }
  key(c: string, d: boolean): void { if (d && (c === 'Space' || c === 'ArrowUp' || c === 'KeyW')) this.hop(); }
  click(): void { this.hop(); }
  move(): void { /* */ }

  update(dt: number): void {
    if (this.dead > 0) { this.dead += dt; if (this.dead > 0.8) this.done = true; return; }
    this.speed = Math.min(640, 300 + this.dist / 30);
    this.dist += this.speed * dt;
    this.vy -= 1900 * dt;
    this.y = Math.max(0, this.y + this.vy * dt);
    if (this.y === 0) this.vy = 0;
    this.next -= dt;
    if (this.next <= 0) {
      const big = Math.random() < 0.35;
      this.obs.push({ x: CW + 30, w: big ? 46 : 30, h: big ? 36 : 26, e: big ? '🪵' : '🪨' });
      if (Math.random() < 0.6) this.pickups.push({ x: CW + 30 + (big ? 0 : 140), y: 70 + Math.random() * 60 });
      this.next = 0.75 + Math.random() * 0.8 - Math.min(0.35, this.dist / 20000);
    }
    for (const o of this.obs) o.x -= this.speed * dt;
    for (const p of this.pickups) p.x -= this.speed * dt;
    this.obs = this.obs.filter((o) => o.x > -60);
    // Hit? (the hamster is a 36 px box at x 110)
    for (const o of this.obs) if (Math.abs(o.x - 110) < (o.w + 26) / 2 && this.y < o.h - 4) this.dead = 0.001;
    this.pickups = this.pickups.filter((p) => {
      if (Math.abs(p.x - 110) < 30 && Math.abs(p.y - (this.y + 18)) < 34) { this.seeds++; return false; }
      return p.x > -30;
    });
    this.score = Math.floor(this.dist / 50) + this.seeds * 5;
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#9fdcff', '#e8f8ff');
    g.fillStyle = '#6fbf4a';
    g.fillRect(0, this.GROUND, CW, CH - this.GROUND);
    g.fillStyle = '#5aa83a';
    for (let x = -((this.dist * 0.5) % 40); x < CW; x += 40) g.fillRect(x, this.GROUND + 6, 20, 4);
    for (const o of this.obs) emoji(g, o.e, o.x, this.GROUND - o.h / 2, o.h * 1.3);
    for (const p of this.pickups) emoji(g, '🌻', p.x, this.GROUND - p.y, 28);
    g.save();
    g.translate(110, this.GROUND - 20 - this.y);
    if (this.dead > 0) g.rotate(this.dead * 6);
    g.scale(-1, 1); // face right
    emoji(g, '🐹', 0, 0, 44);
    g.restore();
  }

  payout(): number { return this.score / 6; }
  status(): string { return `📏 ${Math.floor(this.dist / 50)} m · 🌻 ${this.seeds} · Score ${this.score}`; }
}

/** Drop sliding blocks to stack them as high as you can. */
class SunflowerStack implements MiniGame {
  done = false;
  score = 0;
  private stack: { x: number; w: number }[] = [{ x: CW / 2 - 120, w: 240 }];
  private cur = { x: 0, w: 240, dir: 1 };
  private speed = 200;
  private cam = 0;
  private chips: { x: number; y: number; w: number; vy: number }[] = [];
  private flash = 0;
  private over = 0;
  private readonly BH = 24;

  key(c: string, d: boolean): void { if (d && (c === 'Space' || c === 'ArrowDown' || c === 'Enter')) this.drop(); }
  click(): void { this.drop(); }
  move(): void { /* */ }

  private drop(): void {
    if (this.over > 0) return;
    const top = this.stack[this.stack.length - 1];
    let x0 = Math.max(top.x, this.cur.x), x1 = Math.min(top.x + top.w, this.cur.x + this.cur.w);
    if (x1 - x0 <= 0) { this.over = 0.001; this.chips.push({ x: this.cur.x, y: this.stack.length, w: this.cur.w, vy: 0 }); return; }
    if (Math.abs(this.cur.x - top.x) < 5) { x0 = top.x; x1 = top.x + top.w; this.flash = 0.3; } // perfect!
    else {
      const cut = this.cur.x < top.x ? { x: this.cur.x, w: top.x - this.cur.x } : { x: x1, w: this.cur.x + this.cur.w - x1 };
      this.chips.push({ ...cut, y: this.stack.length, vy: 0 });
    }
    this.stack.push({ x: x0, w: x1 - x0 });
    this.score = this.stack.length - 1;
    this.speed = Math.min(520, 200 + this.score * 14);
    this.cur = { x: this.score % 2 ? CW : -(x1 - x0), w: x1 - x0, dir: this.score % 2 ? -1 : 1 };
  }

  update(dt: number): void {
    if (this.over > 0) { this.over += dt; if (this.over > 1) this.done = true; }
    else {
      this.cur.x += this.cur.dir * this.speed * dt;
      if (this.cur.x > CW - this.cur.w + 60) this.cur.dir = -1;
      if (this.cur.x < -60) this.cur.dir = 1;
    }
    this.flash = Math.max(0, this.flash - dt);
    const want = Math.max(0, this.stack.length - 10) * this.BH;
    this.cam += (want - this.cam) * Math.min(1, dt * 5);
    for (const c of this.chips) { c.vy += 900 * dt; c.y -= (c.vy * dt) / this.BH; }
    this.chips = this.chips.filter((c) => c.y > -20);
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#ffd9a0', '#8fc8ff');
    const yOf = (i: number) => CH - 30 - (i + 1) * this.BH + this.cam;
    const block = (x: number, i: number, w: number, c: string) => {
      g.fillStyle = c;
      g.fillRect(x, yOf(i), w, this.BH - 2);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x, yOf(i), w, 5);
    };
    g.fillStyle = '#6fbf4a';
    g.fillRect(0, CH - 30 + this.cam, CW, 30);
    this.stack.forEach((s, i) => block(s.x, i, s.w, i === 0 ? '#8a5d33' : `hsl(${40 + (i * 9) % 30}, 90%, ${55 - (i % 2) * 6}%)`));
    for (const c of this.chips) block(c.x, c.y, c.w, '#e0a020');
    if (this.over === 0) block(this.cur.x, this.stack.length, this.cur.w, '#ffd24a');
    if (this.flash > 0) text(g, 'PERFECT! ✨', CW / 2, 60, 30, '#fff');
    emoji(g, '🌻', this.stack[this.stack.length - 1].x + this.stack[this.stack.length - 1].w / 2, yOf(this.stack.length - 1) - 16, 30);
  }

  payout(): number { return this.score * 1.2; }
  status(): string { return `🌻 Height ${this.score}`; }
}

/** Shop counter: customers order a dish; click its ingredients to make it. Quick service, big tips. */
class OrderUp implements MiniGame {
  done = false;
  score = 0;
  private time = 60;
  private tips = 0;
  private strikes = 0;
  private readonly base: string;
  private readonly mains: string[];
  private readonly extras: string[];
  private readonly product: string;
  private readonly bins: string[];
  private order: string[] = [];
  private plate: string[] = [];
  private who = '🐹';
  private patience = 1;
  private patienceMax = 14;
  private queue: string[] = [];
  private fx: { s: string; x: number; y: number; t: number; c: string }[] = [];
  private shake = 0;
  private static readonly FACES = ['🐹', '🐭', '🐰', '🦔', '🐿️', '🐻', '🐱', '🐶', '🦊', '🐸', '🐨', '🐼'];

  constructor(kind: string) {
    const R: Record<string, [string, string[], string[], string]> = {
      tacos: ['🫓', ['🥩', '🍗', '🫘'], ['🥬', '🧀', '🍅', '🌶️', '🥑'], '🌮'],
      sushi: ['🍚', ['🐟', '🦐', '🥒'], ['🥑', '🥕', '🥚', '🌿', '🍋'], '🍣'],
      icecream: ['🧇', ['🍓', '🍫', '🍌'], ['🍒', '🥜', '🍪', '✨', '🍯'], '🍨'],
      pizza: ['🫓', ['🍅', '🧀', '🌿'], ['🍄', '🫑', '🍍', '🥓', '🫒'], '🍕'],
    };
    [this.base, this.mains, this.extras, this.product] = R[kind];
    this.bins = [this.base, ...this.mains, ...this.extras];
    for (let i = 0; i < 3; i++) this.queue.push(this.face());
    this.next();
  }

  private face(): string { return OrderUp.FACES[Math.floor(Math.random() * OrderUp.FACES.length)]; }

  private next(): void {
    this.who = this.queue.shift() ?? this.face();
    this.queue.push(this.face());
    const extras = [...this.extras].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * Math.min(3, 1 + this.score / 3)));
    this.order = [this.base, this.mains[Math.floor(Math.random() * this.mains.length)], ...extras];
    this.plate = [];
    this.patienceMax = Math.max(7, 14 - this.score * 0.5);
    this.patience = 1;
  }

  private add(ing: string): void {
    if (this.plate.includes(ing)) return;
    if (!this.order.includes(ing) || (this.plate.length === 0 && ing !== this.base)) {
      // Wrong! Binned, and the customer gets impatient
      this.fx.push({ s: this.plate.length === 0 && this.order.includes(ing) ? `${this.base} first!` : 'Oops! 🗑️', x: 320, y: 230, t: 0, c: '#c0392b' });
      this.plate = [];
      this.patience = Math.max(0, this.patience - 0.15);
      this.shake = 0.3;
      return;
    }
    this.plate.push(ing);
    if (this.plate.length === this.order.length) {
      const tip = 2 + Math.round(this.patience * 3);
      this.tips += tip;
      this.score++;
      this.fx.push({ s: `${this.product} +🌻${tip}`, x: 320, y: 200, t: 0, c: '#2a8a3a' });
      this.next();
    }
  }

  key(c: string, d: boolean): void {
    if (!d) return;
    const m = /^Digit([1-9])$/.exec(c);
    if (m) { const i = Number(m[1]) - 1; if (i < this.bins.length) this.add(this.bins[i]); }
  }
  move(): void { /* */ }
  click(x: number, y: number): void {
    const w = CW / this.bins.length;
    if (y > 318 && y < 392) { const i = Math.floor(x / w); if (i >= 0 && i < this.bins.length) this.add(this.bins[i]); }
  }

  update(dt: number): void {
    this.time -= dt;
    this.patience -= dt / this.patienceMax;
    this.shake = Math.max(0, this.shake - dt);
    if (this.patience <= 0) {
      this.strikes++;
      this.fx.push({ s: 'Too slow! 😤', x: 320, y: 120, t: 0, c: '#c0392b' });
      this.next();
    }
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < 1);
    if (this.time <= 0 || this.strikes >= 3) this.done = true;
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#ffe9c8', '#f3c98e');
    // Counter
    g.fillStyle = '#8a5d33';
    g.fillRect(0, 170, CW, 14);
    g.fillStyle = '#c89060';
    g.fillRect(0, 184, CW, 126);
    // Queue and customer
    this.queue.forEach((f, i) => emoji(g, f, 40 + i * 44, 140, 30));
    const sx = this.shake > 0 ? (Math.random() - 0.5) * 8 : 0;
    emoji(g, this.who, 210 + sx, 110, 84);
    // Order bubble
    g.fillStyle = '#fff';
    g.beginPath(); g.roundRect(290, 40, 300, 84, 18); g.fill();
    g.beginPath(); g.moveTo(292, 92); g.lineTo(262, 104); g.lineTo(296, 72); g.fill();
    this.order.forEach((ing, i) => {
      const x = 326 + i * 54;
      emoji(g, ing, x, 82, 38);
      if (this.plate.includes(ing)) { g.strokeStyle = '#2a8a3a'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - 16, 82); g.lineTo(x - 4, 96); g.lineTo(x + 18, 66); g.stroke(); }
    });
    // Patience bar
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(150, 160, 120, 8);
    g.fillStyle = this.patience > 0.5 ? '#3ab04a' : this.patience > 0.25 ? '#f0a020' : '#d8483a';
    g.fillRect(150, 160, 120 * Math.max(0, this.patience), 8);
    // Plate
    g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(320, 250, 110, 34, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ddd'; g.lineWidth = 3; g.stroke();
    this.plate.forEach((ing, i) => emoji(g, ing, 320 - (this.plate.length - 1) * 22 + i * 44, 244 - (i === 0 ? 0 : 6), i === 0 ? 54 : 36));
    // Ingredient bins
    const w = CW / this.bins.length;
    this.bins.forEach((ing, i) => {
      g.fillStyle = i === 0 ? '#ffe7a8' : i <= this.mains.length ? '#ffd0c0' : '#d8f0c8';
      g.beginPath(); g.roundRect(i * w + 4, 320, w - 8, 70, 12); g.fill();
      emoji(g, ing, i * w + w / 2, 350, 34);
      text(g, String(i + 1), i * w + 14, 332, 13, '#7a5a3a');
    });
    for (const f of this.fx) text(g, f.s, f.x, f.y - f.t * 50, 26, f.c);
  }

  payout(): number { return this.tips; }
  status(): string { return `${this.product} ${this.score} served · 🌻 ${this.tips} tips · ${'❌'.repeat(this.strikes)}${'▫️'.repeat(3 - this.strikes)} · ⏱️ ${Math.ceil(Math.max(0, this.time))}s`; }
}


// ---------------------------------------------------------------------------
// More games: a road-and-river crossing, a maze chase, a snake and a brick breaker
// (classic arcade ideas, with HamLand's own hamsters, rats, seeds and cheese)
// ---------------------------------------------------------------------------

const KEY_DIR: Record<string, [number, number]> = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };

/**
 * Road Hopper: an endless crossing. Grass, roads and rivers go on forever (getting faster the further
 * you get) and the screen slowly creeps up behind you, so keep hopping!
 */
type HopRow = { kind: 'grass' | 'road' | 'river'; dir: number; speed: number; items: { x: number; w: number; e: string }[]; seeds: number[]; bush: number[] };
class RoadHopper implements MiniGame {
  done = false;
  score = 0;
  private readonly C = 20; // columns (small hops)
  private readonly cw = CW / 20;
  private readonly rh = 32;
  private col = 10;
  private row = 0;
  private ride = 0; // drift while riding a log (px)
  private best = 0;
  private seeds = 0;
  private lives = 3;
  private dead = 0;
  private cam = -2; // the row at the bottom of the screen
  private rows = new Map<number, HopRow>();
  private kinds: HopRow['kind'][] = [];

  private kindOf(r: number): HopRow['kind'] {
    while (this.kinds.length <= r) {
      const n = this.kinds.length;
      if (n < 3) { this.kinds.push('grass'); continue; }
      const hard = Math.min(1, n / 250);
      const block = Math.random() < 0.55 ? 'road' : 'river';
      const len = 1 + Math.floor(Math.random() * (2 + hard * 3));
      for (let k = 0; k < len; k++) this.kinds.push(block);
      for (let k = 0, g = Math.random() < 0.7 - hard * 0.3 ? 1 : 2; k < g; k++) this.kinds.push('grass');
    }
    return this.kinds[r];
  }

  private rowAt(r: number): HopRow {
    let row = this.rows.get(r);
    if (row) return row;
    const kind = r < 0 ? 'grass' : this.kindOf(r);
    const hard = 1 + Math.max(0, r) / 120;
    const dir = Math.random() < 0.5 ? 1 : -1;
    row = { kind, dir, speed: 0, items: [], seeds: [], bush: [] };
    if (kind === 'road') {
      const truck = Math.random() < 0.3;
      row.speed = (60 + Math.random() * 90) * hard;
      const n = 2 + Math.floor(Math.random() * 2 + Math.min(2, r / 100));
      const w = truck ? 64 : 42, e = truck ? ['🚚'] : ['🚗', '🚙', '🚕', '🏎️'];
      for (let k = 0; k < n; k++) row.items.push({ x: (k / n) * (CW + 80) + Math.random() * 40, w, e: e[Math.floor(Math.random() * e.length)] });
    } else if (kind === 'river') {
      row.speed = (35 + Math.random() * 50) * Math.min(1.8, hard);
      const pads = Math.random() < 0.35;
      const n = pads ? 4 : 3, w = Math.max(70, (pads ? 90 : 150) - r / 6);
      for (let k = 0; k < n; k++) row.items.push({ x: (k / n) * (CW + w) + Math.random() * 30, w, e: pads ? '🪷' : '🪵' });
    } else if (r > 2) {
      for (let c = 0; c < this.C; c++) {
        const rnd = Math.random();
        if (rnd < 0.08) row.seeds.push(c);
        else if (rnd < 0.16 && c !== this.col) row.bush.push(c);
      }
    }
    this.rows.set(r, row);
    return row;
  }

  private px(): number { return (this.col + 0.5) * this.cw + this.ride; }
  private sy(r: number): number { return CH - (r - this.cam + 0.5) * this.rh; }

  key(c: string, d: boolean): void {
    if (!d || this.dead > 0) return;
    const v = KEY_DIR[c];
    if (!v) return;
    const nc = Math.round(this.px() / this.cw - 0.5) + v[0], nr = this.row - v[1];
    if (nc < 0 || nc >= this.C || nr < Math.ceil(this.cam)) return;
    if (this.rowAt(nr).bush.includes(nc)) return; // bushes block the way
    this.col = nc; this.row = nr; this.ride = 0;
    const g = this.rowAt(nr);
    const si = g.seeds.indexOf(nc);
    if (si >= 0) { g.seeds.splice(si, 1); this.seeds++; }
    if (nr > this.best) this.best = nr;
  }
  click(x: number, y: number): void {
    const dx = x - this.px(), dy = y - this.sy(this.row);
    this.key(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : dy > 0 ? 'ArrowDown' : 'ArrowUp', true);
  }
  move(): void { /* */ }

  update(dt: number): void {
    for (let r = Math.floor(this.cam) - 1; r < this.cam + CH / this.rh + 1; r++) {
      const l = this.rowAt(r);
      for (const it of l.items) {
        it.x += l.dir * l.speed * dt;
        if (l.dir > 0 && it.x > CW + it.w) it.x -= CW + it.w * 2;
        if (l.dir < 0 && it.x < -it.w) it.x += CW + it.w * 2;
      }
    }
    for (const k of this.rows.keys()) if (k < this.cam - 3) this.rows.delete(k);
    this.score = this.best * 10 + this.seeds * 25;
    if (this.dead > 0) {
      this.dead += dt;
      if (this.dead > 0.9) {
        this.lives--;
        if (this.lives <= 0) { this.done = true; return; }
        // Back on the nearest grass at or below where you were (and the screen backs up to it)
        let r = this.row;
        while (r > 0 && this.rowAt(r).kind !== 'grass') r--;
        this.row = r; this.ride = 0; this.dead = 0;
        this.rowAt(r).bush = this.rowAt(r).bush.filter((c) => c !== this.col);
        this.cam = Math.min(this.cam, r - 2);
      }
      return;
    }
    // The screen follows you up, and creeps up on its own too (faster the further you are)
    this.cam = Math.max(this.cam + dt * (0.25 + this.best / 400), this.row - 4);
    if (this.sy(this.row) > CH + this.rh * 0.2) { this.dead = 0.001; return; }
    const lane = this.rowAt(this.row), hx = this.px();
    if (lane.kind === 'road') {
      if (lane.items.some((it) => Math.abs(it.x - hx) < it.w / 2 + 8)) this.dead = 0.001;
    } else if (lane.kind === 'river') {
      if (!lane.items.some((it) => Math.abs(it.x - hx) < it.w / 2)) this.dead = 0.001;
      else { this.ride += lane.dir * lane.speed * dt; if (hx < 6 || hx > CW - 6) this.dead = 0.001; }
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    const rh = this.rh;
    for (let r = Math.floor(this.cam) - 1; r < this.cam + CH / rh + 1; r++) {
      const l = this.rowAt(r), y = this.sy(r);
      g.fillStyle = l.kind === 'road' ? '#4a4a52' : l.kind === 'river' ? '#2a7ad8' : (r % 2 ? '#6fbf4a' : '#66b444');
      g.fillRect(0, y - rh / 2, CW, rh + 1);
      if (l.kind === 'road' && this.rowAt(r + 1).kind === 'road') { g.fillStyle = '#f0e8a0'; for (let x = 0; x < CW; x += 50) g.fillRect(x, y - rh / 2 - 1, 24, 3); }
      for (const c of l.bush) emoji(g, '🌳', (c + 0.5) * this.cw, y, 26);
      for (const c of l.seeds) emoji(g, '🌻', (c + 0.5) * this.cw, y, 20);
      for (const it of l.items) {
        if (l.kind === 'river') {
          g.fillStyle = it.e === '🪷' ? '#3aa84a' : '#8a5a2a';
          g.beginPath(); g.roundRect(it.x - it.w / 2, y - 11, it.w, 22, 10); g.fill();
          if (it.e === '🪷') for (let q = -1; q <= 1; q++) emoji(g, '🪷', it.x + (q * it.w) / 3, y, 18);
        } else { g.save(); g.translate(it.x, y); if (l.dir > 0) g.scale(-1, 1); emoji(g, it.e, 0, 0, 28); g.restore(); }
      }
    }
    g.save();
    g.translate(this.px(), this.sy(this.row));
    if (this.dead > 0) { g.rotate(this.dead * 8); g.globalAlpha = Math.max(0, 1 - this.dead); }
    emoji(g, '🐹', 0, 0, 24);
    g.restore();
  }

  /** 1 seed for every hop forward onto a new row (sideways and back don't count), plus the seeds you grab. */
  payout(): number { return this.best + this.seeds; }
  status(): string { return `❤️ ${this.lives} · 📏 ${this.best} rows · 🌻 +${this.best + this.seeds} seeds · Score ${this.score}`; }
}

const MAZE = [
  '###################',
  '#o.......#.......o#',
  '#.##.###.#.###.##.#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.###.#.###.####',
  '#........R........#',
  '#.##.###.#.###.##.#',
  '#o.#.....P.....#.o#',
  '#..#.#.#####.#.#..#',
  '#....#.......#....#',
  '###################',
];

/** Eat every seed in the maze while the rats chase you; cheese turns the tables. */
class MazeMuncher implements MiniGame {
  done = false;
  score = 0;
  private readonly cs = 30;
  private readonly ox = (CW - 19 * 30) / 2;
  private readonly oy = (CH - 13 * 30) / 2;
  private grid: string[][] = [];
  private seedsLeft = 0;
  private lives = 3;
  private level = 1;
  private scared = 0;
  private dead = 0;
  private me = { x: 9, y: 9, dx: 0, dy: 0, want: [0, 0] as [number, number], t: 0, px: 9, py: 9 };
  private rats: { x: number; y: number; dx: number; dy: number; t: number; px: number; py: number; home: [number, number]; wait: number; eaten: number }[] = [];

  constructor() { this.reset(true); }

  private reset(full: boolean): void {
    if (full) {
      this.grid = MAZE.map((r) => r.split(''));
      this.seedsLeft = this.grid.flat().filter((c) => c === '.' || c === 'o').length;
    }
    this.me = { x: 9, y: 9, dx: 0, dy: 0, want: [0, 0], t: 0, px: 9, py: 9 };
    this.rats = [[9, 7], [8, 7], [10, 7]].map(([x, y], i) => ({ x, y, dx: 0, dy: 0, t: 0, px: x, py: y, home: [x, y] as [number, number], wait: 1 + i * 2.5, eaten: 0 }));
    this.scared = 0;
  }

  private open(x: number, y: number): boolean { return this.grid[y]?.[x] !== undefined && this.grid[y][x] !== '#'; }

  key(c: string, d: boolean): void { const v = KEY_DIR[c]; if (d && v) this.me.want = v; }
  click(x: number, y: number): void {
    const dx = x - (this.ox + (this.me.px + 0.5) * this.cs), dy = y - (this.oy + (this.me.py + 0.5) * this.cs);
    this.me.want = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
  }
  move(): void { /* */ }

  update(dt: number): void {
    if (this.dead > 0) {
      this.dead += dt;
      if (this.dead > 1.2) { this.lives--; this.dead = 0; if (this.lives <= 0) this.done = true; else this.reset(false); }
      return;
    }
    this.scared = Math.max(0, this.scared - dt);
    // You: one cell at a time, turning as soon as the way you want is open
    const me = this.me, mySpeed = 6.5;
    me.t += dt * mySpeed;
    while (me.t >= 1) {
      me.t -= 1;
      me.x += me.dx; me.y += me.dy;
      const c = this.grid[me.y][me.x];
      if (c === '.' || c === 'o') {
        this.grid[me.y][me.x] = ' ';
        this.seedsLeft--;
        this.score += c === 'o' ? 50 : 10;
        if (c === 'o') { this.scared = 7; for (const r of this.rats) r.eaten = 0; }
      }
      if (this.open(me.x + me.want[0], me.y + me.want[1])) { me.dx = me.want[0]; me.dy = me.want[1]; }
      if (!this.open(me.x + me.dx, me.y + me.dy)) { me.dx = 0; me.dy = 0; }
    }
    if (me.dx === 0 && me.dy === 0) { me.t = 0; if (this.open(me.x + me.want[0], me.y + me.want[1])) { me.dx = me.want[0]; me.dy = me.want[1]; } }
    me.px = me.x + me.dx * me.t; me.py = me.y + me.dy * me.t;
    if (this.seedsLeft <= 0) { this.score += 300; this.level++; this.reset(true); return; }
    // Rats: at every cell pick the way that gets closest to you (or furthest, when scared)
    for (const r of this.rats) {
      if (r.wait > 0) { r.wait -= dt; continue; }
      const sp = (this.scared > 0 ? 3.2 : 4.6) + this.level * 0.35;
      r.t += dt * sp;
      while (r.t >= 1) {
        r.t -= 1;
        r.x += r.dx; r.y += r.dy;
        const opts = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]).filter(([dx, dy]) => this.open(r.x + dx, r.y + dy) && !(dx === -r.dx && dy === -r.dy && (r.dx || r.dy)));
        const choices = opts.length ? opts : ([[-r.dx, -r.dy]] as [number, number][]);
        const score = ([dx, dy]: [number, number]) => Math.hypot(r.x + dx - me.x, r.y + dy - me.y) * (this.scared > 0 ? -1 : 1) + Math.random() * 2.2;
        const [bx, by] = choices.reduce((a, b) => (score(b) < score(a) ? b : a));
        r.dx = bx; r.dy = by;
      }
      r.px = r.x + r.dx * r.t; r.py = r.y + r.dy * r.t;
      if (Math.hypot(r.px - me.px, r.py - me.py) < 0.6) {
        if (this.scared > 0) {
          this.score += 200;
          r.x = r.home[0]; r.y = r.home[1]; r.px = r.x; r.py = r.y; r.t = 0; r.dx = 0; r.dy = 0; r.wait = 3;
        } else { this.dead = 0.001; return; }
      }
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    g.fillStyle = '#10142a'; g.fillRect(0, 0, CW, CH);
    const cs = this.cs, ox = this.ox, oy = this.oy;
    for (let y = 0; y < 13; y++) for (let x = 0; x < 19; x++) {
      const c = this.grid[y][x], X = ox + x * cs, Y = oy + y * cs;
      if (c === '#') { g.fillStyle = '#8a5a2a'; g.beginPath(); g.roundRect(X + 2, Y + 2, cs - 4, cs - 4, 6); g.fill(); }
      else if (c === '.') { g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(X + cs / 2, Y + cs / 2, 3.5, 0, Math.PI * 2); g.fill(); }
      else if (c === 'o') emoji(g, '🧀', X + cs / 2, Y + cs / 2, 20 + Math.sin(performance.now() / 150) * 2);
    }
    for (const r of this.rats) {
      const flash = this.scared > 0 && (this.scared > 2 || Math.floor(this.scared * 6) % 2 === 0);
      emoji(g, flash ? '😱' : '🐀', ox + (r.px + 0.5) * cs, oy + (r.py + 0.5) * cs, 24);
    }
    g.save();
    g.translate(ox + (this.me.px + 0.5) * cs, oy + (this.me.py + 0.5) * cs);
    if (this.dead > 0) { g.rotate(this.dead * 10); g.scale(1 - this.dead / 1.3, 1 - this.dead / 1.3); }
    if (this.me.dx > 0) g.scale(-1, 1);
    emoji(g, '🐹', 0, 0, 26);
    g.restore();
  }

  payout(): number { return this.score / 40; }
  status(): string { return `❤️ ${this.lives} · Level ${this.level} · 🌻 ${this.seedsLeft} left${this.scared > 0 ? ' · 🧀 RATS SCARED!' : ''} · Score ${this.score}`; }
}

/** A snake of hamsters: eat seeds, grow longer, don't crash. */
class SeedSnake implements MiniGame {
  done = false;
  score = 0;
  private readonly cs = 20;
  private readonly W = CW / 20;
  private readonly H = CH / 20;
  private body: [number, number][] = [[10, 10], [9, 10], [8, 10]];
  private dir: [number, number] = [1, 0];
  private next: [number, number] = [1, 0];
  private food: [number, number] = [20, 10];
  private t = 0;
  private dead = 0;

  constructor() { this.place(); }

  private place(): void {
    do this.food = [Math.floor(Math.random() * this.W), Math.floor(Math.random() * this.H)];
    while (this.body.some(([x, y]) => x === this.food[0] && y === this.food[1]));
  }

  key(c: string, d: boolean): void {
    const v = KEY_DIR[c];
    if (d && v && !(v[0] === -this.dir[0] && v[1] === -this.dir[1])) this.next = v;
  }
  click(x: number, y: number): void {
    const [hx, hy] = this.body[0];
    const dx = x - (hx + 0.5) * this.cs, dy = y - (hy + 0.5) * this.cs;
    this.key(this.dir[0] !== 0 ? (dy > 0 ? 'ArrowDown' : 'ArrowUp') : dx > 0 ? 'ArrowRight' : 'ArrowLeft', true);
  }
  move(): void { /* */ }

  update(dt: number): void {
    if (this.dead > 0) { this.dead += dt; if (this.dead > 1) this.done = true; return; }
    this.t += dt;
    const step = Math.max(0.055, 0.14 - this.body.length * 0.002);
    while (this.t >= step) {
      this.t -= step;
      this.dir = this.next;
      const [hx, hy] = this.body[0];
      const n: [number, number] = [hx + this.dir[0], hy + this.dir[1]];
      if (n[0] < 0 || n[1] < 0 || n[0] >= this.W || n[1] >= this.H || this.body.some(([x, y]) => x === n[0] && y === n[1])) { this.dead = 0.001; return; }
      this.body.unshift(n);
      if (n[0] === this.food[0] && n[1] === this.food[1]) { this.score += 10; this.place(); } else this.body.pop();
    }
  }

  draw(g: CanvasRenderingContext2D): void {
    g.fillStyle = '#7ac85a'; g.fillRect(0, 0, CW, CH);
    g.fillStyle = '#6ab84a';
    for (let y = 0; y < this.H; y++) for (let x = (y % 2); x < this.W; x += 2) g.fillRect(x * this.cs, y * this.cs, this.cs, this.cs);
    emoji(g, '🌻', (this.food[0] + 0.5) * this.cs, (this.food[1] + 0.5) * this.cs, 18);
    this.body.forEach(([x, y], i) => {
      if (i === 0) emoji(g, this.dead > 0 ? '😵' : '🐹', (x + 0.5) * this.cs, (y + 0.5) * this.cs, 20);
      else { g.fillStyle = i % 2 ? '#d89a5a' : '#c8884a'; g.beginPath(); g.arc((x + 0.5) * this.cs, (y + 0.5) * this.cs, 8, 0, Math.PI * 2); g.fill(); }
    });
  }

  payout(): number { return this.score / 8; }
  status(): string { return `🐹 Length ${this.body.length} · Score ${this.score}`; }
}

/** Break all the bricks with a bouncing pea. */
class BrickBonk implements MiniGame {
  done = false;
  score = 0;
  private padX = CW / 2;
  private readonly padW = 96;
  private ball = { x: CW / 2, y: CH - 50, vx: 0, vy: 0, stuck: true };
  private bricks: { x: number; y: number; hp: number; c: string }[] = [];
  private lives = 3;
  private level = 1;
  private keys = { l: false, r: false };

  constructor() { this.build(); }

  private build(): void {
    const cols = ['#ff5a6a', '#ff9a3a', '#ffd23a', '#5ad06a', '#3a8aff', '#a05aff'];
    this.bricks = [];
    for (let r = 0; r < 5 + Math.min(2, this.level - 1); r++) for (let c = 0; c < 10; c++) this.bricks.push({ x: 20 + c * 60, y: 40 + r * 24, hp: r === 0 && this.level > 1 ? 2 : 1, c: cols[r % cols.length] });
  }

  private launch(): void {
    if (!this.ball.stuck) return;
    const sp = 330 + this.level * 30;
    this.ball.stuck = false;
    this.ball.vx = (Math.random() - 0.5) * sp * 0.8;
    this.ball.vy = -sp;
  }
  key(c: string, d: boolean): void {
    if (c === 'ArrowLeft' || c === 'KeyA') this.keys.l = d;
    if (c === 'ArrowRight' || c === 'KeyD') this.keys.r = d;
    if (d && (c === 'Space' || c === 'ArrowUp' || c === 'KeyW')) this.launch();
  }
  click(): void { this.launch(); }
  move(x: number): void { this.padX = Math.max(this.padW / 2, Math.min(CW - this.padW / 2, x)); }

  update(dt: number): void {
    if (this.keys.l) this.move(this.padX - 520 * dt);
    if (this.keys.r) this.move(this.padX + 520 * dt);
    const b = this.ball;
    if (b.stuck) { b.x = this.padX; b.y = CH - 44; return; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.x < 8) { b.x = 8; b.vx = Math.abs(b.vx); }
    if (b.x > CW - 8) { b.x = CW - 8; b.vx = -Math.abs(b.vx); }
    if (b.y < 8) { b.y = 8; b.vy = Math.abs(b.vy); }
    // Paddle: where it hits sets the angle
    if (b.vy > 0 && b.y > CH - 40 && b.y < CH - 24 && Math.abs(b.x - this.padX) < this.padW / 2 + 6) {
      const sp = Math.hypot(b.vx, b.vy) * 1.01, k = (b.x - this.padX) / (this.padW / 2);
      b.vx = sp * Math.sin(k * 1.05); b.vy = -sp * Math.cos(k * 1.05);
    }
    if (b.y > CH + 10) {
      this.lives--;
      if (this.lives <= 0) { this.done = true; return; }
      b.stuck = true;
    }
    for (const br of this.bricks) {
      if (br.hp <= 0) continue;
      if (b.x > br.x - 6 && b.x < br.x + 56 + 6 && b.y > br.y - 6 && b.y < br.y + 18 + 6) {
        br.hp--;
        this.score += 10;
        const fromSide = Math.min(Math.abs(b.x - br.x), Math.abs(b.x - br.x - 56)) < Math.min(Math.abs(b.y - br.y), Math.abs(b.y - br.y - 18));
        if (fromSide) b.vx = -b.vx; else b.vy = -b.vy;
        break;
      }
    }
    if (this.bricks.every((br) => br.hp <= 0)) { this.score += 100; this.level++; this.build(); b.stuck = true; }
  }

  draw(g: CanvasRenderingContext2D): void {
    bg(g, '#1a1f3a', '#3a2a5a');
    for (const br of this.bricks) {
      if (br.hp <= 0) continue;
      g.fillStyle = br.c; g.beginPath(); g.roundRect(br.x, br.y, 56, 18, 5); g.fill();
      if (br.hp > 1) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
    g.fillStyle = '#ffd8a8'; g.beginPath(); g.roundRect(this.padX - this.padW / 2, CH - 34, this.padW, 12, 6); g.fill();
    emoji(g, '🐹', this.padX, CH - 14, 20);
    g.fillStyle = '#7aff6a'; g.beginPath(); g.arc(this.ball.x, this.ball.y, 7, 0, Math.PI * 2); g.fill();
    if (this.ball.stuck) text(g, 'Space or click to launch!', CW / 2, CH / 2 + 60, 18);
  }

  payout(): number { return this.score / 25; }
  status(): string { return `❤️ ${this.lives} · Level ${this.level} · 🧱 ${this.bricks.filter((b) => b.hp > 0).length} left · Score ${this.score}`; }
}
