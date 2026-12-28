/**
 * The Seed Store: spend seeds (your stashed hoard + what's in your cheeks) on
 * weapons, ammo, Battle Balls and supplies. Pure UI — the game supplies the
 * catalogue and performs purchases.
 */
export type StoreCategory = string;

export interface StoreItem {
  id: string;
  cat: StoreCategory;
  icon: string;
  name: string;
  desc: string;
  price: number;
  /** Button label (Buy / Refill / Equip / Equipped / Owned / Full). */
  action: string;
  /** False = shown but not clickable (already equipped, full, …). */
  enabled: boolean;
  tag?: string;
}

/** The same panel can be a different shop (the 👗 closet): its own title, tabs and footer. */
export interface StoreLook { title: string; cats: { id: string; label: string }[]; foot: string; close: string }

export interface StoreBackend {
  seeds(): number;
  items(): StoreItem[];
  /** Perform the purchase; returns a message to show (success or why not). */
  buy(id: string): { ok: boolean; msg: string };
}

const CATS: { id: StoreCategory; label: string }[] = [
  { id: 'weapons', label: '🔫 Weapons' },
  { id: 'balls', label: '🔵 Battle Balls' },
  { id: 'supplies', label: '🧺 Supplies' },
];

export class StorePanel {
  private readonly el: HTMLElement;
  isOpen = false;
  private cat: StoreCategory = 'weapons';
  private msg = '';
  private msgOk = true;
  private backend: StoreBackend | null = null;
  private look: StoreLook = { title: '🛒 Seed Store', cats: CATS, foot: 'Seeds come from your stash at home first, then your cheeks. Stash seeds at the log to save up!', close: 'Close (Y)' };

  constructor(private readonly onClose: () => void, private readonly onBuy: (ok: boolean) => void) {
    this.el = document.getElementById('store')!;
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.id === 'store' || t.id === 'st-close') { this.close(); return; }
      const tab = t.closest<HTMLElement>('[data-cat]');
      if (tab) { this.cat = tab.dataset.cat as StoreCategory; this.render(); return; }
      const buy = t.closest<HTMLButtonElement>('button[data-buy]');
      if (buy && !buy.disabled && this.backend) {
        const r = this.backend.buy(buy.dataset.buy!);
        this.msg = r.msg;
        this.msgOk = r.ok;
        this.onBuy(r.ok);
        this.render();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (this.isOpen && e.code === 'Escape') this.close();
    });
  }

  open(backend: StoreBackend, look?: StoreLook): void {
    this.backend = backend;
    this.look = look ?? { title: '🛒 Seed Store', cats: CATS, foot: 'Seeds come from your stash at home first, then your cheeks. Stash seeds at the log to save up!', close: 'Close (Y)' };
    if (!this.look.cats.some((c) => c.id === this.cat)) this.cat = this.look.cats[0].id;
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

  private render(): void {
    const b = this.backend!;
    const seeds = b.seeds();
    const items = b.items().filter((i) => i.cat === this.cat);
    this.el.innerHTML = `
      <div class="menu-card store-card">
        <div class="store-head">
          <h2>${this.look.title}</h2>
          <div class="wallet">🌻 <b>${seeds}</b> seeds</div>
          <button class="ghost" id="st-close">${this.look.close}</button>
        </div>
        <div class="store-tabs">${this.look.cats.map((c) => `<span class="chip ${c.id === this.cat ? 'on' : ''}" data-cat="${c.id}">${c.label}</span>`).join('')}</div>
        <div class="store-msg ${this.msgOk ? 'ok' : 'bad'}">${escapeHtml(this.msg) || '&nbsp;'}</div>
        <div class="store-grid">
          ${items.map((i) => {
            const afford = i.price <= seeds;
            const can = i.enabled && (afford || i.price === 0);
            return `<div class="store-item ${i.enabled ? '' : 'muted'}">
              <div class="si-icon">${i.icon}</div>
              <div class="si-body">
                <div class="si-name">${escapeHtml(i.name)}${i.tag ? ` <span class="si-tag">${escapeHtml(i.tag)}</span>` : ''}</div>
                <div class="si-desc">${escapeHtml(i.desc)}</div>
              </div>
              <button data-buy="${i.id}" ${can ? '' : 'disabled'} class="${afford || i.price === 0 ? '' : 'poor'}">
                ${escapeHtml(i.action)}${i.price > 0 && i.enabled ? ` · 🌻${i.price}` : ''}
              </button>
            </div>`;
          }).join('')}
        </div>
        <div class="store-foot">${this.look.foot}</div>
      </div>`;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
