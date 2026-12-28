import { TRINKETS } from './Items';

export type JournalCategory = 'Critters' | 'Fungi' | 'Plants' | 'Treasures';

export interface JournalEntry {
  id: string;
  category: JournalCategory;
  icon: string;
  name: string;
  /** Shown before discovery. */
  hint: string;
  /** Shown after discovery. */
  note: string;
}

export const JOURNAL: JournalEntry[] = [
  { id: 'cricket', category: 'Critters', icon: '🦗', name: 'Field Cricket', hint: 'Something chirps in the tall grass…', note: 'Skittish hoppers. Sprint and pounce to catch one — crunchy and very filling.' },
  { id: 'ladybug', category: 'Critters', icon: '🐞', name: 'Ladybug', hint: 'A tiny red dome crawls through the clover.', note: 'Friendly! Give one a polite sniff (E) and watch it fly away.' },
  { id: 'butterfly-monarch', category: 'Critters', icon: '🦋', name: 'Monarch', hint: 'An orange flutter on sunny days.', note: 'Bold orange wings with black veins. Only out in daylight.' },
  { id: 'butterfly-white', category: 'Critters', icon: '🤍', name: 'Cabbage White', hint: 'A pale flutter over the meadow.', note: 'Creamy wings with smoky tips. The most common butterfly here.' },
  { id: 'butterfly-blue', category: 'Critters', icon: '💙', name: 'Shimmering Blue', hint: 'Something rare and iridescent…', note: 'Wings that shift color in the light. You were lucky to see one!' },
  { id: 'rat', category: 'Critters', icon: '🐀', name: 'Brown Rat', hint: 'Beware what prowls at night.', note: 'Big, fast and greedy — it steals seeds from full cheeks. Hide in tall grass, flee home, drop a decoy seed (X), or glow to scare it off.' },
  { id: 'mushroom-bolete', category: 'Fungi', icon: '🍄', name: 'Bolete', hint: 'A brown, chunky mushroom.', note: 'Edible and hearty. A good snack when far from home.' },
  { id: 'mushroom-parasol', category: 'Fungi', icon: '☂️', name: 'Parasol', hint: 'A tall mushroom with a flat cap.', note: 'Edible, and its cap makes a great lookout platform.' },
  { id: 'mushroom-amanita', category: 'Fungi', icon: '🔴', name: 'Fly Amanita', hint: 'Red with white spots. Pretty…', note: 'POISONOUS! One nibble and the world spins for a while.' },
  { id: 'mushroom-puffball', category: 'Fungi', icon: '⚪', name: 'Puffball', hint: 'A round white ball on the ground.', note: 'Jump on it for a huge bounce! Spores make you sneeze.' },
  { id: 'mushroom-glowcap', category: 'Fungi', icon: '✨', name: 'Glowcap', hint: 'Tiny caps that shine near tree roots at night.', note: 'Eat them to glow for a while. Rats are terrified of glowing hamsters.' },
  { id: 'dandelion', category: 'Plants', icon: '🌬️', name: 'Dandelion Clock', hint: 'A fluffy white seed head on a tall stem.', note: 'Grab one (E), then jump off something high — it lets you glide! Press E again to blow it.' },
  { id: 'sunflower', category: 'Plants', icon: '🌻', name: 'Sunflower', hint: 'A towering flower with a giant face.', note: 'Seeds fall all around its stalk. The best foraging spots in the garden.' },
  { id: 'strawberry', category: 'Plants', icon: '🍓', name: 'Wild Strawberry', hint: 'A sweet red treat hidden in the grass.', note: 'Juicy! Heals 25 health.' },
  ...TRINKETS.map((t) => ({
    id: `trinket-${t.id}`, category: 'Treasures' as const, icon: t.icon, name: t.name,
    hint: 'Buried somewhere. Dig with Q — bare dirt is best.', note: 'Dug up and proudly displayed in your log.',
  })),
];

export class Journal {
  private readonly found: Set<string>;

  constructor(initial: string[]) {
    this.found = new Set(initial.filter((id) => JOURNAL.some((e) => e.id === id)));
  }

  /** Returns the entry if this is a new discovery. */
  discover(id: string): JournalEntry | null {
    if (this.found.has(id)) return null;
    const e = JOURNAL.find((x) => x.id === id);
    if (!e) return null;
    this.found.add(id);
    return e;
  }

  has(id: string): boolean {
    return this.found.has(id);
  }

  get ids(): string[] {
    return [...this.found];
  }

  get progress(): { found: number; total: number } {
    return { found: this.found.size, total: JOURNAL.length };
  }
}
