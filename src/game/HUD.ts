import { BURR, FOOT_IDS, PRIMARIES, WEAPONS, type FootWeaponId } from '../combat/weapons';
import type { NetStatus } from '../net/NetworkManager';
import type { Stats } from './Stats';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Thin DOM overlay. Kept dumb: the game pushes values in, HUD never reads game state. */
export class HUD {
  private readonly fills = new Map<string, HTMLElement>();
  private readonly pouchEl = $('pouch');
  private readonly promptEl = $('prompt');
  private readonly toastsEl = $('toasts');
  private readonly overlayEl = $('overlay');
  private readonly compassMarks: { el: HTMLElement; angle: number }[] = [];
  private readonly homeMark: HTMLElement;
  private readonly goalMark: HTMLElement;
  private readonly crateMark: HTMLElement;
  private readonly flagMark: HTMLElement;
  private readonly denMark: HTMLElement;
  private lastPouch = -1;
  private lastPrompt = '';

  constructor(onPlay: () => void, onCustomize: () => void, onStore: () => void = () => {}, onMultiplayer: () => void = () => {}, onArena: () => void = () => {}) {
    document.querySelectorAll<HTMLElement>('.stat').forEach((el) => {
      this.fills.set(el.dataset.stat!, el.querySelector('.fill')!);
    });
    $('play-btn').addEventListener('click', onPlay);
    $('customize-btn').addEventListener('click', onCustomize);
    $('store-btn').addEventListener('click', onStore);
    $('mp-btn').addEventListener('click', onMultiplayer);
    $('arena-btn').addEventListener('click', onArena);

    const strip = $('compass-strip');
    const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    labels.forEach((l, i) => {
      const el = document.createElement('span');
      el.className = `mark${l.length === 1 ? ' cardinal' : ''}`;
      el.textContent = l;
      strip.appendChild(el);
      this.compassMarks.push({ el, angle: (i / 8) * Math.PI * 2 });
    });
    for (let i = 0; i < 24; i++) {
      if (i % 3 === 0) continue;
      const el = document.createElement('span');
      el.className = 'mark';
      el.textContent = '·';
      strip.appendChild(el);
      this.compassMarks.push({ el, angle: (i / 24) * Math.PI * 2 });
    }
    this.homeMark = document.createElement('span');
    this.homeMark.className = 'mark home';
    this.homeMark.textContent = '🏠';
    strip.appendChild(this.homeMark);
    this.flagMark = document.createElement('span');
    this.flagMark.className = 'mark home crate';
    this.flagMark.textContent = '🚩';
    strip.appendChild(this.flagMark);
    this.crateMark = document.createElement('span');
    this.crateMark.className = 'mark home crate';
    this.crateMark.textContent = '🎁';
    strip.appendChild(this.crateMark);
    this.denMark = document.createElement('span');
    this.denMark.className = 'mark home crate';
    this.denMark.textContent = '🐀';
    strip.appendChild(this.denMark);
    this.goalMark = document.createElement('span');
    this.goalMark.className = 'mark home crate goal';
    strip.appendChild(this.goalMark);
  }

  /** Angles are compass bearings in radians (0 = north = -Z, clockwise). */
  setCompass(heading: number, homeBearing: number, homeDistance: number, crate: { bearing: number; dist: number } | null = null, den: { bearing: number; dist: number } | null = null, flag: { bearing: number; dist: number } | null = null, goal: { icon: string; bearing: number; dist: number } | null = null): void {
    const span = Math.PI * 0.75;
    const place = (el: HTMLElement, angle: number) => {
      const rel = Math.atan2(Math.sin(angle - heading), Math.cos(angle - heading));
      const visible = Math.abs(rel) < span / 2;
      el.style.display = visible ? '' : 'none';
      if (visible) el.style.left = `${50 + (rel / span) * 100}%`;
    };
    for (const m of this.compassMarks) place(m.el, m.angle);
    place(this.homeMark, homeBearing);
    if (crate) place(this.crateMark, crate.bearing);
    else this.crateMark.style.display = 'none';
    if (den) place(this.denMark, den.bearing);
    else this.denMark.style.display = 'none';
    if (flag && flag.dist > 3) place(this.flagMark, flag.bearing);
    else this.flagMark.style.display = 'none';
    if (goal) { this.goalMark.textContent = goal.icon; place(this.goalMark, goal.bearing); }
    else this.goalMark.style.display = 'none';
    const parts = [homeDistance > 6 ? `🏠 ${Math.round(homeDistance * 0.25)} m` : '', crate ? `🎁 ${Math.round(crate.dist * 0.25)} m` : '', den ? `🐀 ${Math.round(den.dist * 0.25)} m` : '', flag && flag.dist > 3 ? `🚩 ${Math.round(flag.dist * 0.25)} m` : '', goal && goal.dist > 0 ? `${goal.icon} ${Math.round(goal.dist * 0.25)} m` : ''].filter(Boolean);
    $('home-dist').textContent = parts.join('  ·  ');
  }

