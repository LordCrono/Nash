// NASH Beats — beat/loop engine (Front F5, NASH90s objective 10).
// Pure JavaScript, zero dependencies, no network, no paid APIs.
// A pattern is a 16-step (or N-step) grid of per-instrument velocities
// (0 = silent, >0 = hit with that velocity). Generation is deterministic:
// the same parameters + seed always produce the same pattern.
//
// This module only computes patterns and schedules. It never touches the
// DOM or an AudioContext; see renderer.js for playback.

export const BEATS_VERSION = 1;

export const INSTRUMENTS = ["kick", "snare", "clap", "hihat", "openhat"];

export const STYLES = ["trap", "boom-bap", "house", "minimal"];

export const DEFAULT_BPM = 120;
export const DEFAULT_STEPS = 16;
export const MIN_BPM = 40;
export const MAX_BPM = 240;
export const MIN_STEPS = 4;
export const MAX_STEPS = 64;
export const MAX_SWING = 0.75;

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32). Same seed -> same stream, every time.
// ---------------------------------------------------------------------------
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Tempo / timing math
// ---------------------------------------------------------------------------
export function stepDurationSeconds(bpm) {
  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) {
    throw new RangeError(`bpm must be between ${MIN_BPM} and ${MAX_BPM}`);
  }
  return 60 / bpm / 4; // one 16th-note step
}

export function swingOffsetSeconds(step, stepDuration, swing) {
  // Swing delays the off-beat 16ths (odd steps) by swing * one step.
  if (step % 2 === 0) return 0;
  return swing * stepDuration;
}

export function barDurationSeconds(bpm, steps) {
  return stepDurationSeconds(bpm) * steps;
}

// ---------------------------------------------------------------------------
// Parameter validation / normalization
// ---------------------------------------------------------------------------
export function normalizeParams(input = {}) {
  const bpm = input.bpm === undefined ? DEFAULT_BPM : input.bpm;
  const steps = input.steps === undefined ? DEFAULT_STEPS : input.steps;
  const swing = input.swing === undefined ? 0 : input.swing;
  const style = input.style === undefined ? "trap" : input.style;
  const seed = input.seed === undefined ? 1 : input.seed;
  const bars = input.bars === undefined ? 1 : input.bars;

  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) {
    throw new RangeError(`bpm must be between ${MIN_BPM} and ${MAX_BPM}`);
  }
  if (!Number.isInteger(steps) || steps < MIN_STEPS || steps > MAX_STEPS || steps % 4 !== 0) {
    throw new RangeError(`steps must be a multiple of 4 between ${MIN_STEPS} and ${MAX_STEPS}`);
  }
  if (!Number.isFinite(swing) || swing < 0 || swing > MAX_SWING) {
    throw new RangeError(`swing must be between 0 and ${MAX_SWING}`);
  }
  if (!STYLES.includes(style)) {
    throw new RangeError(`style must be one of: ${STYLES.join(", ")}`);
  }
  if (!Number.isInteger(seed)) {
    throw new TypeError("seed must be an integer");
  }
  if (!Number.isInteger(bars) || bars < 1 || bars > 8) {
    throw new RangeError("bars must be an integer between 1 and 8");
  }
  return { bpm, steps, swing, style, seed, bars };
}

function emptyTracks(steps) {
  const tracks = {};
  for (const instrument of INSTRUMENTS) tracks[instrument] = new Array(steps).fill(0);
  return tracks;
}

// Base (style-defining) hits: [step, velocity]. Everything else the seed
// decides, so a style is recognizable but no two seeds sound identical.
const STYLE_BASE = {
  // Trap: rolling hats, snare on 3rds of the bar, syncopated kicks.
  trap: {
    kick: [[0, 1], [7, 0.9], [10, 1]],
    snare: [[4, 1], [12, 1]],
    clap: [],
    hihat: [[0, 0.7], [1, 0.55], [2, 0.7], [3, 0.55], [4, 0.7], [5, 0.55], [6, 0.7], [7, 0.55], [8, 0.7], [9, 0.55], [10, 0.7], [11, 0.55], [12, 0.7], [13, 0.55], [14, 0.7], [15, 0.55]],
    openhat: [[14, 0.8]],
  },
  // Boom-bap: swung-feeling kicks, snare on 2 and 4, 8th-note hats.
  "boom-bap": {
    kick: [[0, 1], [7, 0.9], [10, 0.95]],
    snare: [[4, 1], [12, 1]],
    clap: [],
    hihat: [[0, 0.75], [2, 0.6], [4, 0.75], [6, 0.6], [8, 0.75], [10, 0.6], [12, 0.75], [14, 0.6]],
    openhat: [],
  },
  // House: four-on-the-floor kick, clap on 2 and 4, off-beat hats.
  house: {
    kick: [[0, 1], [4, 1], [8, 1], [12, 1]],
    snare: [],
    clap: [[4, 1], [12, 1]],
    hihat: [[2, 0.7], [6, 0.7], [10, 0.7], [14, 0.7]],
    openhat: [[2, 0.5], [6, 0.5], [10, 0.5], [14, 0.5]],
  },
  // Minimal: sparse kick/snare, few hats.
  minimal: {
    kick: [[0, 1], [8, 0.9]],
    snare: [[12, 0.9]],
    clap: [],
    hihat: [[4, 0.6], [12, 0.6]],
    openhat: [],
  },
};

