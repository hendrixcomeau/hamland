import { ownsWearable } from '../game/Closet';
import { randomHamsterName } from '../game/Names';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  accessoryColorOf, hasRatPlane, GUN_COLOR_SLOTS, gunLookFor, PRESETS, sanitizeAppearance, type GunLook, type Accessory, type BodyBuild, type BodySize, type CoatPattern, type EyeColor, type FurLength, type GunGrip, type GunSkin, type Hat, type HamsterAppearance,
} from '../game/Appearance';
import { HamsterModel, IDLE_STATE, type Activity, type DanceId } from '../game/HamsterModel';
import { FOOT_IDS, WEAPONS, type FootWeaponId } from '../combat/weapons';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const fromHex = (s: string) => parseInt(s.slice(1), 16);

const OPTIONS = {
  pattern: [['solid', 'Solid'], ['banded', 'Banded'], ['pied', 'Pied'], ['stripe', 'Dorsal stripe'], ['agouti', 'Agouti']] as [CoatPattern, string][],
  eyes: [['black', 'Black'], ['ruby', 'Ruby'], ['garnet', 'Dark ruby']] as [EyeColor, string][],
  furLength: [['short', 'Short'], ['long', 'Long (teddy)']] as [FurLength, string][],
  size: [['dwarf', 'Dwarf'], ['standard', 'Standard'], ['chonky', 'Chonky']] as [BodySize, string][],
  build: [['round', '🐹 Round (classic)'], ['dancer', '🕺 Dancer (long arms & legs)']] as [BodyBuild, string][],
  accessory: [['none', 'None'], ['daisy', '🌼 Daisy'], ['acorn', '🌰 Acorn cap'], ['scarf', '🧣 Scarf'], ['bow', '🎀 Bow'], ['glasses', '🕶️ Shades'], ['bowtie', '🤵 Bow tie'], ['cape', '🦸 Cape'], ['chain', '📿 Gold chain'], ['headphones', '🎧 Headphones'], ['lights', '🎄 Tangled lights'], ['jingle', '🔔 Jingle bell'], ['rudolph', '🔴 Rudolph nose'], ['candycane', '🍬 Candy cane'], ['shades', '😎 Cool shades'], ['hearts', '💖 Heart glasses'], ['monocle', '🧐 Monocle'], ['pearls', '🦪 Pearls'], ['wings', '🧚 Fairy wings']] as [Accessory, string][],
  hat: [['none', 'None'], ['tophat', '🎩 Top hat'], ['crown', '👑 Crown'], ['party', '🥳 Party'], ['cowboy', '🤠 Cowboy'], ['beanie', '🧶 Beanie'], ['wizard', '🧙 Wizard'], ['propeller', '🚁 Propeller'], ['viking', '🪓 Viking'], ['halo', '😇 Halo'], ['santa', '🎅 Santa hat'], ['elf', '🧝 Elf hat'], ['antlers', '🦌 Antlers'], ['chef', '🧑‍🍳 Chef hat'], ['pirate', '🏴‍☠️ Pirate hat'], ['flowers', '🌸 Flower crown'], ['cap', '🧢 Backwards cap'], ['bunny', '🐰 Bunny ears']] as [Hat, string][],
  gunSkin: [['stock', 'Stock'], ['paint', '🎨 Custom colours'], ['chrome', '🪞 Chrome'], ['gold', '✨ Gold'], ['neon', '💡 Neon'], ['rainbow', '🌈 Rainbow'], ['toy', '🧸 Toy'], ['ice', '🧊 Ice'], ['camo', '🪖 Camo'], ['galaxy', '🌌 Galaxy'], ['lava', '🌋 Lava'], ['candy', '🍬 Candy'], ['wood', '🪵 Wood']] as [GunSkin, string][],
  showGold: [['gold', '✨ Show them gold'], ['paint', '🎨 Keep my paint']] as [string, string][],
  grip: [['back', '🎒 Back turret'], ['shoulder', '💪 Shoulder'], ['paws', '🐾 In paws'], ['head', '🎯 On head']] as [GunGrip, string][],
  glider: [['para', '🪂 Paraglider'], ['plane', '🐀✈️ Rat plane']] as [string, string][],
};
/** Guns the preview shows off once you touch the gun options. */
const PREVIEW_GUNS: FootWeaponId[] = ['pebble', 'rocket', 'sniper', 'squirt', 'grenade'];
const PREVIEW_DANCES: DanceId[] = ['floss', 'disco', 'jacks', 'roof', 'robot', 'headbang'];

