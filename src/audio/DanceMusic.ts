/**
 * Dance-floor music: a tiny step sequencer + synth that plays a looping song
 * for each emote dance. Everything is synthesized live with WebAudio (drums
 * from noise and pitch-swept sines, bass/chords/leads from filtered
 * oscillators), so there are no audio files.
 *
 * Songs are written as 16th-note patterns. Note strings are space-separated
 * tokens, one per 16th: a number = semitones above the song's root, `.` = rest,
 * `-` = hold the previous note one more step.
 */

type Wave = OscillatorType;

interface Song {
  bpm: number;
  /** MIDI note of the key's root (bass octave). */
  root: number;
  /** 0..0.5: delays every other 16th (shuffle feel). */
  swing?: number;
  /** Drum patterns: 16 chars per bar ('x' hit, 'o' soft hit, '.' rest). Repeated to fill the loop. */
  kick?: string; snare?: string; clap?: string; hat?: string; ohat?: string; shaker?: string; cowbell?: string; crash?: string;
  /** Chord per bar (semitone sets above the root), loops. */
  chords: number[][];
  /** How chords are played. */
  chordStyle: 'stab' | 'pad' | 'strum' | 'power' | 'organ' | 'piano';
  /** 16-char rhythm for stabs/strums/power chords per bar. */
  chordRhythm?: string;
  chordWave?: Wave;
  chordVol?: number;
  bass: string;
  bassStyle: 'saw' | 'square' | 'sub808' | 'slap' | 'round';
  lead?: string;
  leadWave?: Wave;
  leadOct?: number;
  leadVol?: number;
  /** Lead echo (dotted-8th delay). */
  echo?: number;
  /** A second, higher counter-line (arps, bells…). */
  arp?: string;
  arpWave?: Wave;
}

