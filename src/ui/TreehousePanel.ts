import { BUILDABLE, FLOORS, FURNITURE, MAX_ROOMS, ROOM_TYPES, SHOPS, SHOP_REF, STYLES, WALLS, roomByRef, roomPrice, shopPrice, styleOf, styleSlots, type TreehouseSave } from '../world/Treelands';

/**
 * Decorate a treehouse room or shop (wallpaper, floor, furniture, upgrades), build a new
 * room, or build a shop on an empty plot. Pure UI: the game does the buying and rebuilding.
 */
export type TreeAction =
  | { kind: 'wall' | 'floor' | 'item' | 'remove'; room: number; id: string }
  | { kind: 'style'; room: number; slot: string; id: string }
  | { kind: 'room'; type: string }
  | { kind: 'shop'; plot: number; type: string };

export interface TreehouseBackend {
  seeds(): number;
  state(): TreehouseSave;
  act(a: TreeAction): { ok: boolean; msg: string };
}

type Tab = 'wall' | 'floor' | 'item' | 'style' | 'room';
const TABS: { id: Tab; label: string }[] = [
  { id: 'wall', label: '🎨 Wallpaper' },
  { id: 'floor', label: '🪵 Floor' },
  { id: 'item', label: '🛋️ Furniture' },
  { id: 'style', label: '✨ Upgrades' },
  { id: 'room', label: '🏗️ New Room' },
];

export class TreehousePanel {
  private readonly el: HTMLElement;
  isOpen = false;
  private tab: Tab = 'wall';
  /** Room ref being decorated, or -1 when building on a plot. */
  private room = 0;
  private plot = -1;
  private msg = '';
  private ok = true;
  private backend: TreehouseBackend | null = null;

