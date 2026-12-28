import type { Accessory, Hat } from './Appearance';

/**
 * 👗 The Closet: special wearables you can only get by buying them from a closet you've built
 * in the Treelands Build Yard. Once bought they're yours for good, in the Customize menu (C).
 */
export interface ClosetItem {
  id: Hat | Accessory;
  kind: 'hat' | 'glasses' | 'wear';
  icon: string;
  name: string;
  desc: string;
  price: number;
}

export const CLOSET: ClosetItem[] = [
  { id: 'chef', kind: 'hat', icon: '🧑‍🍳', name: 'Chef hat', desc: 'A tall, puffy chef\'s toque. Very serious about seeds.', price: 120 },
  { id: 'pirate', kind: 'hat', icon: '🏴‍☠️', name: 'Pirate hat', desc: 'A black tricorn with a skull badge. Arr!', price: 150 },
  { id: 'flowers', kind: 'hat', icon: '🌸', name: 'Flower crown', desc: 'A ring of pink, yellow and white flowers.', price: 100 },
  { id: 'cap', kind: 'hat', icon: '🧢', name: 'Backwards cap', desc: 'A baseball cap, worn backwards (of course).', price: 80 },
  { id: 'bunny', kind: 'hat', icon: '🐰', name: 'Bunny ears', desc: 'Tall floppy bunny ears on a headband.', price: 110 },
  { id: 'shades', kind: 'glasses', icon: '😎', name: 'Cool shades', desc: 'Wraparound visor sunglasses that shine.', price: 90 },
  { id: 'hearts', kind: 'glasses', icon: '💖', name: 'Heart glasses', desc: 'Pink heart-shaped lenses.', price: 100 },
  { id: 'monocle', kind: 'glasses', icon: '🧐', name: 'Monocle', desc: 'One golden monocle on a little chain. How fancy.', price: 120 },
  { id: 'pearls', kind: 'wear', icon: '🦪', name: 'Pearl necklace', desc: 'A string of shiny pearls.', price: 140 },
  { id: 'wings', kind: 'wear', icon: '🧚', name: 'Fairy wings', desc: 'Sparkly see-through wings that flutter.', price: 220 },
];

const KEY = 'hamster-sim/closet';

function load(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch { return new Set(); }
}

let owned = load();

/** Is this a closet-only wearable? */
export function isClosetItem(id: string): boolean {
  return CLOSET.some((c) => c.id === id);
}

/** Can you wear it? (everything that isn't from the closet is free) */
export function ownsWearable(id: string): boolean {
  return !isClosetItem(id) || owned.has(id);
}

export function buyWearable(id: string): void {
  owned.add(id);
  localStorage.setItem(KEY, JSON.stringify([...owned]));
}

/** (for when the save is wiped) */
export function reloadCloset(): void {
  owned = load();
}