/** A small library of grooves, one per dance. */
export const SONGS: Record<string, Song> = {
  // 🍑 Twerk: bouncy trap, booming 808, rolling hats, clap on 3
  wiggle: {
    bpm: 100, root: 38, // D
    kick: 'x.....x...x.....|x......x.x......',
    clap: '........x.......',
    hat: 'x.x.x.x.xxx.x.x.|x.x.x.xxx.x.xxxx',
    chords: [[0, 3, 7, 10], [-2, 2, 5, 9], [-4, 0, 3, 7], [-5, -1, 2, 5]],
    chordStyle: 'pad', chordWave: 'triangle', chordVol: 0.05,
    bass: '0 - - - - - 0 - . . 0 - . . . . -2 - - - - - . -2 - . -2 - 3 - . . -4 - - - - - -4 - . . -4 - . . . . -5 - - - - - . -5 - . 7 - 5 - 3 -',
    bassStyle: 'sub808',
    lead: '12 . 15 . . 12 . 10 . . 12 . . . . . 10 . 14 . . 10 . 9 . . 7 . . . . . 12 . 15 . . 12 . 10 . . 12 . 15 . 17 . 19 . 17 . 15 . 14 . 12 . . . . . . .',
    leadWave: 'square', leadOct: 1, leadVol: 0.045, echo: 0.3,
  },
  // 🌀 Pirouette: disco, four on the floor, octave bass, string stabs
  spin: {
    bpm: 120, root: 45, // A
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..x...x...x...x.',
    chords: [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [3, 7, 10, 14]],
    chordStyle: 'stab', chordRhythm: '..x...x...x..x.x', chordWave: 'sawtooth', chordVol: 0.045,
    bass: '0 . 12 . 0 . 12 . 0 . 12 . 0 . 12 . 5 . 17 . 5 . 17 . 5 . 17 . 5 . 17 . -2 . 10 . -2 . 10 . -2 . 10 . -2 . 10 . 3 . 15 . 3 . 15 . 3 . 15 . 7 . 19 .',
    bassStyle: 'saw',
    lead: '24 - - . 22 . 24 . . . 19 - - - . . 20 - - . 19 . 17 . . . 15 - - - . . 17 - - . 15 . 14 . . . 12 - - - . . 15 - - - 17 - - - 19 - - - 22 - - -',
    leadWave: 'triangle', leadOct: 0, leadVol: 0.07, echo: 0.25,
  },
  // 🤸 Jumping Jacks: eurodance, pumping offbeat bass, supersaw hook
  jacks: {
    bpm: 128, root: 41, // F
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', crash: 'x...............|................|................|................',
    chords: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]],
    chordStyle: 'stab', chordRhythm: 'x..x..x...x..x..', chordWave: 'sawtooth', chordVol: 0.05,
    bass: '. . 0 . . . 0 . . . 0 . . . 0 . . . -4 . . . -4 . . . -4 . . . -4 . . . 3 . . . 3 . . . 3 . . . 3 . . . -2 . . . -2 . . . -2 . . . -2 .',
    bassStyle: 'saw',
    lead: '12 . 12 . 15 . 12 . 19 - 17 - 15 - 12 - 8 . 8 . 12 . 8 . 15 - 12 - 10 - 8 - 15 . 15 . 19 . 15 . 22 - 19 - 17 - 15 - 14 - 12 - 10 - 14 - 17 - - - - - . .',
    leadWave: 'sawtooth', leadOct: 1, leadVol: 0.04, echo: 0.2,
  },
  // 🌪️ Windmill: breakbeat, chopped drums, scratchy funk bass
  breakdance: {
    bpm: 100, root: 40, swing: 0.12, // E
    kick: 'x.....x...x.....|x.x.......x..x..', snare: '....x.......x...|....x..o....x.o.', hat: 'x.x.x.x.x.x.x.x.',
    chords: [[0, 3, 7, 10], [0, 3, 7, 10], [5, 9, 12, 15], [3, 7, 10, 14]],
    chordStyle: 'stab', chordRhythm: '....x.......x...', chordWave: 'square', chordVol: 0.035,
    bass: '0 . . 0 . . 12 . . 10 . 0 . . 7 . 0 . . 0 . . 12 . 10 . 7 . 5 . 3 . 5 . . 5 . . 17 . . 15 . 5 . . 12 . 3 . . 3 . . 15 . 14 . 12 . 10 . 7 .',
    bassStyle: 'slap',
    arp: '24 . . . . . . . 22 . . . . . . . 24 . . . . . 26 . 27 . . . 26 . . .',
    arpWave: 'square',
  },
  // 🦷 Floss: electro-pop, square-wave arpeggios
  floss: {
    bpm: 124, root: 43, // G
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx',
    chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
    chordStyle: 'stab', chordRhythm: 'x.......x..x....', chordWave: 'square', chordVol: 0.035,
    bass: '0 . 0 12 . 0 . 0 0 . 0 12 . 0 . 7 -3 . -3 9 . -3 . -3 -3 . -3 9 . -3 . 4 -7 . -7 5 . -7 . -7 -7 . -7 5 . -7 . 0 -5 . -5 7 . -5 . -5 -5 . -5 7 . 2 . -1',
    bassStyle: 'square',
    arp: '12 16 19 24 19 16 12 16 19 24 19 16 12 16 19 24 9 12 16 21 16 12 9 12 16 21 16 12 9 12 16 21 5 9 12 17 12 9 5 9 12 17 12 9 5 9 12 17 7 11 14 19 14 11 7 11 14 19 14 11 7 11 14 19',
    arpWave: 'square',
    lead: '. . . . 24 - 23 - 24 - 28 - . . . . . . . . 21 - 19 - 21 - 24 - . . . .',
    leadWave: 'triangle', leadOct: 0, leadVol: 0.06, echo: 0.3,
  },
  // 🌙 Moonwalk: smooth funk, slap bass, chicken-scratch guitar
  moonwalk: {
    bpm: 108, root: 40, swing: 0.08, // E
    kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx', ohat: '..............x.',
    chords: [[0, 3, 7, 10], [5, 9, 12, 15]],
    chordStyle: 'strum', chordRhythm: '.x.x..x..x.x..x.', chordWave: 'square', chordVol: 0.03,
    bass: '0 . . 0 12 . 0 . . 10 . 12 . 7 . 10 0 . . 0 12 . 0 . 3 . 5 . 7 . 10 . 5 . . 5 17 . 5 . . 15 . 17 . 12 . 15 5 . . 5 17 . 5 . 7 . 8 . 9 . 10 .',
    bassStyle: 'slap',
    lead: '. . . . . . . . 24 - 22 - 19 - - - . . . . . . . . 24 - 27 - 24 - 22 - 19 - - - - - . . . . . . . . . . . . . . . . . . . . . . . . . .',
    leadWave: 'sine', leadOct: 0, leadVol: 0.07, echo: 0.35,
  },
  // 🙌 Raise the Roof: boom-bap hip hop, jazzy keys
  roof: {
    bpm: 92, root: 41, swing: 0.18, // F
    kick: 'x......xx.x.....|x.......x.x..x..', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    chords: [[0, 3, 7, 10, 14], [-2, 2, 5, 9, 12], [-4, 0, 3, 7, 10], [-5, -1, 2, 5, 9]],
    chordStyle: 'piano', chordRhythm: 'x.....x...x.....', chordVol: 0.05,
    bass: '0 - - . . . . 0 0 - 3 . . . . . -2 - - . . . . -2 -2 - 0 . . . . . -4 - - . . . . -4 -4 - -2 . . . . . -5 - - . . . . -5 -5 - -1 . 2 . 5 .',
    bassStyle: 'round',
    lead: '. . . . 15 . . . . . 12 . 10 . . . . . . . 14 . . . . . 10 . 9 . . . . . . . 12 . . . . . 10 . 7 . 3 . . . . . 5 . 7 . 9 . 10 . . . . .',
    leadWave: 'triangle', leadOct: 1, leadVol: 0.045, echo: 0.25,
  },
  // 🐛 The Worm: lazy lo-fi funk with a wobbly bass
  worm: {
    bpm: 96, root: 38, swing: 0.15, // D
    kick: 'x.......x.x.....', snare: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx',
    chords: [[0, 4, 7, 11], [5, 9, 12, 16], [2, 5, 9, 12], [7, 11, 14, 17]],
    chordStyle: 'pad', chordWave: 'triangle', chordVol: 0.045,
    bass: '0 - . 0 . . 7 . 0 - . 0 12 . 11 . 5 - . 5 . . 12 . 5 - . 5 9 . 7 . 2 - . 2 . . 9 . 2 - . 2 5 . 4 . 7 - . 7 . . 14 . 7 - . 11 . 9 7 .',
    bassStyle: 'round',
    lead: '19 - - . 16 . 14 . 12 - - - . . . . 17 - - . 14 . 12 . 9 - - - . . . . 16 - - . 12 . 11 . 9 - 7 - . . . . 11 - 12 - 14 - 16 - 19 - - - - . . .',
    leadWave: 'sine', leadOct: 1, leadVol: 0.06, echo: 0.35,
  },
  // 🤖 The Robot: chiptune electro, bleeping arps
  robot: {
    bpm: 110, root: 40, // E
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.',
    chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]],
    chordStyle: 'organ', chordWave: 'square', chordVol: 0.03,
    bass: '0 0 . 0 0 . 0 . 0 0 . 0 12 . 0 . 0 0 . 0 0 . 0 . 0 0 . 0 10 . 12 . -4 -4 . -4 -4 . -4 . -4 -4 . -4 8 . -4 . -2 -2 . -2 -2 . -2 . -2 -2 . -2 10 . 12 .',
    bassStyle: 'square',
    arp: '24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 36 31 27 24 27 31 36 39 20 27 24 27 20 27 24 27 20 27 24 27 20 27 24 27 22 29 26 29 22 29 26 29 22 29 26 29 34 31 29 26',
    arpWave: 'square',
  },
  // 🐔 Chicken Dance: oom-pah polka with a squeezebox
  chicken: {
    bpm: 128, root: 43, // G
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
    chords: [[0, 4, 7], [0, 4, 7], [-5, -1, 2, 5], [0, 4, 7]],
    chordStyle: 'stab', chordRhythm: '....x.......x...', chordWave: 'square', chordVol: 0.045,
    bass: '0 . . . . . . . 7 . . . . . . . 0 . . . . . . . 7 . . . . . . . -5 . . . . . . . 2 . . . . . . . 0 . . . . . . . 7 . 4 . 2 . . .',
    bassStyle: 'round',
    lead: '12 . 12 . 14 . 14 . 16 . 16 . 12 - - - 12 . 12 . 14 . 14 . 16 . 16 . 12 - - - 11 . 11 . 12 . 14 . 17 - 16 - 14 - 12 - 11 . 12 . 14 . 11 . 7 - - - . . . .',
    leadWave: 'square', leadOct: 1, leadVol: 0.04,
  },
  // 🤘 Headbang: fast rock, distorted power chords, crash cymbals
  headbang: {
    bpm: 140, root: 40, // E
    kick: 'x.x.....x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', crash: 'x...............|................',
    chords: [[0, 7, 12], [0, 7, 12], [3, 10, 15], [5, 12, 17]],
    chordStyle: 'power', chordRhythm: 'x.x.x.x.x.xxx.x.',
    bass: '0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 . 3 . 3 . 3 . 3 . 3 . 3 . 3 . 3 . 5 . 5 . 5 . 5 . 5 . 5 . 7 . 7 .',
    bassStyle: 'saw',
    lead: '. . . . . . . . . . . . . . . . 24 . 22 . 19 . 22 - - - 19 . 17 . 15 . 27 . 24 . 22 . 24 - - - 22 . 19 . 17 . 19 - - - 17 - - - 15 - - - 12 - - -',
    leadWave: 'sawtooth', leadOct: 0, leadVol: 0.035,
  },
  // 💦 The Sprinkler: piano house
  sprinkler: {
    bpm: 122, root: 45, // A
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', shaker: 'xxxxxxxxxxxxxxxx',
    chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -1, 2, 5]],
    chordStyle: 'piano', chordRhythm: 'x..x..x...x..x..', chordVol: 0.055,
    bass: '. . 0 . . . 0 . . . 0 . . 12 0 . . . -3 . . . -3 . . . -3 . . 9 -3 . . . -7 . . . -7 . . . -7 . . 5 -7 . . . -5 . . . -5 . . . -5 . 2 . 5 .',
    bassStyle: 'round',
    lead: '. . 19 . . 16 . . 19 . 21 . 19 . 16 . . . 16 . . 12 . . 16 . 19 . 16 . 12 . . . 12 . . 9 . . 12 . 16 . 14 . 12 . . . 14 . 16 . 17 . 19 . . . . . . .',
    leadWave: 'triangle', leadOct: 1, leadVol: 0.04, echo: 0.25,
  },
  // 🌺 Hula: island strum, ukulele, shaker, lazy slide melody
  hula: {
    bpm: 92, root: 41, swing: 0.2, // F
    kick: 'x.......x.......', shaker: 'x.xxx.xxx.xxx.xx',
    chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]],
    chordStyle: 'strum', chordRhythm: 'x.x.xx.xx.x.xx.x', chordWave: 'triangle', chordVol: 0.045,
    bass: '0 - - - . . 7 . 0 - - - . . 7 . 5 - - - . . 12 . 5 - - - . . 4 . 7 - - - . . 14 . 7 - - - . . 11 . 0 - - - 7 - - - 0 - - - . . . .',
    bassStyle: 'round',
    lead: '16 - - - 19 - 16 - 14 - 12 - - - . . 17 - - - 21 - 17 - 16 - 14 - - - . . 19 - - - 23 - 19 - 17 - 14 - 12 - 11 - 12 - - - - - - - . . . . . . . .',
    leadWave: 'sine', leadOct: 1, leadVol: 0.065, echo: 0.3,
  },
  // 🕺 Disco Point: Saturday-night disco, strings and cowbell
  disco: {
    bpm: 118, root: 43, // G
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..x...x...x...x.', cowbell: '..x...x.....x.x.',
    chords: [[0, 3, 7, 10], [-2, 2, 5, 9], [-4, 0, 3, 7], [-2, 2, 5, 9]],
    chordStyle: 'pad', chordWave: 'sawtooth', chordVol: 0.035,
    bass: '0 . 12 . 0 . 12 . 0 . 12 . 0 . 10 12 -2 . 10 . -2 . 10 . -2 . 10 . -2 . 9 10 -4 . 8 . -4 . 8 . -4 . 8 . -4 . 7 8 -2 . 10 . -2 . 10 . -2 . 10 . 0 . 2 .',
    bassStyle: 'saw',
    lead: '19 . 22 . 24 - 22 - 19 . 17 . 19 - - - 17 . 19 . 22 - 19 - 17 . 14 . 17 - - - 15 . 17 . 19 - 17 - 15 . 12 . 15 - - - 17 - 19 - 22 - 24 - 26 - 24 - 22 - 19 -',
    leadWave: 'square', leadOct: 0, leadVol: 0.04, echo: 0.2,
  },  // 💃 Macarena: sunny Latin pop, shaker and cowbell, bouncy piano montuno
  macarena: {
    bpm: 103, root: 41, // F
    kick: 'x...x...x...x...', clap: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx', cowbell: 'x..x..x...x..x..',
    chords: [[0, 4, 7], [0, 4, 7], [7, 11, 14], [5, 9, 12]],
    chordStyle: 'piano', chordRhythm: 'x..x..x...x..x..', chordWave: 'triangle', chordVol: 0.05,
    bass: '0 . . 7 . . 0 . . . 7 . 0 . 4 . 0 . . 7 . . 0 . . . 7 . 0 . 4 . 7 . . 14 . . 7 . . . 11 . 7 . 2 . 5 . . 12 . . 5 . . . 9 . 7 . 4 .',
    bassStyle: 'round',
    lead: '12 . 12 . 12 . 14 . 16 . 16 . 14 . 12 . 12 . 12 . 12 . 14 . 16 - - - . . 14 . 14 . 14 . 16 . 17 . 17 . 16 . 14 . 12 . 14 . 16 . 14 . 12 - - - . . . . . .',
    leadWave: 'square', leadOct: 1, leadVol: 0.04, echo: 0.2,
  },
  // 🐀 Rat Dance: sneaky, bouncy minor-key electro with plucky staccato squeaks
  ratdance: {
    bpm: 120, root: 45, // A
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', ohat: '......x.......x.',
    chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-5, -2, 2]],
    chordStyle: 'stab', chordRhythm: '..x...x...x...x.', chordWave: 'square', chordVol: 0.03,
    bass: '0 . 0 . 12 . 0 . 3 . 0 . 7 . 5 . 0 . 0 . 12 . 0 . 3 . 0 . 10 . 7 . -4 . -4 . 8 . -4 . 0 . -4 . 3 . 0 . -5 . -5 . 7 . -5 . -2 . -5 . 2 . 3 .',
    bassStyle: 'square',
    lead: '12 . 15 . 12 . 15 . 17 . 15 . 12 . . . 12 . 15 . 12 . 15 . 19 . 17 . 15 . . . 8 . 12 . 8 . 12 . 15 . 12 . 8 . . . 7 . 10 . 14 . 17 . 15 . 14 . 12 . . .',
    leadWave: 'square', leadOct: 1, leadVol: 0.04, echo: 0.15,
  },
  // 🏃 Running Man: 90s piano house, big chords and a rolling bass
  runningman: {
    bpm: 118, root: 43, // G
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: '..x...x...x...x.', shaker: 'xxxxxxxxxxxxxxxx',
    chords: [[0, 3, 7, 10], [0, 3, 7, 10], [-4, 0, 3, 7], [-2, 2, 5, 9]],
    chordStyle: 'piano', chordRhythm: 'x..x..x...x..x..', chordWave: 'triangle', chordVol: 0.05,
    bass: '0 . . 0 . . 0 . 12 . . 0 . . 10 . 0 . . 0 . . 0 . 12 . . 0 . . 7 . -4 . . -4 . . -4 . 8 . . -4 . . 3 . -2 . . -2 . . -2 . 10 . . -2 . . 2 .',
    bassStyle: 'saw',
    lead: '19 - - - 17 - 15 - 14 - - - 15 - 17 - 19 - - - 22 - 19 - 17 - - - . . . . 15 - - - 14 - 12 - 10 - - - 12 - 14 - 17 - - - 15 - 14 - 12 - - - . . . .',
    leadWave: 'sawtooth', leadOct: 0, leadVol: 0.035, echo: 0.25,
  },
  // 🔁 Shuffle: punchy electro house with an off-beat bass
  shuffle: {
    bpm: 128, root: 40, // E
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..x...x...x...x.',
    chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -2, 2]],
    chordStyle: 'stab', chordRhythm: '..x...x...x...x.', chordWave: 'sawtooth', chordVol: 0.035,
    bass: '. . 0 . . . 0 . . . 0 . . . 12 . . . -2 . . . -2 . . . -2 . . . 10 . . . -4 . . . -4 . . . -4 . . . 8 . . . -5 . . . -5 . . . 7 . 5 . . .',
    bassStyle: 'saw',
    arp: '24 27 31 27 24 27 31 27 24 27 31 27 24 27 31 36 22 26 29 26 22 26 29 26 22 26 29 26 22 26 29 34 20 24 27 24 20 24 27 24 20 24 27 24 20 24 27 32 19 22 26 22 19 22 26 22 19 22 26 22 31 29 26 22',
    arpWave: 'square',
  },
  // 😎 Dab: hard half-time trap with a gliding 808 and rolling hats
  dab: {
    bpm: 140, root: 37, // C#
    kick: 'x......x..x.....|x.......x..x....', clap: '........x.......', hat: 'x.x.x.x.xxx.x.x.|x.x.xxx.x.x.xxxx',
    chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]],
    chordStyle: 'pad', chordWave: 'triangle', chordVol: 0.045,
    bass: '0 - - - - - - 0 - - 0 - - - - - 0 - - - - - - - 3 - - 0 - - - - -4 - - - - - - -4 - - -4 - - - - - -2 - - - - - - - 5 - - 3 - - 2 -',
    bassStyle: 'sub808',
    lead: '15 . . 15 . . 12 . . . . . 10 . 12 . 15 . . 15 . . 19 . 17 . 15 . . . . . 12 . . 12 . . 8 . . . . . 7 . 8 . 10 . . 10 . . 14 . 12 . 10 . 7 . . .',
    leadWave: 'sine', leadOct: 1, leadVol: 0.06, echo: 0.35,
  },
  // 🌀 The Twist: 50s rock'n'roll, swung, walking bass and boogie piano
  twist: {
    bpm: 152, root: 40, swing: 0.28, // E
    kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    chords: [[0, 4, 7, 10], [5, 9, 12, 15], [0, 4, 7, 10], [7, 11, 14, 17]],
    chordStyle: 'piano', chordRhythm: 'x.x.x.x.x.x.x.x.', chordWave: 'triangle', chordVol: 0.04,
    bass: '0 . 4 . 7 . 9 . 10 . 9 . 7 . 4 . 5 . 9 . 12 . 14 . 15 . 14 . 12 . 9 . 0 . 4 . 7 . 9 . 10 . 9 . 7 . 4 . 7 . 11 . 14 . 16 . 17 . 16 . 14 . 11 .',
    bassStyle: 'round',
    lead: '19 . 19 . 16 . 19 . 22 - - - 19 . 16 . 17 . 17 . 21 . 17 . 24 - - - 21 . 17 . 19 . 19 . 16 . 19 . 22 . 24 . 22 . 19 . 23 - - - 21 - - - 19 - - - . . . .',
    leadWave: 'square', leadOct: 0, leadVol: 0.04, echo: 0.1,
  },
  // 🍜 Noodle Arms: bouncy cartoon polka with a goofy tuba bass
  noodle: {
    bpm: 112, root: 41, // F
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
    chords: [[0, 4, 7], [7, 11, 14], [7, 11, 14], [0, 4, 7]],
    chordStyle: 'stab', chordRhythm: '..x...x...x...x.', chordWave: 'square', chordVol: 0.03,
    bass: '0 . . . 7 . . . 0 . . . 7 . . . 7 . . . 2 . . . 7 . . . 2 . . . 7 . . . 2 . . . 7 . . . 11 . . . 0 . . . 7 . . . 0 . 4 . 7 . . .',
    bassStyle: 'round',
    lead: '12 . 16 . 19 . 16 . 12 . 16 . 19 - - - 14 . 17 . 19 . 17 . 14 . 11 . 7 - - - 14 . 17 . 19 . 23 . 26 . 23 . 19 . 17 . 16 . 12 . 16 . 19 . 24 - - - . . . .',
    leadWave: 'triangle', leadOct: 1, leadVol: 0.06, echo: 0.1,
  },
  // 🐧 Penguin Waddle: plinky marimba-ish march, very proper
  penguin: {
    bpm: 104, root: 43, // G
    kick: 'x.......x.......', clap: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.',
    chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]],
    chordStyle: 'stab', chordRhythm: 'x...x...x...x...', chordWave: 'triangle', chordVol: 0.04,
    bass: '0 . . . 0 . . . 7 . . . 7 . . . 5 . . . 5 . . . 9 . . . 9 . . . 7 . . . 7 . . . 2 . . . 2 . . . 0 . . . 4 . . . 7 . . . 0 . . .',
    bassStyle: 'round',
    lead: '12 . 12 14 16 . 12 . 19 . 19 . 16 . . . 17 . 17 19 21 . 17 . 24 . 24 . 21 . . . 19 . 19 21 23 . 19 . 26 . 23 . 19 . . . 24 . 19 . 16 . 19 . 12 - - - . . . .',
    leadWave: 'sine', leadOct: 1, leadVol: 0.07, echo: 0.2,
  },
  // 🍮 Jelly Wobble: wobbly slow funk with a bendy bass
  jelly: {
    bpm: 96, root: 38, swing: 0.15, // D
    kick: 'x..x....x.x.....', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx',
    chords: [[0, 3, 7, 10], [0, 3, 7, 10], [5, 9, 12, 15], [3, 7, 10, 14]],
    chordStyle: 'organ', chordWave: 'sine', chordVol: 0.04,
    bass: '0 - . 0 . 12 . 10 . 7 . 0 - . 3 5 0 - . 0 . 12 . 10 . 7 . 5 . 3 . . 5 - . 5 . 17 . 15 . 12 . 5 - . 8 10 3 - . 3 . 15 . 14 . 10 . 7 . 5 . 3',
    bassStyle: 'slap',
    lead: '. . 15 - 17 - 15 - 12 - - - . . . . . . 15 - 17 - 19 - 22 - 19 - . . . . . . 17 - 19 - 21 - 24 - - - . . . . . . 15 - 14 - 12 - 10 - 12 - - - . .',
    leadWave: 'sine', leadOct: 1, leadVol: 0.06, echo: 0.3,
  },
  // 🚁 Helicopter: chopping fast electro, rotor hats
  helicopter: {
    bpm: 130, root: 40, // E
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx', ohat: '..x...x...x...x.',
    chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]],
    chordStyle: 'stab', chordRhythm: 'x.x.x.x.x.x.x.x.', chordWave: 'sawtooth', chordVol: 0.025,
    bass: '0 0 . 0 0 . 0 0 . 0 0 . 0 0 12 0 0 0 . 0 0 . 0 0 . 0 0 . 0 0 10 0 -4 -4 . -4 -4 . -4 -4 . -4 -4 . -4 -4 8 -4 -2 -2 . -2 -2 . -2 -2 . -2 -2 . 10 2 5 7',
    bassStyle: 'saw',
    arp: '24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 24 31 27 31 20 27 24 27 20 27 24 27 20 27 24 27 20 27 24 27 22 29 26 29 22 29 26 29 22 29 26 29 22 29 26 29',
    arpWave: 'square',
  },
  // 🤫 Sneaky Tiptoes: pizzicato tiptoe music, plucky and quiet
  sneaky: {
    bpm: 88, root: 45, // A
    kick: 'x.......x.......', hat: '..x...x...x...x.', shaker: '....x.......x...',
    chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-5, -1, 2]],
    chordStyle: 'stab', chordRhythm: 'x...x...x...x...', chordWave: 'triangle', chordVol: 0.03,
    bass: '0 . . . 7 . . . 0 . . . 7 . . . 0 . . . 7 . . . 0 . . . 7 . . . -4 . . . 3 . . . -4 . . . 3 . . . -5 . . . 2 . . . -5 . . . -1 . . .',
    bassStyle: 'round',
    lead: '12 . . 14 15 . . . 12 . . 14 15 . . . 17 . 15 . 14 . 12 . 11 . . . . . . . 8 . . 10 12 . . . 8 . . 10 12 . . . 14 . 12 . 11 . 9 . 8 . . . . . . .',
    leadWave: 'triangle', leadOct: 1, leadVol: 0.07, echo: 0.15,
  },
  // 🎈 Wacky Tube Ham: frantic carnival-house, wild squiggly lead
  flail: {
    bpm: 126, root: 42, // F#
    kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', cowbell: 'x..x..x...x..x..',
    chords: [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]],
    chordStyle: 'stab', chordRhythm: '..x...x...x...x.', chordWave: 'square', chordVol: 0.03,
    bass: '0 . 12 . 0 . 12 . 0 . 12 . 0 . 12 . 5 . 17 . 5 . 17 . 5 . 17 . 5 . 17 . 0 . 12 . 0 . 12 . 0 . 12 . 0 . 12 . 7 . 19 . 7 . 19 . 7 . 19 . 11 . 7 .',
    bassStyle: 'saw',
    lead: '24 23 24 19 16 19 24 28 26 24 23 21 19 - - - 21 19 17 21 24 21 17 14 17 19 21 24 29 - - - 24 23 24 19 16 19 24 28 31 28 26 24 23 21 19 17 19 . 23 . 26 . 31 - 30 - 29 - 28 - . .',
    leadWave: 'square', leadOct: 0, leadVol: 0.035, echo: 0.1,
  },
  // 🤽 Belly Flop: surf rock! Twangy and splashy
  bellyflop: {
    bpm: 100, root: 40, // E
    kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', crash: 'x...............|................|................|................',
    chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [5, 9, 12]],
    chordStyle: 'strum', chordRhythm: 'x.x.x.xxx.x.x.xx', chordWave: 'sawtooth', chordVol: 0.03,
    bass: '0 . 0 . 4 . 7 . 9 . 7 . 4 . 2 . 5 . 5 . 9 . 12 . 14 . 12 . 9 . 7 . 7 . 7 . 11 . 14 . 16 . 14 . 11 . 7 . 5 . 5 . 9 . 12 . 9 . 7 . 5 . 4 .',
    bassStyle: 'round',
    lead: '16 16 16 16 19 - 16 - 14 - 12 - 14 - - - 17 17 17 17 21 - 17 - 16 - 14 - 12 - - - 19 19 19 19 23 - 19 - 17 - 14 - 12 - 11 - 12 - - - - - . . . . . . . . . .',
    leadWave: 'square', leadOct: 0, leadVol: 0.035, echo: 0.35,
  },
  // 💅 Pinky Up: a bouncy, sassy girl-group-style pop groove (an original tune)
  pinky: {
    // Hype girl-group pop: four-on-the-floor kick, big claps, bouncy saw bass and a short
    // chant-like hook that repeats (an original tune, written for the game)
    bpm: 122, root: 41, // F
    kick: 'x...x...x...x...', clap: '....x.......x.x.', snare: '............x...', hat: 'x.x.x.x.x.x.x.x.', ohat: '..x...x...x...x.',
    crash: 'x...............|................|................|................',
    chords: [[0, 3, 7, 10], [-2, 2, 5, 9], [-4, 0, 3, 7], [-5, -1, 2, 5]],
    chordStyle: 'stab', chordRhythm: 'x..x..x.x..x..x.', chordWave: 'sawtooth', chordVol: 0.03,
    bass: '0 . 0 0 . . 0 . 0 . 0 0 . . 3 . -2 . -2 -2 . . -2 . -2 . -2 -2 . . 0 . -4 . -4 -4 . . -4 . -4 . -4 -4 . . -2 . -5 . -5 -5 . . -5 . -5 . -2 . 0 . 3 .',
    bassStyle: 'saw',
    lead: '19 . 19 . 17 . 19 - . . 15 . 17 . . . 19 . 19 . 17 . 19 - . . 22 . 20 . . . 19 . 19 . 17 . 19 - . . 15 . 17 . 15 . 12 . . . 15 . 17 . 19 . 22 - 20 . 19 .',
    leadWave: 'square', leadOct: 0, leadVol: 0.04, echo: 0.15,
  },

  // 🦵 Squat Kicks: speedy folk-dance stomp, accordion-ish chords
  kazotsky: {
    bpm: 136, root: 45, // A
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
    chords: [[0, 3, 7], [0, 3, 7], [-5, -1, 2], [0, 3, 7]],
    chordStyle: 'stab', chordRhythm: '..x...x...x...x.', chordWave: 'sawtooth', chordVol: 0.03,
    bass: '0 . . . -5 . . . 0 . . . -5 . . . 0 . . . -5 . . . 0 . . . -5 . . . -5 . . . -10 . . . -5 . . . -1 . . . 0 . . . -5 . . . 0 . 3 . 7 . . .',
    bassStyle: 'round',
    lead: '12 . 12 . 14 . 15 . 17 . 15 . 14 . 12 . 15 . 15 . 17 . 19 . 20 . 19 . 17 . 15 . 14 . 14 . 15 . 17 . 19 . 17 . 15 . 14 . 12 . 15 . 14 . 11 . 12 - - - . . . .',
    leadWave: 'square', leadOct: 0, leadVol: 0.04, echo: 0.1,
  },
};

