import { DANCES, EMOTE_PAGES, type DanceId } from '../game/HamsterModel';

/**
 * A radial wheel of emotes, two ways to use it:
 * - Hold Q, flick the mouse toward one (no cursor needed) and let go of Q.
 * - Tap Q and it stays open ("sticky"): slide on the trackpad / move the mouse, or
 *   scroll (two-finger scroll / mouse wheel) to step round, then click (or tap Q).
 *   Right-click cancels. (macOS ignores the trackpad while a key is held, hence this.)
 * Let go in the middle to cancel. While it is open, 1–5 flip between wheels
 * (Dances, More Dances, Party Dances, Reactions, Tricks); it remembers the last one.
 */
export class EmoteWheel {
  private readonly el: HTMLElement;
  private readonly slotLayer: HTMLElement;
  private readonly tabs: HTMLElement[] = [];
  private slots: HTMLElement[] = [];
  private items: typeof DANCES = [];
  private readonly label: HTMLElement;
  private vx = 0;
  private vy = 0;
  private sel = -1;
  page = 0;
  isOpen = false;
  /** Tapped open: stays up until you click / tap Q / right-click. */
  sticky = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'emote-wheel';
    const ring = document.createElement('div');
    ring.className = 'ew-ring';
    this.el.appendChild(ring);
    this.slotLayer = document.createElement('div');
    this.slotLayer.className = 'ew-slots';
    this.el.appendChild(this.slotLayer);
    this.label = document.createElement('div');
    this.label.className = 'ew-center';
    this.el.appendChild(this.label);
    const bar = document.createElement('div');
    bar.className = 'ew-tabs';
    EMOTE_PAGES.forEach((p, i) => {
      const t = document.createElement('div');
      t.className = 'ew-tab';
      t.innerHTML = `<kbd>${i + 1}</kbd>${p.icon} ${p.name}`;
      bar.appendChild(t);
      this.tabs.push(t);
    });
    this.el.appendChild(bar);
    document.getElementById('hud')?.appendChild(this.el) ?? document.body.appendChild(this.el);
    this.build();
  }

  open(): void {
    this.isOpen = true;
    this.sticky = false;
    this.vx = this.vy = 0;
    this.sel = -1;
    this.el.classList.add('show');
    this.render();
  }

  /** Flip to another wheel (0-based). Keeps the mouse direction, so the highlight lands on the same spot. */
  setPage(i: number): boolean {
    if (i < 0 || i >= EMOTE_PAGES.length || i === this.page) return false;
    this.page = i;
    this.build();
    this.feed(0, 0);
    // Restart the little pop-in so the switch is easy to see
    this.slotLayer.classList.remove('flip');
    void this.slotLayer.offsetWidth;
    this.slotLayer.classList.add('flip');
    return true;
  }

  private build(): void {
    this.items = DANCES.filter((d) => d.page === this.page);
    this.slotLayer.innerHTML = '';
    const n = this.items.length;
    this.slots = this.items.map((d, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const s = document.createElement('div');
      s.className = 'ew-slot';
      s.style.left = `${50 + Math.cos(a) * 39}%`;
      s.style.top = `${50 + Math.sin(a) * 39}%`;
      s.innerHTML = `<span class="ew-icon">${d.icon}</span><span class="ew-name">${d.name}</span>`;
      this.slotLayer.appendChild(s);
      return s;
    });
    this.tabs.forEach((t, i) => t.classList.toggle('on', i === this.page));
    this.render();
  }

  /** Mouse movement steers the selection. */
  feed(dx: number, dy: number): void {
    if (!this.isOpen) return;
    this.vx += dx;
    this.vy += dy;
    const len = Math.hypot(this.vx, this.vy);
    // Keep the "virtual cursor" on a short leash so changing your mind is quick
    // (and a small threshold, so short trackpad slides count too)
    if (len > 90) { this.vx *= 90 / len; this.vy *= 90 / len; }
    if (len > 16) {
      const n = this.items.length;
      const a = Math.atan2(this.vy, this.vx) + Math.PI / 2;
      this.sel = ((Math.round((a / (Math.PI * 2)) * n) % n) + n) % n;
    } else this.sel = -1;
    this.render();
  }

  get hasSelection(): boolean {
    return this.sel >= 0;
  }

  /** Scroll / arrow: step one slot round the wheel. */
  step(dir: number): void {
    if (!this.isOpen || !dir) return;
    const n = this.items.length;
    const i = this.sel < 0 ? (dir > 0 ? 0 : n - 1) : (((this.sel + Math.sign(dir)) % n) + n) % n;
    // Point the virtual cursor at that slot so mouse movement carries on from there
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    this.vx = Math.cos(a) * 60;
    this.vy = Math.sin(a) * 60;
    this.sel = i;
    this.render();
  }

  /** Tapped open: keep it up and show how to pick. */
  stick(): void {
    this.sticky = true;
    this.render();
  }

  /** Close; returns the chosen emote (null = cancelled). */
  close(): DanceId | null {
    this.isOpen = false;
    this.sticky = false;
    this.el.classList.remove('show');
    return this.sel >= 0 ? this.items[this.sel].id : null;
  }

  private render(): void {
    this.slots.forEach((s, i) => s.classList.toggle('sel', i === this.sel));
    const d = this.sel >= 0 ? this.items[this.sel] : null;
    const pg = EMOTE_PAGES[this.page];
    this.label.innerHTML = d
      ? `<b>${d.icon}</b><span>${d.name}</span>`
      : this.sticky
        ? `<span>${pg.icon} ${pg.name}<br><small>Slide or scroll to pick · click to do it<br>Right-click to cancel · 1–5 other wheels</small></span>`
        : `<span>${pg.icon} ${pg.name}<br><small>Move the mouse to pick · let go of Q<br>(Or tap Q: it stays open) · 1–5 other wheels</small></span>`;
    if (d && this.sticky) this.label.innerHTML += '<small class="ew-hint">Click to do it</small>';
  }
}