// Seeded variation: each style may add ghost hits on these candidate steps.
// A candidate fires when rng() < probability; velocity is 0.4–0.7.
const STYLE_VARIATION = {
  trap: {
    kick: [[3, 0.25], [11, 0.3], [13, 0.2]],
    snare: [[15, 0.15]],
    hihat: [],
    openhat: [[6, 0.2]],
    clap: [],
  },
  "boom-bap": {
    kick: [[3, 0.2], [11, 0.25]],
    snare: [[15, 0.15]],
    hihat: [[1, 0.25], [3, 0.25], [5, 0.25], [7, 0.25], [9, 0.25], [11, 0.25], [13, 0.25], [15, 0.25]],
    openhat: [[14, 0.25]],
    clap: [],
  },
  house: {
    kick: [],
    snare: [],
    clap: [],
    hihat: [[0, 0.3], [4, 0.3], [8, 0.3], [12, 0.3]],
    openhat: [],
  },
  minimal: {
    kick: [[10, 0.2]],
    snare: [],
    hihat: [[0, 0.3], [8, 0.3]],
    openhat: [[14, 0.2]],
    clap: [],
  },
};

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------
export function generatePattern(input = {}) {
  const { bpm, steps, swing, style, seed, bars } = normalizeParams(input);
  const rng = createRng(seed);
  const tracks = emptyTracks(steps);
  const base = STYLE_BASE[style];
  const variation = STYLE_VARIATION[style];

  for (const instrument of INSTRUMENTS) {
    for (const [step, velocity] of base[instrument] || []) {
      if (step < steps) tracks[instrument][step] = velocity;
    }
    for (const [step, probability] of variation[instrument] || []) {
      if (step < steps && rng() < probability) {
        tracks[instrument][step] = 0.4 + rng() * 0.3;
      }
    }
  }

  return { version: BEATS_VERSION, bpm, steps, swing, style, seed, bars, tracks };
}

export function emptyPattern(input = {}) {
  const { bpm, steps, swing, style, seed, bars } = normalizeParams(input);
  return { version: BEATS_VERSION, bpm, steps, swing, style, seed, bars, tracks: emptyTracks(steps) };
}

// ---------------------------------------------------------------------------
// Scheduling — turns a pattern into a flat, time-ordered event list.
// time is in seconds from startTime. Swing shifts odd steps later.
// ---------------------------------------------------------------------------
export function schedulePattern(pattern, options = {}) {
  validatePattern(pattern);
  const startTime = options.startTime === undefined ? 0 : options.startTime;
  if (!Number.isFinite(startTime) || startTime < 0) {
    throw new RangeError("startTime must be a finite number >= 0");
  }
  const stepDur = stepDurationSeconds(pattern.bpm);
  const events = [];
  for (let bar = 0; bar < pattern.bars; bar += 1) {
    const barOffset = bar * stepDur * pattern.steps;
    for (let step = 0; step < pattern.steps; step += 1) {
      const time = startTime + barOffset + step * stepDur + swingOffsetSeconds(step, stepDur, pattern.swing);
      for (const instrument of INSTRUMENTS) {
        const velocity = pattern.tracks[instrument][step];
        if (velocity > 0) {
          events.push({ bar, step, instrument, velocity, time });
        }
      }
    }
  }
  // Stable sort by time, then by step, then by instrument order.
  events.sort((a, b) => a.time - b.time || a.step - b.step || INSTRUMENTS.indexOf(a.instrument) - INSTRUMENTS.indexOf(b.instrument));
  return events;
}

export function patternDurationSeconds(pattern) {
  validatePattern(pattern);
  return barDurationSeconds(pattern.bpm, pattern.steps) * pattern.bars;
}

// ---------------------------------------------------------------------------
// JSON export / import (round-trip safe, validated on import)
// ---------------------------------------------------------------------------
export function patternToJSON(pattern) {
  validatePattern(pattern);
  return JSON.stringify(pattern);
}

export function patternFromJSON(json) {
  let parsed;
  try {
    parsed = typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    throw new TypeError("invalid beat pattern JSON");
  }
  return validatePattern(parsed);
}

export function validatePattern(pattern) {
  if (!pattern || typeof pattern !== "object" || Array.isArray(pattern)) {
    throw new TypeError("pattern must be an object");
  }
  if (pattern.version !== BEATS_VERSION) {
    throw new RangeError(`unsupported beat pattern version: ${pattern.version}`);
  }
  const { bpm, steps, swing, style, seed, bars } = normalizeParams(pattern);
  if (!pattern.tracks || typeof pattern.tracks !== "object") {
    throw new TypeError("pattern.tracks is required");
  }
  for (const instrument of INSTRUMENTS) {
    const track = pattern.tracks[instrument];
    if (!Array.isArray(track) || track.length !== steps) {
      throw new TypeError(`pattern.tracks.${instrument} must be an array of ${steps} velocities`);
    }
    for (const velocity of track) {
      if (!Number.isFinite(velocity) || velocity < 0 || velocity > 1) {
        throw new RangeError(`pattern.tracks.${instrument} velocities must be between 0 and 1`);
      }
    }
  }
  return { version: BEATS_VERSION, bpm, steps, swing, style, seed, bars, tracks: pattern.tracks };
}