/** Loudness trims (measured offline) so every song sits at about the same level. */
const TRIM: Record<string, number> = {
  wiggle: 0.5, spin: 0.95, jacks: 0.95, breakdance: 1.1, floss: 0.92, moonwalk: 1.05, roof: 0.55, worm: 0.55,
  robot: 0.92, chicken: 0.9, headbang: 0.38, sprinkler: 0.7, hula: 0.48, disco: 0.95,
  macarena: 0.67, ratdance: 0.95, runningman: 0.98, shuffle: 0.97, dab: 0.42, twist: 0.69,
  noodle: 0.8, penguin: 0.75, jelly: 0.6, helicopter: 0.8, sneaky: 0.85, flail: 0.75, bellyflop: 0.75, kazotsky: 0.8, pinky: 0.7,
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Parse a note string into per-step {semis, steps} (null = nothing starts here). */
function parseNotes(s: string): ({ n: number; len: number } | null)[] {
  const tok = s.trim().split(/\s+/);
  const out: ({ n: number; len: number } | null)[] = tok.map(() => null);
  for (let i = 0; i < tok.length; i++) {
    const t = tok[i];
    if (t === '.' || t === '-') continue;
    let len = 1;
    while (tok[i + len] === '-') len++;
    out[i] = { n: Number(t), len };
  }
  return out;
}

/** Drum pattern: '|' separates bars (which then loop). */
function parseDrums(s: string | undefined): string[] {
  return s ? s.split('|') : [];
}

export class DanceMusic {
  private readonly out: GainNode;
  private readonly echo: DelayNode;
  private readonly echoFb: GainNode;
  private readonly echoWet: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextT = 0;
  private readonly bass: ReturnType<typeof parseNotes>;
  private readonly lead: ReturnType<typeof parseNotes>;
  private readonly arp: ReturnType<typeof parseNotes>;
  private readonly drums: Record<string, string[]>;
  private readonly shaper: WaveShaperNode;

  private readonly level: number;

  constructor(private readonly ctx: AudioContext, dest: AudioNode, private readonly noise: AudioBuffer, private readonly song: Song) {
    const id = Object.keys(SONGS).find((k) => SONGS[k] === song) ?? '';
    this.level = 0.8 * (TRIM[id] ?? 1);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    // Dotted-eighth echo for leads
    const beat = 60 / song.bpm;
    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = beat * 0.75;
    this.echoFb = ctx.createGain();
    this.echoFb.gain.value = 0.35;
    this.echoWet = ctx.createGain();
    this.echoWet.gain.value = song.echo ?? 0;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 3200;
    this.echo.connect(tone).connect(this.echoFb).connect(this.echo);
    tone.connect(this.echoWet).connect(this.out);
    // Guitar fuzz
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * 6); }
    this.shaper.curve = curve;
    this.shaper.connect(this.out);
    this.bass = parseNotes(song.bass);
    this.lead = song.lead ? parseNotes(song.lead) : [];
    this.arp = song.arp ? parseNotes(song.arp) : [];
    this.drums = {
      kick: parseDrums(song.kick), snare: parseDrums(song.snare), clap: parseDrums(song.clap), hat: parseDrums(song.hat),
      ohat: parseDrums(song.ohat), shaker: parseDrums(song.shaker), cowbell: parseDrums(song.cowbell), crash: parseDrums(song.crash),
    };
  }

  start(): void {
    const t = this.ctx.currentTime;
    this.out.gain.setValueAtTime(0, t);
    this.out.gain.linearRampToValueAtTime(this.level, t + 0.15);
    this.nextT = t + 0.05;
    this.step = 0;
    this.timer = setInterval(() => this.pump(), 25);
    this.pump();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + 0.35);
    setTimeout(() => { this.out.disconnect(); this.shaper.disconnect(); this.echo.disconnect(); }, 1500);
  }

  /** Schedule `seconds` of the song right now (offline rendering / tests). */
  renderAhead(seconds: number): void {
    this.out.gain.value = this.level;
    this.nextT = this.ctx.currentTime + 0.02;
    this.pump(seconds);
  }

  /** Schedule every 16th that starts within the next ~120 ms. */
  private pump(ahead = 0.12): void {
    const s = this.song;
    const sixteenth = 60 / s.bpm / 4;
    while (this.nextT < this.ctx.currentTime + ahead) {
      const swing = this.step % 2 === 1 ? (s.swing ?? 0) * sixteenth * 2 : 0;
      this.playStep(this.step, this.nextT + swing, sixteenth);
      this.nextT += sixteenth;
      this.step++;
    }
  }

  private playStep(step: number, t: number, sx: number): void {
    const s = this.song;
    const bar = Math.floor(step / 16), i = step % 16;
    const hit = (name: string): number => {
      const bars = this.drums[name];
      if (!bars.length) return 0;
      const c = bars[bar % bars.length][i];
      return c === 'x' ? 1 : c === 'o' ? 0.5 : 0;
    };
    let v: number;
    if ((v = hit('kick'))) this.kick(t, v);
    if ((v = hit('snare'))) this.snare(t, v);
    if ((v = hit('clap'))) this.clap(t, v);
    if ((v = hit('hat'))) this.hat(t, 0.035, v * (i % 4 === 2 ? 1 : 0.7));
    if ((v = hit('ohat'))) this.hat(t, 0.2, v * 0.8);
    if ((v = hit('shaker'))) this.shakerHit(t, v * (i % 2 ? 0.6 : 1));
    if ((v = hit('cowbell'))) this.cowbell(t, v);
    if ((v = hit('crash'))) this.crash(t, v);

    const chord = s.chords[bar % s.chords.length].map((n) => s.root + 24 + n);
    const rhythm = s.chordRhythm ?? 'x...............';
    if (s.chordStyle === 'pad' || s.chordStyle === 'organ') {
      if (i === 0) this.pad(t, chord, sx * 16, s.chordStyle === 'organ');
    } else if (rhythm[i] === 'x') {
      if (s.chordStyle === 'stab') this.stab(t, chord, sx * 1.6);
      else if (s.chordStyle === 'strum') this.strum(t, chord, sx * 1.5);
      else if (s.chordStyle === 'piano') this.piano(t, chord, sx * 3);
      else if (s.chordStyle === 'power') this.power(t, chord, sx * 1.8);
    }
    const b = this.bass[step % this.bass.length];
    if (b) this.bassNote(t, mtof(s.root + b.n), b.len * sx);
    const l = this.lead.length ? this.lead[step % this.lead.length] : null;
    if (l) this.leadNote(t, mtof(s.root + 24 + 12 * (s.leadOct ?? 0) + l.n), l.len * sx);
    const a = this.arp.length ? this.arp[step % this.arp.length] : null;
    if (a) this.arpNote(t, mtof(s.root + 12 + a.n), sx * 0.9);
  }

  // ---------------- Voices ----------------

  private gainEnv(t: number, peak: number, attack: number, hold: number, release: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.setValueAtTime(Math.max(0.0002, peak), t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return g;
  }

  private osc(type: Wave, f: number, t: number, end: number, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start(t);
    o.stop(end + 0.05);
    return o;
  }

  private noiseSrc(t: number, dur: number): AudioBufferSourceNode {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    n.start(t, Math.random() * Math.max(0, this.noise.duration - dur - 0.1));
    n.stop(t + dur + 0.05);
    return n;
  }

  private filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  private kick(t: number, v: number): void {
    const o = this.osc('sine', 150, t, t + 0.4);
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(this.gainEnv(t, 0.9 * v, 0.003, 0.02, 0.28)).connect(this.out);
    const c = this.noiseSrc(t, 0.02);
    c.connect(this.filter('highpass', 3000)).connect(this.gainEnv(t, 0.12 * v, 0.001, 0, 0.015)).connect(this.out);
  }

  private snare(t: number, v: number): void {
    this.noiseSrc(t, 0.2).connect(this.filter('bandpass', 1900, 0.6)).connect(this.gainEnv(t, 0.38 * v, 0.002, 0, 0.17)).connect(this.out);
    const o = this.osc('triangle', 200, t, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    o.connect(this.gainEnv(t, 0.3 * v, 0.002, 0, 0.09)).connect(this.out);
  }

  private clap(t: number, v: number): void {
    for (let k = 0; k < 3; k++) this.noiseSrc(t + k * 0.011, 0.02).connect(this.filter('bandpass', 1300, 1.2)).connect(this.gainEnv(t + k * 0.011, 0.32 * v, 0.001, 0, 0.018)).connect(this.out);
    this.noiseSrc(t + 0.03, 0.18).connect(this.filter('bandpass', 1200, 1)).connect(this.gainEnv(t + 0.03, 0.25 * v, 0.002, 0, 0.14)).connect(this.out);
  }

  private hat(t: number, dur: number, v: number): void {
    this.noiseSrc(t, dur + 0.05).connect(this.filter('highpass', 7500)).connect(this.gainEnv(t, 0.13 * v, 0.001, 0, dur)).connect(this.out);
  }

  private shakerHit(t: number, v: number): void {
    this.noiseSrc(t, 0.07).connect(this.filter('bandpass', 5500, 1.5)).connect(this.gainEnv(t, 0.07 * v, 0.012, 0, 0.05)).connect(this.out);
  }

  private cowbell(t: number, v: number): void {
    const bp = this.filter('bandpass', 800, 3);
    for (const f of [540, 800]) this.osc('square', f, t, t + 0.3).connect(bp);
    bp.connect(this.gainEnv(t, 0.09 * v, 0.002, 0.01, 0.25)).connect(this.out);
  }

  private crash(t: number, v: number): void {
    this.noiseSrc(t, 1.6).connect(this.filter('highpass', 4500)).connect(this.gainEnv(t, 0.14 * v, 0.003, 0, 1.4)).connect(this.out);
  }

  private bassNote(t: number, f: number, len: number): void {
    const st = this.song.bassStyle;
    const end = t + len + 0.1;
    if (st === 'sub808') {
      const o = this.osc('sine', f, t, end + 0.3);
      o.frequency.setValueAtTime(f * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      const sat = this.ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.2); }
      sat.curve = curve;
      o.connect(sat).connect(this.gainEnv(t, 0.55, 0.004, len * 0.7, 0.35)).connect(this.out);
      return;
    }
    const type: Wave = st === 'square' ? 'square' : st === 'round' ? 'triangle' : 'sawtooth';
    const lp = this.filter('lowpass', st === 'slap' ? 2400 : st === 'round' ? 900 : 1500, st === 'slap' ? 4 : 2);
    lp.frequency.setValueAtTime(st === 'slap' ? 2600 : 1400, t);
    lp.frequency.exponentialRampToValueAtTime(st === 'round' ? 300 : 260, t + Math.min(0.25, len));
    const o = this.osc(type, f, t, end);
    o.connect(lp);
    if (st === 'round') this.osc('sine', f, t, end).connect(lp);
    lp.connect(this.gainEnv(t, st === 'square' ? 0.16 : st === 'round' ? 0.35 : 0.22, 0.004, Math.max(0, len - 0.06), 0.08)).connect(this.out);
  }

  private stab(t: number, notes: number[], len: number): void {
    const lp = this.filter('lowpass', 2600, 1.5);
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + len);
    for (const n of notes) for (const dt of [-8, 8]) this.osc(this.song.chordWave ?? 'sawtooth', mtof(n), t, t + len + 0.1, dt).connect(lp);
    lp.connect(this.gainEnv(t, (this.song.chordVol ?? 0.04) / Math.sqrt(notes.length), 0.004, len * 0.4, len * 0.6)).connect(this.out);
  }

  private pad(t: number, notes: number[], len: number, organ: boolean): void {
    const lp = this.filter('lowpass', organ ? 2500 : 1800, 0.7);
    for (const n of notes) {
      this.osc(this.song.chordWave ?? 'sawtooth', mtof(n), t, t + len + 0.3, -6).connect(lp);
      this.osc(this.song.chordWave ?? 'sawtooth', mtof(n), t, t + len + 0.3, 6).connect(lp);
    }
    const g = this.gainEnv(t, (this.song.chordVol ?? 0.04) / Math.sqrt(notes.length), organ ? 0.01 : 0.25, len - (organ ? 0.15 : 0.45), 0.25);
    lp.connect(g).connect(this.out);
  }

  /** Ukulele / guitar strum: each string a hair later than the last. */
  private strum(t: number, notes: number[], len: number): void {
    notes.forEach((n, k) => {
      const tt = t + k * 0.014;
      const lp = this.filter('lowpass', 3000, 1);
      this.osc(this.song.chordWave ?? 'triangle', mtof(n), tt, tt + len + 0.2).connect(lp);
      this.osc('sine', mtof(n) * 2, tt, tt + len + 0.2).connect(lp);
      lp.connect(this.gainEnv(tt, (this.song.chordVol ?? 0.04) / Math.sqrt(notes.length) * 1.6, 0.002, 0, len + 0.15)).connect(this.out);
    });
  }

  /** Electric piano: sine + a bell-ish overtone, quick decay. */
  private piano(t: number, notes: number[], len: number): void {
    for (const n of notes) {
      const f = mtof(n);
      const g = this.gainEnv(t, (this.song.chordVol ?? 0.05) / Math.sqrt(notes.length) * 1.4, 0.003, 0, len + 0.3);
      this.osc('sine', f, t, t + len + 0.4).connect(g);
      const o2 = this.osc('sine', f * 3, t, t + 0.3);
      o2.connect(this.gainEnv(t, (this.song.chordVol ?? 0.05) * 0.25, 0.002, 0, 0.2)).connect(this.out);
      g.connect(this.out);
    }
  }

  /** Distorted power chord through the fuzz. */
  private power(t: number, notes: number[], len: number): void {
    const g = this.gainEnv(t, 0.12, 0.003, len * 0.6, len * 0.5);
    for (const n of notes) for (const dt of [-10, 10]) this.osc('sawtooth', mtof(n - 12), t, t + len + 0.2, dt).connect(g);
    const lp = this.filter('lowpass', 2800, 0.8);
    g.connect(lp).connect(this.shaper);
  }

  private leadNote(t: number, f: number, len: number): void {
    const type = this.song.leadWave ?? 'square';
    const o = this.osc(type, f, t, t + len + 0.2);
    // A touch of vibrato on longer notes
    if (len > 0.25) {
      const lfo = this.osc('sine', 5.5, t, t + len + 0.2);
      const depth = this.ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(0.4, len));
      lfo.connect(depth).connect(o.frequency);
    }
    const lp = this.filter('lowpass', type === 'sine' ? 6000 : 3600, 1);
    const g = this.gainEnv(t, this.song.leadVol ?? 0.05, 0.008, Math.max(0, len - 0.05), 0.08);
    o.connect(lp).connect(g);
    g.connect(this.out);
    g.connect(this.echo);
  }

  private arpNote(t: number, f: number, len: number): void {
    const o = this.osc(this.song.arpWave ?? 'square', f, t, t + len + 0.1);
    const lp = this.filter('lowpass', 2600, 2);
    o.connect(lp).connect(this.gainEnv(t, 0.035, 0.002, 0, len)).connect(this.out);
  }
}
