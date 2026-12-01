// Sounds made in code (no recordings): background music and the animals' calls.
//
// Music: a calm loop scheduled on the Web Audio clock (look-ahead scheduler). A plucked
// arpeggio (triangle wave, fast decay), a soft sine bass and a little glockenspiel melody over
// C - Am - F - G. It goes through its own gain node, so M (mute) and jingles can turn it down.
//
// Animal calls: each call is computed sample by sample into an AudioBuffer once at start-up
// (pitch glides, vibrato, a few harmonics shaped like a vowel, noise for breath), then played
// like any other placed sound effect (sound.js), so it gets quieter with distance and pans.

const TAU = Math.PI * 2;

// ------------------------------------------------------------ music
export class Music {
  static BPM = 92;
  static VOLUME = 0.11;          // master gain of the music (effects are around 0.3 - 0.7)
  static DUCK = 0.25;            // music level while a jingle plays
  static LOOKAHEAD = 0.25;       // s scheduled ahead
  // one bar each, 4 beats; [root midi, chord tones as semitones above the root]
  static CHORDS = [[48, [0, 4, 7]], [45, [0, 3, 7]], [41, [0, 4, 7]], [43, [0, 4, 7]]];
  // glockenspiel melody, 8 bars x 8 eighths (midi, 0 = rest), C major pentatonic
  static MELODY = [
    76, 0, 79, 0, 81, 79, 76, 0,   72, 0, 76, 0, 74, 0, 0, 0,
    69, 0, 72, 0, 74, 72, 69, 0,   67, 0, 71, 0, 74, 0, 0, 0,
    76, 0, 79, 0, 84, 0, 81, 79,   76, 0, 74, 0, 72, 0, 0, 0,
    72, 0, 74, 76, 0, 74, 72, 0,   71, 0, 74, 0, 79, 0, 0, 0,
  ];

  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(ctx.destination);
    this.step = 0;               // eighth notes since the start
    this.nextTime = 0;
    this.timer = null;
    this.level = 1;              // 1 = normal, Music.DUCK while ducked, 0 when muted
  }
  start() {
    if (this.timer) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 50);
    this.setLevel(this.level);
  }
  setLevel(level, fade = 0.4) {
    this.level = level;
    const g = this.out.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Music.VOLUME * level, t + fade);
  }
  // a jingle is playing: turn the music down for `seconds`, then back up
  duck(seconds = 2.5) {
    if (this.level === 0) return;
    this.setLevel(Music.DUCK, 0.15);
    clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => { if (this.level !== 0) this.setLevel(1, 1.0); }, seconds * 1000);
  }
  schedule() {
    const eighth = 60 / Music.BPM / 2;
    while (this.nextTime < this.ctx.currentTime + Music.LOOKAHEAD) {
      const s = this.step, t = this.nextTime;
      const [root, chord] = Music.CHORDS[Math.floor(s / 8) % Music.CHORDS.length];
      // arpeggio: root, 5th, octave, 3rd ... over one octave above the bass
      const arp = [0, chord[2], 12, chord[1], chord[2], 12, chord[1] + 12, chord[2]][s % 8];
      this.pluck(midiHz(root + 12 + arp), t, 0.9, 0.16);
      if (s % 4 === 0) this.bass(midiHz(root), t, eighth * 3.5);
      const m = Music.MELODY[s % Music.MELODY.length];
      if (m) this.bell(midiHz(m), t, 0.07);
      this.step++;
      this.nextTime += eighth;
    }
  }
  pluck(f, t, len, gain) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + len + 0.05);
  }
  bass(f, t, len) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + len + 0.05);
  }
  bell(f, t, gain) {             // two sines a fifth-ish apart: a soft glockenspiel
    for (const [k, a] of [[1, 1], [2.76, 0.35]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = f * k;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain * a, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.2 / k);
      o.connect(g).connect(this.out);
      o.start(t); o.stop(t + 1.3);
    }
  }
}
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// ------------------------------------------------------------ animal calls
// A voice: pitch f(t) in Hz, loudness a(t) in 0..1, harmonic weights, optional noise.
// Phase is accumulated sample by sample so pitch glides stay smooth.
function voice(ctx, seconds, { pitch, amp, harmonics = [1], noise = 0, seed = 1 }) {
  const rate = ctx.sampleRate, n = Math.ceil(seconds * rate);
  const buf = ctx.createBuffer(1, n, rate), d = buf.getChannelData(0);
  let phase = 0, s = seed >>> 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    phase += TAU * pitch(t) / rate;
    let v = 0;
    for (let k = 0; k < harmonics.length; k++) v += harmonics[k] * Math.sin((k + 1) * phase);
    s = (s * 1664525 + 1013904223) >>> 0;
    v += noise * ((s / 4294967296) * 2 - 1);
    d[i] = v * amp(t);
    peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak > 0) for (let i = 0; i < n; i++) d[i] *= 0.7 / peak;   // same loudness for every call
  return buf;
}
// envelope: quick rise, hold, fall over [start, end] (s); 0 outside
const env = (t, start, end, rise = 0.01, fall = 0.05) =>
  t < start || t > end ? 0 : Math.min(1, (t - start) / rise, (end - t) / fall);