  setStats(s: Stats): void {
    for (const key of ['energy'] as const) {
      const el = this.fills.get(key)!;
      el.style.width = `${s[key].toFixed(1)}%`;
      el.classList.toggle('low', s[key] < 20);
    }
    $('mood').textContent = s.mood;
  }

  private lastBoss = '';
  /** Boss health bar (top centre) and/or the army's remaining-count line. */
  private dreadShown = -1;
  private dreadTextAt = 0;

  /** The Flickerman is near (0..1): the screen darkens at the edges and grains up; now and then, words. */
  setDread(k: number): void {
    const v = Math.round(k * 50) / 50;
    const el = $('dread-fx');
    if (v !== this.dreadShown) {
      this.dreadShown = v;
      el.style.opacity = String(Math.min(1, v * 1.3));
      // The closer it gets, the further the black (and the fog) creeps in from the corners
      el.style.setProperty('--dr', `${Math.round(45 - v * 40)}%`);
      el.style.setProperty('--dfog', String(Math.min(1, v * 1.2)));
    }
    const now = performance.now();
    if (k > 0.5 && now > this.dreadTextAt) {
      this.dreadTextAt = now + 7000 + Math.random() * 6000;
      const lines = ['IT SEES YOU', 'DON\'T LOOK AWAY', 'BEHIND YOU', 'NO WAY OUT', 'IT\'S CLOSER', 'KEEP WATCHING', 'YOU CAN\'T HIDE'];
      const t = el.querySelector('.dread-text') as HTMLElement;
      t.textContent = lines[Math.floor(Math.random() * lines.length)];
      t.classList.add('on');
      setTimeout(() => t.classList.remove('on'), 1400);
    }
  }

  /** Jump scare flash. */
  scare(): void {
    const el = $('dread-fx');
    el.classList.remove('scare');
    void el.offsetWidth; // restart the animation
    el.classList.add('scare');
    el.style.opacity = '1';
    this.dreadShown = -1;
  }

  setBoss(boss: { name: string; frac: number } | null, army: string | null = null): void {
    const key = `${boss?.name ?? ''}|${boss ? boss.frac.toFixed(3) : ''}|${army ?? ''}`;
    if (key === this.lastBoss) return;
    this.lastBoss = key;
    const el = $('boss');
    el.classList.toggle('show', !!boss || !!army);
    document.body.classList.toggle('boss-on', !!boss || !!army);
    el.classList.toggle('has-bar', !!boss);
    (el.querySelector('.boss-name') as HTMLElement).textContent = boss?.name ?? '';
    (el.querySelector('.boss-fill') as HTMLElement).style.width = `${((boss?.frac ?? 0) * 100).toFixed(1)}%`;
    (el.querySelector('.boss-army') as HTMLElement).textContent = army ?? '';
  }

  setPouch(n: number, capacity: number): void {
    if (n === this.lastPouch) return;
    this.lastPouch = n;
    // Big pouches: a fill bar with a count (too many seeds for one dot each)
    this.pouchEl.innerHTML = capacity > 24
      ? `<span class="pouch-bar"><span class="pouch-fill" style="width:${((n / capacity) * 100).toFixed(1)}%"></span></span><b class="pouch-n">${n}/${capacity}</b>`
      : Array.from({ length: capacity }, (_, i) => `<span class="seed${i < n ? ' on' : ''}"></span>`).join('');
  }

  setProgress(hoard: number, wheelMeters: number): void {
    $('hoard').textContent = String(hoard);
    $('wheel').textContent = wheelMeters < 1000 ? `${Math.floor(wheelMeters)} m` : `${(wheelMeters / 1000).toFixed(2)} km`;
  }

