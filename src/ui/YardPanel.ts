import { FLOOR_ELEV, FLOOR_SIZES, OPENINGS, ROOF_COLORS, ROOF_SIZES, ROOF_STYLES, STAIR_RISE, WALL_H, WALL_W, YARD_FURN, pieceCost, pieceName, type YardPiece } from '../world/BuildYard';
import { FLOORS, WALLS, type TreehouseSave } from '../world/Treelands';

/**
 * The Builder's Bench: pick a piece (size, window/door, wallpaper, roof style and colour,
 * furniture), then go and place it with the crosshair. Pure UI.
 */
export interface YardBackend {
  seeds(): number;
  state(): TreehouseSave;
  /** Buy a wallpaper or floor pattern (once, for everything). */
  buyPattern(kind: 'wall' | 'floor', id: string): { ok: boolean; msg: string };
  /** Start placing this piece. */
  place(p: YardPiece): void;
  /** Start removing pieces. */
  remove(): void;
  pieces(): number;
}

type Tab = 'wall' | 'floor' | 'roof' | 'furn' | 'remove';
const TABS: { id: Tab; label: string }[] = [
  { id: 'wall', label: '🧱 Walls & Windows' },
  { id: 'floor', label: '⬜ Floors & Stairs' },
  { id: 'roof', label: '🏠 Roofs' },
  { id: 'furn', label: '🛋️ Furniture' },
  { id: 'remove', label: '🗑️ Remove' },
];

export class YardPanel {
  private readonly el: HTMLElement;
  isOpen = false;
  private tab: Tab = 'wall';
  private backend: YardBackend | null = null;
  private msg = '';
  private ok = true;
  // Current choices
  private wall = { w: 2, h: 2, o: 'none', s: 'cream' };
  private floor = { kind: 'floor' as 'floor' | 'stairs', w: 2, d: 2, h: 0, s: 'planks', sw: 1, rise: 1.3 };
  private roof = { s: 'gable', w: 4, d: 4, o: 'red' };