// several short notes: [start, end] pairs
const notes = (t, list, rise, fall) => list.reduce((a, [s0, s1]) => a + env(t, s0, s1, rise, fall), 0);

export function makeAnimalCalls(ctx) {
  return {
    // chick: two high "peep"s rising in pitch
    chick: [voice(ctx, 0.36, {
      pitch: (t) => (t < 0.18 ? 3000 + 9000 * (t % 0.18) : 3200 + 9000 * ((t - 0.2) % 0.18)),
      amp: (t) => notes(t, [[0, 0.11], [0.2, 0.32]], 0.01, 0.04), harmonics: [1, 0.15] })],
    // bunny: tiny soft nose squeaks
    bunny: [voice(ctx, 0.4, {
      pitch: (t) => 1900 + 400 * Math.sin(TAU * 30 * t),
      amp: (t) => 0.6 * notes(t, [[0, 0.06], [0.13, 0.19], [0.27, 0.34]], 0.008, 0.03), harmonics: [1, 0.2], noise: 0.05 })],
    // cat: "mi-aow", pitch up then down, vowel from bright to round
    cat: [voice(ctx, 0.75, {
      pitch: (t) => 480 + 320 * Math.sin(Math.PI * Math.min(1, t / 0.7)) - 60 * t,
      amp: (t) => env(t, 0, 0.72, 0.06, 0.25),
      harmonics: [1, 0.8, 0.55, 0.35, 0.2, 0.12], noise: 0.02 })],
    // parrot: a short bright squawk with a fast wobble
    parrot: [voice(ctx, 0.42, {
      pitch: (t) => 950 + 180 * Math.sin(TAU * 24 * t) - 300 * t,
      amp: (t) => notes(t, [[0, 0.16], [0.22, 0.4]], 0.01, 0.06),
      harmonics: [1, 0.9, 0.7, 0.5, 0.35, 0.2], noise: 0.12, seed: 7 })],
    // pig: two low nasal "oink" grunts
    pig: [voice(ctx, 0.5, {
      pitch: (t) => 150 + 60 * Math.sin(Math.PI * ((t % 0.25) / 0.2)),
      amp: (t) => notes(t, [[0, 0.17], [0.26, 0.45]], 0.015, 0.06),
      harmonics: [0.5, 1, 0.9, 0.7, 0.5, 0.3, 0.2], noise: 0.18, seed: 3 })],
    // fox: two quick high yips falling in pitch
    fox: [voice(ctx, 0.42, {
      pitch: (t) => 1150 - 2200 * (t % 0.2),
      amp: (t) => notes(t, [[0, 0.11], [0.2, 0.32]], 0.005, 0.05),
      harmonics: [1, 0.6, 0.3, 0.15], noise: 0.08, seed: 5 })],
    // deer: a gentle bleat with vibrato
    deer: [voice(ctx, 0.6, {
      pitch: (t) => 340 + 25 * Math.sin(TAU * 9 * t) + 40 * Math.sin(Math.PI * t / 0.6),
      amp: (t) => env(t, 0, 0.58, 0.05, 0.2),
      harmonics: [1, 0.7, 0.45, 0.3, 0.15], noise: 0.04 })],
    // panda: a low soft bleat-like "mmeh"
    panda: [voice(ctx, 0.55, {
      pitch: (t) => 230 + 18 * Math.sin(TAU * 7 * t) + 30 * Math.sin(Math.PI * t / 0.55),
      amp: (t) => env(t, 0, 0.53, 0.06, 0.2),
      harmonics: [1, 0.6, 0.35, 0.2, 0.1], noise: 0.05 })],
  };
}