  setClock(clock: string, night: boolean): void {
    $('clock').textContent = clock;
    $('clock-icon').textContent = night ? '🌙' : '☀️';
  }

  setPrompt(text: string | null): void {
    const t = text ?? '';
    if (t === this.lastPrompt) return;
    this.lastPrompt = t;
    if (t) this.promptEl.textContent = t;
    this.promptEl.classList.toggle('show', !!t);
  }

  toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    this.toastsEl.appendChild(el);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstElementChild!.remove();
    setTimeout(() => el.remove(), 2700);
  }

  /** Little status chips under the stats panel (dizzy, glowing, hidden, holding…). */
  setStatus(chips: { text: string; kind: 'good' | 'bad' | 'info' }[]): void {
    const html = chips.map((c) => `<span class="chip-s ${c.kind}">${c.text}</span>`).join('');
    const el = $('status');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  setDanger(on: boolean): void {
    $('danger').classList.toggle('show', on);
  }

  private markerTimer = 0;

  private weaponShown = -1;

  setCombat(c: {
    show: boolean; armor: number; hp: number; heat: number; overheated: boolean; mortarReady: boolean; boostReady: boolean;
    mineReady: boolean; mines: number; weapon: number; charge: number; car?: boolean;
  }): void {
    $('combat').classList.toggle('show', c.show);
    document.body.classList.toggle('in-ball', c.show);
    document.body.classList.toggle('in-car', c.show && !!c.car);
    if (!c.show) {
      this.weaponShown = -1;
      return;
    }
    $('cb-armor').style.width = `${c.armor * 100}%`;
    $('cb-hp').style.width = `${c.hp * 100}%`;
    $('cb-heat').style.width = `${c.heat * 100}%`;
    $('cb-heat').parentElement!.classList.toggle('over', c.overheated);
    $('crosshair').classList.toggle('overheat', c.overheated);
    $('cd-mortar').classList.toggle('cool', !c.mortarReady);
    $('cd-boost').classList.toggle('cool', !c.boostReady);
    $('cd-mine').classList.toggle('cool', !c.mineReady);
    $('cd-mine').textContent = `🌵 Burr ${c.mines}/${BURR.maxActive}`;
    if (c.weapon !== this.weaponShown) {
      this.weaponShown = c.weapon;
      const bar = $('weapons');
      if (!bar.childElementCount) {
        PRIMARIES.forEach((id, i) => {
          const el = document.createElement('div');
          el.className = 'wslot';
          el.innerHTML = `<kbd>${i + 1}</kbd><span class="wicon">${WEAPONS[id].icon}</span><span class="wname">${WEAPONS[id].name}</span>`;
          bar.appendChild(el);
        });
      }
      [...bar.children].forEach((el, i) => el.classList.toggle('active', i === c.weapon));
      const ch = $('crosshair');
      for (const id of PRIMARIES) ch.classList.toggle(`w-${id}`, PRIMARIES[c.weapon] === id);
    }
    const ring = $('charge');
    ring.style.opacity = c.charge > 0 ? '1' : '0';
    ring.style.setProperty('--p', `${c.charge * 360}deg`);
    ring.classList.toggle('full', c.charge >= 1);
  }

  private arsenalKey = '';

  /** On-foot weapon bar. `slots` null hides it (e.g. in the ball). Ammo -1 = not found yet. */
  setArsenal(slots: { id: FootWeaponId; ammo: number; max: number }[] | null, equipped: FootWeaponId | null): void {
    const bar = $('arsenal');
    const owned = slots?.filter((s) => s.ammo >= 0) ?? [];
    const armed = !!slots && !!equipped;
    document.body.classList.toggle('armed', armed);
    bar.style.display = owned.length ? '' : 'none';
    if (!slots) return;
    const key = slots.map((s) => `${s.ammo < 0 ? 'x' : Math.floor(s.ammo)}`).join(',') + equipped;
    if (key !== this.arsenalKey) {
      this.arsenalKey = key;
      bar.innerHTML = '';
      slots.forEach((s, i) => {
        const el = document.createElement('div');
        el.className = `wslot${s.id === equipped ? ' active' : ''}${s.ammo < 0 ? ' locked' : ''}${s.ammo === 0 ? ' empty' : ''}`;
        const w = WEAPONS[s.id];
        const ammo = s.ammo < 0 ? '' : s.id === 'squirt' ? `${Math.round((s.ammo / s.max) * 100)}%` : s.id === 'rocket' || s.id === 'grape' || s.id === 'sniper' || s.id === 'void' ? `${Math.floor(s.ammo)}/${s.max}${s.ammo < s.max ? ' ⟳' : ''}` : String(Math.floor(s.ammo));
        el.innerHTML = `<kbd>${i + 1}</kbd><span class="wicon">${s.ammo < 0 ? '❔' : w.icon}</span><span class="wname">${w.name}</span><span class="ammo">${ammo}</span>`;
        bar.appendChild(el);
      });
    }
    if (armed) {
      const style = equipped === 'squirt' ? 'scatter' : equipped === 'straw' || equipped === 'sniper' ? 'pea' : equipped === 'grenade' || equipped === 'beejar' ? 'bee' : 'seed';
      const ch = $('crosshair');
      for (const id of PRIMARIES) ch.classList.toggle(`w-${id}`, id === style);
    }
  }

  /** Item pickup feed (right side), newest on top, fades out. */
  feed(icon: string, text: string, color: string): void {
    const box = $('feed');
    const el = document.createElement('div');
    el.className = 'feed-item';
    el.style.setProperty('--rc', color);
    el.innerHTML = `<span class="fi">${icon}</span><span class="ft"></span>`;
    (el.querySelector('.ft') as HTMLElement).textContent = text;
    box.prepend(el);
    while (box.childElementCount > 6) box.lastElementChild!.remove();
    setTimeout(() => el.classList.add('out'), 3800);
    setTimeout(() => el.remove(), 4400);
  }

  private bannerTimer = 0;
  /** Big centre-screen rarity banner (loot box opened, power-up, golden weapon). */
  banner(color: string, title: string, sub: string): void {
    const el = $('banner');
    el.style.setProperty('--rc', color);
    (el.querySelector('.b-title') as HTMLElement).textContent = title;
    (el.querySelector('.b-sub') as HTMLElement).textContent = sub;
    (el.querySelector('.b-rar') as HTMLElement).textContent = '';
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => el.classList.remove('show'), 2600);
  }

  setVitals(v: { hp: number; shield: number; show: boolean } | null): void {
    const el = $('vitals');
    el.style.display = v?.show ? '' : 'none';
    if (!v) return;
    $('v-hp').style.width = `${v.hp * 100}%`;
    $('v-sh').style.width = `${v.shield * 100}%`;
    el.classList.toggle('low', v.hp < 0.35);
  }

  /** Auto-aim lock-on bracket over the target (screen px), or null. */
  setLock(at: { x: number; y: number } | null): void {
    const el = $('lock');
    el.classList.toggle('on', !!at);
    if (at) el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
  }

  setPromptProgress(k: number): void {
    const el = $('prompt');
    el.style.setProperty('--prog', `${Math.round(k * 100)}%`);
    el.classList.toggle('progress', k > 0);
  }

  hitMarker(kill: boolean): void {
    const el = $('crosshair');
    el.classList.remove('hit', 'kill');
    void el.offsetWidth;
    el.classList.add(kill ? 'kill' : 'hit');
    clearTimeout(this.markerTimer);
    this.markerTimer = window.setTimeout(() => el.classList.remove('hit', 'kill'), kill ? 400 : 120);
  }

  setSleeping(sleeping: boolean): void {
    $('sleep-veil').classList.toggle('show', sleeping);
  }

  /** Voice chat pill (bottom right, over the net badge); null hides it. */
  setVoice(text: string | null, talking = false): void {
    const el = $('voice-badge');
    el.classList.toggle('show', !!text);
    el.classList.toggle('talking', talking);
    if (text && el.textContent !== text) el.textContent = text;
  }

  setNetText(text: string): void {
    $('net-badge').textContent = text;
  }

  setNetStatus(status: NetStatus, detail = ''): void {
    const labels: Record<NetStatus, string> = {
      offline: 'Single-player',
      connecting: 'Connecting…',
      online: 'Online',
      error: 'Multiplayer unavailable — playing solo',
    };
    $('net-badge').textContent = labels[status] + (detail ? ` · ${detail}` : '');
  }

  showOverlay(mode: 'start' | 'pause' | null): void {
    this.overlayEl.classList.toggle('hidden', mode === null);
    if (mode === 'pause') {
      $('overlay-sub').textContent = 'Paused';
      $('play-btn').textContent = 'Resume';
    }
  }
}