  constructor(private readonly onClose: () => void, private readonly onAct: (ok: boolean) => void) {
    this.el = document.getElementById('yard')!;
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.id === 'yard' || t.id === 'yd-close') { this.close(); return; }
      const tab = t.closest<HTMLElement>('[data-tab]');
      if (tab) { this.tab = tab.dataset.tab as Tab; this.msg = ''; this.render(); return; }
      const opt = t.closest<HTMLElement>('[data-opt]');
      if (opt && !opt.classList.contains('off')) { this.pick(opt.dataset.opt!); this.render(); return; }
      const btn = t.closest<HTMLButtonElement>('button[data-go]');
      if (btn && !btn.disabled && this.backend) this.go(btn.dataset.go!);
    });
    window.addEventListener('keydown', (e) => { if (this.isOpen && e.code === 'Escape') this.close(); });
  }

  open(backend: YardBackend): void {
    this.backend = backend;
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

  private owns(kind: 'wall' | 'floor', id: string): boolean {
    const d = kind === 'wall' ? WALLS[id] : FLOORS[id];
    return d.price === 0 || this.backend!.state().owned.includes(`${kind}:${id}`);
  }

  private pick(v: string): void {
    const [k, val] = v.split('=');
    const n = Number(val);
    switch (k) {
      case 'ww': this.wall.w = n; break;
      case 'wh': this.wall.h = n; break;
      case 'wo': this.wall.o = val; break;
      case 'fk': this.floor.kind = val as 'floor'; break;
      case 'fw': this.floor.w = n; break;
      case 'fd': this.floor.d = n; break;
      case 'fh': this.floor.h = n; break;
      case 'sw': this.floor.sw = n; break;
      case 'sr': this.floor.rise = n; break;
      case 'rs': this.roof.s = val; break;
      case 'rw': this.roof.w = n; break;
      case 'rd': this.roof.d = n; break;
      case 'rc': this.roof.o = val; break;
      case 'wp': case 'fp': {
        const kind = k === 'wp' ? 'wall' : 'floor';
        if (!this.owns(kind, val)) {
          const r = this.backend!.buyPattern(kind, val);
          this.msg = r.msg; this.ok = r.ok; this.onAct(r.ok);
          if (!r.ok) return;
        }
        if (kind === 'wall') this.wall.s = val; else this.floor.s = val;
        break;
      }
    }
    // Keep the opening valid for the wall size
    const op = OPENINGS[this.wall.o];
    if (this.wall.h < op.minH || this.wall.w < op.minW) this.wall.o = 'none';
  }

  private current(): YardPiece | null {
    const base = { x: 0, y: 0, z: 0, r: 0 };
    switch (this.tab) {
      case 'wall': return { ...base, t: 'wall', w: this.wall.w, h: this.wall.h, d: 0.12, s: this.wall.s, o: this.wall.o };
      case 'floor': return this.floor.kind === 'floor'
        ? { ...base, t: 'floor', w: this.floor.w, h: this.floor.h, d: this.floor.d, s: this.floor.s }
        : { ...base, t: 'stairs', w: this.floor.sw, h: this.floor.rise, d: 0, s: 'planks' };
      case 'roof': return { ...base, t: 'roof', w: this.roof.w, h: 0, d: this.roof.d, s: this.roof.s, o: this.roof.o };
      default: return null;
    }
  }

  private go(what: string): void {
    const b = this.backend!;
    if (what === 'remove') { b.remove(); this.close(); return; }
    const p = what.startsWith('furn:') ? { x: 0, y: 0, z: 0, r: 0, t: 'furn' as const, w: YARD_FURN[what.slice(5)].w, h: YARD_FURN[what.slice(5)].h, d: YARD_FURN[what.slice(5)].d, s: what.slice(5) } : this.current();
    if (!p) return;
    b.place(p);
    this.close();
  }

  private chips(key: string, opts: (string | number)[], cur: string | number, label: (v: string | number) => string, off: (v: string | number) => boolean = () => false): string {
    return `<div class="yd-chips">${opts.map((v) => `<span class="chip ${v === cur ? 'on' : ''} ${off(v) ? 'off' : ''}" data-opt="${key}=${v}">${label(v)}</span>`).join('')}</div>`;
  }

  private swatches(kind: 'wall' | 'floor', cur: string): string {
    const cat = kind === 'wall' ? WALLS : FLOORS;
    return `<div class="yd-swatches">${Object.entries(cat).map(([id, d]) => {
      const have = this.owns(kind, id);
      return `<span class="yd-sw ${id === cur ? 'on' : ''}" data-opt="${kind === 'wall' ? 'wp' : 'fp'}=${id}" title="${d.name}${have ? '' : ` · buy 🌻${d.price}`}">
        <span class="th-swatch" style="background:linear-gradient(135deg, ${d.a} 50%, ${d.b} 50%)"></span><small>${d.name}${have ? '' : `<br>🌻${d.price}`}</small></span>`;
    }).join('')}</div>`;
  }

  private render(): void {
    const b = this.backend!;
    const seeds = b.seeds();
    let body = '';
    const placeBtn = (p: YardPiece | null) => {
      if (!p) return '';
      const cost = pieceCost(p);
      return `<div class="yd-buy"><div><b>${pieceName(p)}</b><br><span class="si-desc">Then aim with the crosshair: LMB place · Q rotate · X remove · RMB done</span></div>
        <button data-go="piece" ${cost <= seeds ? '' : 'disabled'} class="${cost <= seeds ? '' : 'poor'}">🔨 Place it · 🌻${cost} each</button></div>`;
    };
    if (this.tab === 'wall') {
      const w = this.wall;
      body = `<div class="yd-row"><b>Width</b>${this.chips('ww', WALL_W, w.w, (v) => `${v} m`)}</div>
        <div class="yd-row"><b>Height</b>${this.chips('wh', WALL_H, w.h, (v) => `${v} m`)}</div>
        <div class="yd-row"><b>Window / door</b>${this.chips('wo', Object.keys(OPENINGS), w.o, (v) => `${OPENINGS[v].icon} ${OPENINGS[v].name}${OPENINGS[v].price ? ` +🌻${OPENINGS[v].price}` : ''}`, (v) => w.h < OPENINGS[v].minH || w.w < OPENINGS[v].minW)}</div>
        <div class="yd-row"><b>Wallpaper</b></div>${this.swatches('wall', w.s)}${placeBtn(this.current())}`;
    } else if (this.tab === 'floor') {
      const f = this.floor;
      body = `<div class="yd-row"><b>Piece</b>${this.chips('fk', ['floor', 'stairs'], f.kind, (v) => (v === 'floor' ? '⬜ Floor / platform' : '🪜 Stairs'))}</div>`;
      body += f.kind === 'floor'
        ? `<div class="yd-row"><b>Width</b>${this.chips('fw', FLOOR_SIZES, f.w, (v) => `${v} m`)}</div>
           <div class="yd-row"><b>Depth</b>${this.chips('fd', FLOOR_SIZES, f.d, (v) => `${v} m`)}</div>
           <div class="yd-row"><b>Height</b>${this.chips('fh', FLOOR_ELEV, f.h, (v) => (v === 0 ? 'On the ground' : `${v} m up (on legs)`))}</div>
           <div class="yd-row"><b>Floor</b></div>${this.swatches('floor', f.s)}`
        : `<div class="yd-row"><b>Width</b>${this.chips('sw', [1, 2], f.sw, (v) => `${v} m`)}</div>
           <div class="yd-row"><b>Goes up</b>${this.chips('sr', STAIR_RISE, f.rise, (v) => `${v} m`)}</div>
           <p class="si-desc">Stairs reach the raised platforms (0.6 m platforms you can just hop onto).</p>`;
      body += placeBtn(this.current());
    } else if (this.tab === 'roof') {
      const r = this.roof;
      body = `<div class="yd-row"><b>Style</b>${this.chips('rs', Object.keys(ROOF_STYLES), r.s, (v) => `${ROOF_STYLES[v].icon} ${ROOF_STYLES[v].name}`)}</div>
        <div class="yd-row"><b>Width</b>${this.chips('rw', ROOF_SIZES, r.w, (v) => `${v} m`)}</div>
        <div class="yd-row"><b>Depth</b>${this.chips('rd', ROOF_SIZES, r.d, (v) => `${v} m`)}</div>
        <div class="yd-row"><b>Colour</b>${this.chips('rc', Object.keys(ROOF_COLORS), r.o, (v) => `<span class="yd-dot" style="background:#${ROOF_COLORS[v].hex.toString(16).padStart(6, '0')}"></span>${ROOF_COLORS[v].name}${ROOF_COLORS[v].price ? ` +🌻${ROOF_COLORS[v].price}` : ''}`)}</div>
        <p class="si-desc">Aim at the top of your walls to put the roof on them.</p>${placeBtn(this.current())}`;
    } else if (this.tab === 'furn') {
      body = `<div class="store-grid">${Object.entries(YARD_FURN).map(([id, f]) => `<div class="store-item"><div class="si-icon">${f.icon}</div>
        <div class="si-body"><div class="si-name">${f.name}</div><div class="si-desc">${f.w}×${f.d} m</div></div>
        <button data-go="furn:${id}" ${f.price <= seeds ? '' : 'disabled'} class="${f.price <= seeds ? '' : 'poor'}">Place · 🌻${f.price}</button></div>`).join('')}</div>`;
    } else {
      body = `<p>Take pieces back down. You get <b>half</b> their seeds back.</p><p class="si-desc">Aim at a piece (it gets a red outline) and click to remove it. RMB when you're done.</p>
        <div class="yd-buy"><div>${b.pieces()} pieces built</div><button data-go="remove">🗑️ Start removing</button></div>`;
    }
    this.el.innerHTML = `<div class="menu-card store-card">
      <div class="store-head"><h2>🔨 Builder's Bench</h2><div class="wallet">🌻 <b>${seeds}</b> seeds</div><button class="ghost" id="yd-close">Close (Esc)</button></div>
      <div class="store-tabs">${TABS.map((t) => `<span class="chip ${t.id === this.tab ? 'on' : ''}" data-tab="${t.id}">${t.label}</span>`).join('')}</div>
      <div class="store-msg ${this.ok ? 'ok' : 'bad'}">${this.msg || '&nbsp;'}</div>
      ${body}
      <div class="store-foot">Build anything in the yard behind the treehouse. Wallpapers and floors you've bought for the treehouse work here too.</div></div>`;
  }
}
