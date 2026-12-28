import { STAT_INFO, UPGRADE_MAX, WEAPON_STATS, type UpgradeStat, type Upgrades } from '../combat/Upgrades';
import { FOOT_IDS, WEAPONS, type FootWeaponId } from '../combat/weapons';

/**
 * The Upgrade Bench (U): pick a weapon on the left, spend seeds to level up its
 * stats (power, fire rate, velocity, blast, ammo, reload) on the right.
 */
export interface UpgradeBackend {
  seeds(): number;
  owns(id: FootWeaponId): boolean;
  upgrades: Upgrades;
  /** Spend seeds and raise the stat; returns a message to show. */
  buy(id: FootWeaponId, stat: UpgradeStat): { ok: boolean; msg: string };
}

export class UpgradePanel {
  private readonly el: HTMLElement;
  isOpen = false;
  private sel: FootWeaponId | null = null;
  private msg = '';
  private msgOk = true;
  private backend: UpgradeBackend | null = null;

  constructor(private readonly onClose: () => void, private readonly onBuy: (ok: boolean) => void) {
    this.el = document.getElementById('upgrades')!;
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.id === 'upgrades' || t.id === 'up-close') { this.close(); return; }
      const pick = t.closest<HTMLElement>('[data-weapon]');
      if (pick) { this.sel = pick.dataset.weapon as FootWeaponId; this.msg = ''; this.render(); return; }
      const buy = t.closest<HTMLButtonElement>('button[data-stat]');
      if (buy && !buy.disabled && this.backend && this.sel) {
        const r = this.backend.buy(this.sel, buy.dataset.stat as UpgradeStat);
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

  open(backend: UpgradeBackend, preferred: FootWeaponId | null): void {
    this.backend = backend;
    this.msg = '';
    this.sel = preferred && backend.owns(preferred) ? preferred : FOOT_IDS.find((id) => backend.owns(id)) ?? FOOT_IDS[0];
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
    const up = b.upgrades;
    const seeds = b.seeds();
    const sel = this.sel!;
    const owned = b.owns(sel);
    const list = FOOT_IDS.map((id) => {
      const w = WEAPONS[id];
      const have = b.owns(id);
      const stars = up.total(id);
      return `<div class="up-weapon ${id === sel ? 'on' : ''} ${have ? '' : 'locked'}" data-weapon="${id}">
        <span class="up-icon">${w.icon}</span>
        <span class="up-wname">${w.name}${have ? '' : ' 🔒'}</span>
        ${stars ? `<span class="up-stars">★${stars}</span>` : ''}
      </div>`;
    }).join('');
    const rows = WEAPON_STATS[sel].map((s) => {
      const info = STAT_INFO[s];
      const lvl = up.level(sel, s);
      const cost = up.cost(sel, s);
      const pv = up.preview(sel, s);
      const pips = Array.from({ length: UPGRADE_MAX }, (_, i) => `<span class="pip ${i < lvl ? 'on' : ''}"></span>`).join('');
      const afford = cost !== null && cost <= seeds;
      const label = cost === null ? 'MAX' : `Upgrade · 🌻${cost}`;
      return `<div class="up-stat">
        <div class="up-sicon">${info.icon}</div>
        <div class="up-sbody">
          <div class="up-sname">${info.name} <span class="up-val">${pv.now}${pv.next ? ` → <b>${pv.next}</b>` : ''}</span></div>
          <div class="up-pips">${pips}</div>
          <div class="up-sdesc">${info.desc}</div>
        </div>
        <button data-stat="${s}" ${cost === null || !owned || !afford ? 'disabled' : ''} class="${afford || cost === null ? '' : 'poor'}">${label}</button>
      </div>`;
    }).join('');
    this.el.innerHTML = `
      <div class="menu-card store-card up-card">
        <div class="store-head">
          <h2>🔧 Upgrade Bench</h2>
          <div class="wallet">🌻 <b>${seeds}</b> seeds</div>
          <button class="ghost" id="up-close">Close (U)</button>
        </div>
        <div class="store-msg ${this.msgOk ? 'ok' : 'bad'}">${escapeHtml(this.msg) || (owned ? '&nbsp;' : 'Find or buy this weapon first (Seed Store: Y) to upgrade it.')}</div>
        <div class="up-layout">
          <div class="up-list">${list}</div>
          <div class="up-stats">
            <div class="up-title">${WEAPONS[sel].icon} ${WEAPONS[sel].name}</div>
            ${rows}
          </div>
        </div>
        <div class="store-foot">Upgrades are permanent. Seeds come from your stash at home first, then your cheeks.</div>
      </div>`;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
