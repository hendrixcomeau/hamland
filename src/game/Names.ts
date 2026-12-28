/**
 * Random starting names, so new players don't all show up as the same hamster.
 * Two-word names ("Fluffy Peanut") from ~80 × ~80 words: over 6,000 combinations,
 * all at most 20 characters to fit the name box.
 */
const FIRST = [
  'Fluffy', 'Tiny', 'Chubby', 'Sleepy', 'Zippy', 'Fuzzy', 'Squeaky', 'Bouncy', 'Cheeky', 'Speedy',
  'Snuggly', 'Wiggly', 'Sneaky', 'Brave', 'Jolly', 'Sunny', 'Dizzy', 'Lucky', 'Happy', 'Grumpy',
  'Puffy', 'Rolly', 'Scruffy', 'Twitchy', 'Nibbly', 'Crunchy', 'Mighty', 'Little', 'Captain', 'Sir',
  'Lady', 'Professor', 'Doctor', 'Agent', 'Turbo', 'Super', 'Cosmic', 'Golden', 'Silver', 'Cocoa',
  'Maple', 'Honey', 'Ginger', 'Pepper', 'Cinnamon', 'Butter', 'Velvet', 'Misty', 'Stormy', 'Frosty',
  'Rusty', 'Dusty', 'Sandy', 'Toasty', 'Snappy', 'Peppy', 'Perky', 'Plucky', 'Zesty', 'Spunky',
  'Bubbly', 'Giggly', 'Wobbly', 'Snoozy', 'Curly', 'Fancy', 'Clever', 'Swift', 'Quiet', 'Noble',
  'Wild', 'Rapid', 'Rocket', 'Ninja', 'Pirate', 'Royal', 'Mega', 'Baby', 'Old', 'Bold',
];
const SECOND = [
  'Peanut', 'Biscuit', 'Muffin', 'Nugget', 'Pickle', 'Waffle', 'Noodle', 'Pumpkin', 'Cookie', 'Pretzel',
  'Bean', 'Acorn', 'Hazel', 'Walnut', 'Cashew', 'Almond', 'Pistachio', 'Seedling', 'Sprout', 'Clover',
  'Button', 'Pebble', 'Marble', 'Puddle', 'Thimble', 'Whisker', 'Whiskers', 'Paws', 'Squeak', 'Nibbles',
  'Cheeks', 'Fuzzball', 'Furball', 'Pipsqueak', 'Dumpling', 'Crumpet', 'Scone', 'Toffee', 'Fudge', 'Mochi',
  'Taco', 'Nacho', 'Tater', 'Bagel', 'Pancake', 'Cupcake', 'Jellybean', 'Gumdrop', 'Sprinkles', 'Popcorn',
  'Oreo', 'Truffle', 'Caramel', 'Mango', 'Kiwi', 'Berry', 'Cherry', 'Olive', 'Radish', 'Turnip',
  'Potato', 'Carrot', 'Broccoli', 'Sesame', 'Barley', 'Oats', 'Millet', 'Sunflower', 'Daisy', 'Tulip',
  'Comet', 'Rocket', 'Pixel', 'Ziggy', 'Bandit', 'Scout', 'Ranger', 'Pilot', 'Tumble', 'Zoom',
];

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

/** A random two-word hamster name, at most 20 characters. */
export function randomHamsterName(): string {
  for (;;) {
    const a = pick(FIRST);
    const b = pick(SECOND);
    if (a !== b && a.length + 1 + b.length <= 20) return `${a} ${b}`;
  }
}