/** Full-screen hamster customization with a live, rotatable 3D preview. */
export class CustomizeMenu {
  private readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.01, 20);
  private model: HamsterModel | null = null;
  private draft!: HamsterAppearance;
  private spin = 0.6;
  private dragging = false;
  private raf = 0;
  private readonly clock = new THREE.Timer();
  private demoT = 0;
  /** Preview extras: hold a gun (after touching the gun options) and dance (button / dancer build). */
  private showGun = false;
  /** Which gun the gun options edit: 'all' = the all-guns style, or one weapon's own look. */
  private gunTarget: 'all' | FootWeaponId = 'all';
  private previewGold = false;
  lockGun = false;
  private dancing = false;
  private danceT = 0;
  isOpen = false;

  constructor(private readonly onApply: (a: HamsterAppearance) => void, private readonly onClose: () => void) {
    this.el = document.getElementById('customize')!;
    this.el.innerHTML = `
      <div class="menu-card customize-card">
        <div class="preview-wrap"><canvas id="preview-canvas" width="380" height="380"></canvas><div class="preview-hint">Drag to spin</div><button class="ghost preview-dance" id="cz-dance">💃 Dance!</button></div>
        <div class="form">
          <h2>Customize your hamster</h2>
          <label class="field"><span>Name</span><span class="cz-name-row"><input id="cz-name" maxlength="20" /><button type="button" class="ghost" id="cz-name-dice" title="Pick a random name">🎲</button></span></label>
          <div class="field"><span>Breed</span><div class="chips" id="cz-presets"></div></div>
          <div class="field colors">
            <label><span>Fur</span><input type="color" id="cz-fur" /></label>
            <label><span>Belly</span><input type="color" id="cz-belly" /></label>
            <label><span>Markings</span><input type="color" id="cz-patch" /></label>
          </div>
          <div class="field"><span>Pattern</span><div class="seg" data-key="pattern"></div></div>
          <div class="field"><span>Eyes</span><div class="seg" data-key="eyes"></div></div>
          <div class="field"><span>Fur</span><div class="seg" data-key="furLength"></div></div>
          <div class="field"><span>Size</span><div class="seg" data-key="size"></div></div>
          <div class="field"><span>Body type</span><div class="seg" data-key="build"></div></div>
          <h3 class="cz-sub">👒 Hats &amp; accessories</h3>
          <div class="field"><span>Hat</span><div style="display:flex;gap:8px;align-items:flex-start"><div class="seg" data-key="hat"></div><input type="color" id="cz-hat" title="Hat color" /></div></div>
          <div class="field"><span>Accessories <small>(wear as many as you like)</small></span><div class="seg" data-key="accessory"></div><div id="cz-acc-colors" class="cz-acc-colors"></div><div id="cz-closet-note" class="cz-closet-note">🔒 = from the closet (build one in the Treelands Build Yard and press E at it)</div></div>
          <h3 class="cz-sub">🔫 Gun</h3>
          <div class="field"><span>Which gun</span><div class="seg" id="cz-gun-target"></div></div>
          <div class="cz-note" id="cz-gun-note"></div>
          <div class="field"><span>Style</span><div class="seg" data-key="gunSkin"></div></div>
          <div class="field colors gun-colors" id="cz-gun-colors"></div>
          <div class="cz-note">Colour 1 goes on each gun's biggest part, colour 2 on the next biggest… down to colour 5 on the smallest details. (Used by Custom colours; Neon glows in them.)</div>
          <div class="field"><span>Golden (legendary) guns</span><div class="seg" data-key="showGold"></div></div>
          <div class="field"><span>How you hold it</span><div class="seg" data-key="grip"></div></div>
          <h3 class="cz-sub">🪂 Glider</h3>
          <div class="field"><span>Jump in mid-air to open</span><div class="seg" data-key="glider"></div></div>
          <div class="cz-note" id="cz-glider-note"></div>
          <div class="actions">
            <button class="ghost" id="cz-random">🎲 Randomize</button>
            <span style="flex:1"></span>
            <button class="ghost" id="cz-cancel">Cancel</button>
            <button id="cz-done">Done</button>
          </div>
        </div>
      </div>`;
    this.canvas = this.el.querySelector('#preview-canvas')!;

    const presets = this.el.querySelector('#cz-presets')!;
    for (const [key, p] of Object.entries(PRESETS)) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.innerHTML = `<i style="background:linear-gradient(135deg, ${hex(p.look.fur)} 50%, ${hex(p.look.patch)} 50%)"></i>${p.label}`;
      b.onclick = () => this.update({ ...p.look });
      b.dataset.preset = key;
      presets.appendChild(b);
    }
    this.el.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      const key = seg.dataset.key as keyof typeof OPTIONS;
      if (!key) return; // the gun picker builds its own buttons
      for (const [value, label] of OPTIONS[key]) {
        const b = document.createElement('button');
        b.textContent = label;
        b.dataset.value = value;
        b.onclick = () => {
          if (key === 'gunSkin' || key === 'grip' || key === 'showGold') this.showGun = true;
          if (key === 'build' && value === 'dancer') this.dancing = true;
          if (key === 'showGold') {
            // Preview: make the shown guns legendary so you can see the difference
            this.previewGold = true;
            for (const g of FOOT_IDS) this.model?.gildWeapon(g);
            this.update({ showGold: value === 'gold' });
            return;
          }
          if (key === 'gunSkin') { this.setLook({ skin: value as GunSkin }); return; }
          if (key === 'glider') {
            if (value === 'plane' && !hasRatPlane()) {
              this.el.querySelector('#cz-glider-note')!.textContent = '🔒 You have not found the rat plane yet. It is hidden inside a hollow pillar in the King Rat\'s throne room, right next to the Cheese Car\'s pillar.';
              return;
            }
            this.el.querySelector('#cz-glider-note')!.textContent = value === 'plane' ? '🐀✈️ Twice as fast as the paraglider, and it flies in the castle too. Land fast and you slide!' : '';
          }
          // 👗 Closet wearables: only once you've bought them
          if ((key === 'accessory' || key === 'hat') && !ownsWearable(value)) {
            b.classList.add('shake');
            setTimeout(() => b.classList.remove('shake'), 400);
            const note = this.el.querySelector<HTMLElement>('#cz-closet-note');
            if (note) note.textContent = '🔒 That one\'s from the closet! Build a closet in the Treelands Build Yard, then press E at it to buy it.';
            return;
          }
          if (key === 'accessory') { this.toggleAccessory(value as Accessory); return; }
          this.update({ [key]: value } as Partial<HamsterAppearance>);
        };
        seg.appendChild(b);
      }
    });
    const colorInput = (id: string, key: 'fur' | 'belly' | 'patch' | 'accessoryColor' | 'hatColor') => {
      const input = this.el.querySelector<HTMLInputElement>(id)!;
      input.oninput = () => this.update({ [key]: fromHex(input.value) } as Partial<HamsterAppearance>);
    };
    colorInput('#cz-hat', 'hatColor');
    // Gun part colours (5 slots)
    const gc = this.el.querySelector('#cz-gun-colors')!;
    for (let i = 0; i < GUN_COLOR_SLOTS; i++) {
      const l = document.createElement('label');
      l.innerHTML = `<span>Colour ${i + 1}</span><input type="color" id="cz-gunc${i}" />`;
      const input = l.querySelector('input')!;
      input.oninput = () => {
        const look = this.look();
        const colors = [...look.colors];
        colors[i] = fromHex(input.value);
        this.setLook({ colors, ...(look.skin === 'stock' ? { skin: 'paint' as GunSkin } : {}) });
      };
      gc.appendChild(l);
    }
    // Which gun: all of them, or one on its own
    const tgt = this.el.querySelector('#cz-gun-target')!;
    for (const id of ['all', ...FOOT_IDS] as ('all' | FootWeaponId)[]) {
      const b = document.createElement('button');
      b.dataset.value = id;
      b.textContent = id === 'all' ? '🔫 All guns' : `${WEAPONS[id].icon} ${WEAPONS[id].name}`;
      b.onclick = () => { this.gunTarget = id; this.showGun = true; this.update({}); };
      tgt.appendChild(b);
    }
    this.el.querySelector<HTMLButtonElement>('#cz-dance')!.onclick = () => { this.dancing = !this.dancing; this.danceT = 0; };
    colorInput('#cz-fur', 'fur');
    colorInput('#cz-belly', 'belly');
    colorInput('#cz-patch', 'patch');
    const name = this.el.querySelector<HTMLInputElement>('#cz-name')!;
    name.oninput = () => (this.draft.name = name.value);
    this.el.querySelector<HTMLButtonElement>('#cz-name-dice')!.onclick = (e) => {
      e.preventDefault();
      name.value = this.draft.name = randomHamsterName();
    };
    this.el.querySelector<HTMLButtonElement>('#cz-random')!.onclick = () => this.randomize();
    this.el.querySelector<HTMLButtonElement>('#cz-cancel')!.onclick = () => this.close(false);
    this.el.querySelector<HTMLButtonElement>('#cz-done')!.onclick = () => this.close(true);

    this.canvas.addEventListener('pointerdown', (e) => { this.dragging = true; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointerup', () => (this.dragging = false));
    this.canvas.addEventListener('pointermove', (e) => { if (this.dragging) this.spin += e.movementX * 0.012; });
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
  }

  private ensureRenderer(): void {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.7;
    const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
    key.position.set(1, 2, 1.5);
    key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -0.6, right: 0.6, top: 0.6, bottom: -0.6 });
    const rim = new THREE.DirectionalLight(0xbcd6ff, 1.2);
    rim.position.set(-1.5, 1, -1.5);
    this.scene.add(key, rim);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(0.7, 48), new THREE.MeshStandardMaterial({ color: 0xd9c9a8, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.camera.position.set(0.0, 0.5, 1.75);
    this.camera.lookAt(0, 0.21, 0);
  }

  open(current: HamsterAppearance): void {
    this.ensureRenderer();
    this.draft = { ...current };
    if (!this.model) {
      this.model = new HamsterModel(this.draft);
      this.scene.add(this.model.root);
    }
    this.isOpen = true;
    this.el.classList.add('show');
    this.update({});
    this.clock.reset();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.clock.update(t);
      this.render(Math.min(0.05, this.clock.getDelta()));
    };
    this.raf = requestAnimationFrame(loop);
  }

  private close(apply: boolean): void {
    this.isOpen = false;
    this.el.classList.remove('show');
    cancelAnimationFrame(this.raf);
    if (apply) this.onApply(sanitizeAppearance(this.draft));
    this.onClose();
  }

  private update(patch: Partial<HamsterAppearance>): void {
    Object.assign(this.draft, patch);
    this.model?.setAppearance(this.draft);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
    q<HTMLInputElement>('#cz-name').value = this.draft.name;
    q<HTMLInputElement>('#cz-fur').value = hex(this.draft.fur);
    q<HTMLInputElement>('#cz-belly').value = hex(this.draft.belly);
    q<HTMLInputElement>('#cz-patch').value = hex(this.draft.patch);
    this.renderAccessoryColors();
    q<HTMLInputElement>('#cz-hat').value = hex(this.draft.hatColor);
    const look = this.look();
    look.colors.forEach((c, i) => (q<HTMLInputElement>(`#cz-gunc${i}`).value = hex(c)));
    this.el.querySelectorAll<HTMLButtonElement>('#cz-gun-target button').forEach((b) => {
      b.classList.toggle('on', b.dataset.value === this.gunTarget);
      b.classList.toggle('custom', b.dataset.value !== 'all' && !!this.draft.gunCustom[b.dataset.value!]);
    });
    const note = q<HTMLElement>('#cz-gun-note');
    if (this.gunTarget === 'all') note.textContent = 'Editing the style every gun uses (except guns you\'ve customized on their own, marked with a dot).';
    else {
      const own = !!this.draft.gunCustom[this.gunTarget];
      note.innerHTML = own
        ? `Editing just the ${WEAPONS[this.gunTarget].name}. <button class="ghost cz-reset" id="cz-gun-reset">↩ Use the all-guns style</button>`
        : `Change anything below to give the ${WEAPONS[this.gunTarget].name} its own look (it uses the all-guns style until then).`;
      const reset = note.querySelector<HTMLButtonElement>('#cz-gun-reset');
      if (reset) reset.onclick = () => {
        const rest = { ...this.draft.gunCustom };
        delete rest[this.gunTarget];
        this.update({ gunCustom: rest });
      };
    }
    q<HTMLButtonElement>('#cz-dance').textContent = this.dancing ? '⏹ Stop dancing' : '💃 Dance!';
    this.el.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      const key = seg.dataset.key as keyof HamsterAppearance;
      if (!key) return;
      // (closet wearables you haven't bought show a lock)
      if ((key as string) === 'accessory' || key === 'hat') seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('locked', !ownsWearable(b.dataset.value!)));
      if ((key as string) === 'accessory') {
        const worn = this.draft.accessories;
        seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.value === 'none' ? !worn.length : worn.includes(b.dataset.value as Accessory)));
        return;
      }
      const cur = key === 'gunSkin' ? look.skin : (key as string) === 'showGold' ? (this.draft.showGold ? 'gold' : 'paint') : this.draft[key];
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.value === cur));
    });
  }

  /** Put an accessory on, or take it off ('None' takes everything off). */
  private toggleAccessory(id: Accessory): void {
    if (id === 'none') { this.update({ accessories: [] }); return; }
    const worn = this.draft.accessories;
    this.update({ accessories: worn.includes(id) ? worn.filter((x) => x !== id) : [...worn, id] });
  }

  /** One colour picker per accessory you're wearing. */
  private renderAccessoryColors(): void {
    const box = this.el.querySelector<HTMLElement>('#cz-acc-colors')!;
    const worn = this.draft.accessories;
    const key = worn.join(',');
    if (box.dataset.worn !== key) {
      box.dataset.worn = key;
      box.innerHTML = '';
      // These always come in their own colours
      const fixed: Accessory[] = ['acorn', 'daisy', 'lights', 'rudolph', 'candycane', 'monocle', 'pearls', 'wings'];
      for (const id of worn.filter((w) => !fixed.includes(w))) {
        const label = OPTIONS.accessory.find(([v]) => v === id)?.[1] ?? id;
        const l = document.createElement('label');
        l.innerHTML = `<span>${label}</span><input type="color" data-acc="${id}" title="${label} colour" />`;
        const input = l.querySelector('input')!;
        input.oninput = () => {
          const c = fromHex(input.value);
          // The first thing you wear also sets your Battle Ball's accent colour
          this.update({ accessoryColors: { ...this.draft.accessoryColors, [id]: c }, ...(this.draft.accessories[0] === id ? { accessoryColor: c } : {}) });
        };
        box.appendChild(l);
      }
    }
    box.querySelectorAll<HTMLInputElement>('input[data-acc]').forEach((i) => {
      if (document.activeElement !== i) i.value = hex(accessoryColorOf(this.draft, i.dataset.acc as Accessory));
    });
  }

  /** The look the gun options are editing right now. */
  private look(): GunLook {
    return gunLookFor(this.draft, this.gunTarget === 'all' ? '' : this.gunTarget);
  }

  private setLook(patch: Partial<GunLook>): void {
    this.showGun = true;
    if (this.previewGold) { this.previewGold = false; this.model?.ungildAll(); }
    const next = { ...this.look(), ...patch };
    if (this.gunTarget === 'all') this.update({ gunSkin: next.skin, gunColors: next.colors });
    else this.update({ gunCustom: { ...this.draft.gunCustom, [this.gunTarget]: { skin: next.skin, colors: [...next.colors] } } });
  }

  private randomize(): void {
    const pick = <T>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];
    const base = pick(Object.values(PRESETS)).look;
    this.update({
      ...base,
      ...this.randomAccessories(pick),
      hat: Math.random() < 0.6 ? pick(OPTIONS.hat.filter(([v]) => ownsWearable(v)))[0] : 'none',
      hatColor: new THREE.Color().setHSL(Math.random(), 0.65, 0.5).getHex(),
      pattern: Math.random() < 0.4 ? pick(OPTIONS.pattern)[0] : base.pattern,
    });
  }

  /** 0–3 random accessories, each in a random colour. */
  private randomAccessories(pick: <T>(arr: readonly T[]) => T): Partial<HamsterAppearance> {
    const n = Math.floor(Math.random() * 4);
    const ids: Accessory[] = [];
    for (let i = 0; i < 12 && ids.length < n; i++) {
      const id = pick(OPTIONS.accessory.filter(([v]) => ownsWearable(v)))[0];
      if (id !== 'none' && !ids.includes(id)) ids.push(id);
    }
    const colors: Partial<Record<Accessory, number>> = {};
    for (const id of ids) colors[id] = new THREE.Color().setHSL(Math.random(), 0.7, 0.55).getHex();
    return { accessories: ids, accessoryColors: colors, accessoryColor: ids.length ? colors[ids[0]]! : this.draft.accessoryColor };
  }

  private render(dt: number): void {
    if (!this.renderer || !this.model) return;
    if (!this.dragging && !this.lockGun) this.spin += dt * 0.35;
    this.model.root.rotation.y = this.spin;
    // A little show reel of animations
    this.demoT += dt;
    const cycle: Activity[] = ['idle', 'groom', 'idle', 'eat', 'idle', 'alert'];
    let activity = cycle[Math.floor(this.demoT / 2.5) % cycle.length];
    if (this.showGun && activity === 'eat') activity = 'idle';
    if (!this.lockGun) this.model.setWeapon(!this.showGun ? null : this.gunTarget !== 'all' ? this.gunTarget : PREVIEW_GUNS[Math.floor(this.demoT / 3) % PREVIEW_GUNS.length]);
    this.model.aimWeapon(0, 0.1);
    if (this.dancing) {
      this.danceT += dt;
      const id = PREVIEW_DANCES[Math.floor(this.danceT / 4) % PREVIEW_DANCES.length];
      this.model.dance = { id, t: this.danceT };
      activity = 'idle';
    } else this.model.dance = null;
    this.model.update(dt, { ...IDLE_STATE, activity, held: activity === 'eat' ? 'seed' : null, eatProgress: (this.demoT % 2.5) / 2.5 });
    this.renderer.render(this.scene, this.camera);
  }
}