  constructor(private readonly onClose: () => void, private readonly onAct: (ok: boolean) => void) {
    this.el = document.getElementById('treehouse')!;
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.id === 'treehouse' || t.id === 'th-close') { this.close(); return; }
      const tab = t.closest<HTMLElement>('[data-tab]');
      if (tab) { this.tab = tab.dataset.tab as Tab; this.msg = ''; this.render(); return; }
      const btn = t.closest<HTMLButtonElement>('button[data-act]');
      if (btn && !btn.disabled && this.backend) {
        const [kind, id, extra] = btn.dataset.act!.split(':');
        const a: TreeAction = kind === 'room' ? { kind: 'room', type: id }
          : kind === 'shop' ? { kind: 'shop', plot: this.plot, type: id }
          : kind === 'style' ? { kind: 'style', room: this.room, slot: id, id: extra }
          : { kind: kind as 'wall', room: this.room, id };
        const r = this.backend.act(a);
        this.msg = r.msg;
        this.ok = r.ok;
        this.onAct(r.ok);
        // Built a shop? Close so you can go and look at it
        if (r.ok && kind === 'shop') { this.close(); return; }
        this.render();
      }
    });
    window.addEventListener('keydown', (e) => { if (this.isOpen && e.code === 'Escape') this.close(); });
  }

  /** Decorate room `ref` (a treehouse room or SHOP_REF + plot). */
  open(backend: TreehouseBackend, ref: number, tab: Tab = 'wall'): void {
    this.backend = backend;
    this.room = ref;
    this.plot = -1;
    this.tab = tab;
    this.show();
  }

  /** Build a shop on an empty plot. */
  openPlot(backend: TreehouseBackend, plot: number): void {
    this.backend = backend;
    this.plot = plot;
    this.show();
  }

  private show(): void {
    this.msg = '';
    this.isOpen = true;
    this.render();
    this.el.classList.add('show');
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    this.onClose();
  }

  private row(icon: string, name: string, desc: string, act: string, label: string, price: number, enabled: boolean, seeds: number, swatch?: string): string {
    const afford = price <= seeds;
    return `<div class="store-item ${enabled ? '' : 'muted'}">
      <div class="si-icon">${swatch ? `<span class="th-swatch" style="background:${swatch}"></span>` : icon}</div>
      <div class="si-body"><div class="si-name">${esc(name)}</div><div class="si-desc">${esc(desc)}</div></div>
      <button data-act="${act}" ${enabled && (afford || price === 0) ? '' : 'disabled'} class="${afford || price === 0 ? '' : 'poor'}">${esc(label)}${price > 0 && enabled ? ` · 🌻${price}` : ''}</button>
    </div>`;
  }

  private render(): void {
    const b = this.backend!;
    const st = b.state();
    const seeds = b.seeds();
    const foot = '<div class="store-foot">Seeds come from your stash at home first, then your cheeks. Work shifts at your shops and play games on the computer to earn more!</div>';
    const msg = `<div class="store-msg ${this.ok ? 'ok' : 'bad'}">${esc(this.msg) || '&nbsp;'}</div>`;
    const close = '<button class="ghost" id="th-close">Close (Esc)</button>';
    const wallet = `<div class="wallet">🌻 <b>${seeds}</b> seeds</div>`;
    if (this.plot >= 0) {
      const body = SHOPS.map((t) => {
        const info = ROOM_TYPES[t];
        const built = st.shops.some((s) => s.type === t);
        return this.row(info.icon, info.name, `${info.desc}${built ? ' (You already have one: you can build another.)' : ''}`, `shop:${t}`, 'Build here', shopPrice(t), true, seeds);
      }).join('');
      this.el.innerHTML = `<div class="menu-card store-card"><div class="store-head"><h2>🏗️ Build a Shop <span class="th-sub">Plot ${this.plot + 1} of 6</span></h2>${wallet}${close}</div>
        ${msg}<div class="store-grid">${body}</div>${foot}</div>`;
      return;
    }
    const room = roomByRef(st, this.room)!;
    const info = ROOM_TYPES[room.type];
    const shop = this.room >= SHOP_REF;
    const owned = new Set(st.owned);
    const tabs = TABS.filter((t) => !(shop && t.id === 'room') && !(t.id === 'style' && !styleSlots(room).length));
    if (!tabs.some((t) => t.id === this.tab)) this.tab = 'wall';
    let body = '';
    if (this.tab === 'wall' || this.tab === 'floor') {
      const cat = this.tab === 'wall' ? WALLS : FLOORS;
      const current = this.tab === 'wall' ? room.wall : room.floor;
      body = Object.entries(cat).map(([id, d]) => {
        const have = d.price === 0 || owned.has(`${this.tab}:${id}`);
        const on = id === current;
        return this.row('', d.name, on ? 'In here now' : have ? 'Yours: use it anywhere' : 'Buy once, use everywhere', `${this.tab}:${id}`, on ? 'In use' : have ? 'Use' : 'Buy', have ? 0 : d.price, !on, seeds,
          `linear-gradient(135deg, ${d.a} 50%, ${d.b} 50%)`);
      }).join('');
    } else if (this.tab === 'item') {
      body = Object.entries(FURNITURE).map(([id, d]) => room.items.includes(id)
        ? this.row(d.icon, d.name, 'In here. (Removing it gives no seeds back.)', `remove:${id}`, 'Remove', 0, true, seeds)
        : this.row(d.icon, d.name, d.desc, `item:${id}`, 'Buy & place', d.price, true, seeds)).join('');
    } else if (this.tab === 'style') {
      body = styleSlots(room).map((slot) => {
        const S = STYLES[slot], cur = styleOf(room, slot);
        return `<div class="th-note">${S.icon} ${S.name}</div>` + Object.entries(S.options).map(([id, o]) => {
          const have = o.price === 0 || owned.has(`style:${slot}:${id}`);
          const on = id === cur;
          return this.row(S.icon, o.name, on ? 'In here now' : have ? 'Yours: use it in any room' : 'Buy once, use in every room', `style:${slot}:${id}`, on ? 'In use' : have ? 'Use' : 'Buy', have ? 0 : o.price, !on, seeds);
        }).join('');
      }).join('');
    } else {
      const full = st.rooms.length >= MAX_ROOMS;
      const price = roomPrice(st.rooms.length);
      const nextStory = st.rooms.length % 2 === 0;
      body = `<div class="th-note">${full ? `Your treehouse is as big as it gets (${MAX_ROOMS} rooms)!` : `Room ${st.rooms.length + 1} costs 🌻${price}.${nextStory ? ' It adds a whole new story, with stairs up to it!' : ' It goes next to the last room on the top story.'} Shops go on the plots outside: look for the 🏗️ FOR SALE signs.`}</div>`
        + BUILDABLE.map((t) => this.row(ROOM_TYPES[t].icon, ROOM_TYPES[t].name, ROOM_TYPES[t].desc, `room:${t}`, 'Build', price, !full, seeds)).join('');
    }
    const where = shop ? 'Your shop' : `Room ${this.room + 1} of ${st.rooms.length} · Story ${Math.floor(this.room / 2) + 1}`;
    this.el.innerHTML = `
      <div class="menu-card store-card">
        <div class="store-head"><h2>${info.icon} ${esc(info.name)} <span class="th-sub">${where}</span></h2>${wallet}${close}</div>
        <div class="store-tabs">${tabs.map((t) => `<span class="chip ${t.id === this.tab ? 'on' : ''}" data-tab="${t.id}">${t.label}</span>`).join('')}</div>
        ${msg}<div class="store-grid">${body}</div>${foot}
      </div>`;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
