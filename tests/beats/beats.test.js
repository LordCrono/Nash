import test from "node:test";
import assert from "node:assert/strict";
import {
  BEATS_VERSION,
  INSTRUMENTS,
  STYLES,
  generatePattern,
  emptyPattern,
  schedulePattern,
  patternDurationSeconds,
  stepDurationSeconds,
  swingOffsetSeconds,
  patternToJSON,
  patternFromJSON,
  validatePattern,
  normalizeParams,
  renderPatternSamples,
  renderPatternWav,
  encodeWav,
  bufferStats,
  createHitNodes,
  schedulePatternAudio,
  SYNTH,
} from "../../src/beats/index.js";

// ---------------------------------------------------------------------------
// Tempo / swing math
// ---------------------------------------------------------------------------
test("beats: step duration is one 16th note (60/bpm/4)", () => {
  assert.equal(stepDurationSeconds(120), 0.125);
  assert.equal(stepDurationSeconds(60), 0.25);
  assert.equal(stepDurationSeconds(140), 60 / 140 / 4);
  assert.throws(() => stepDurationSeconds(20), RangeError);
  assert.throws(() => stepDurationSeconds(300), RangeError);
});

test("beats: swing delays only odd steps, by swing * step duration", () => {
  const stepDur = stepDurationSeconds(120); // 0.125
  assert.equal(swingOffsetSeconds(0, stepDur, 0.5), 0);
  assert.equal(swingOffsetSeconds(2, stepDur, 0.5), 0);
  assert.equal(swingOffsetSeconds(1, stepDur, 0.5), 0.0625);
  assert.equal(swingOffsetSeconds(3, stepDur, 0.6), 0.075);
  assert.equal(swingOffsetSeconds(15, stepDur, 0), 0);
});

test("beats: pattern duration = steps * step duration * bars", () => {
  const pattern = generatePattern({ bpm: 120, steps: 16, bars: 1 });
  assert.equal(patternDurationSeconds(pattern), 2);
  const twoBars = generatePattern({ bpm: 120, steps: 16, bars: 2 });
  assert.equal(patternDurationSeconds(twoBars), 4);
  const fast = generatePattern({ bpm: 60, steps: 16, bars: 1 });
  assert.equal(patternDurationSeconds(fast), 4);
});

// ---------------------------------------------------------------------------
// Generation: determinism, styles, validation
// ---------------------------------------------------------------------------
test("beats: generation is deterministic for the same seed", () => {
  const a = generatePattern({ bpm: 128, style: "trap", seed: 42, swing: 0.2 });
  const b = generatePattern({ bpm: 128, style: "trap", seed: 42, swing: 0.2 });
  assert.deepEqual(a, b);
});

test("beats: different seeds produce different patterns", () => {
  const a = generatePattern({ style: "trap", seed: 1 });
  const b = generatePattern({ style: "trap", seed: 2 });
  assert.notDeepEqual(a.tracks, b.tracks);
});

test("beats: every style produces a non-empty, valid pattern", () => {
  for (const style of STYLES) {
    const pattern = generatePattern({ style, seed: 7 });
    validatePattern(pattern);
    const hits = INSTRUMENTS.reduce((n, inst) => n + pattern.tracks[inst].filter((v) => v > 0).length, 0);
    assert.ok(hits > 0, `${style} must have at least one hit`);
    assert.equal(pattern.version, BEATS_VERSION);
  }
});

test("beats: trap has snare on steps 4 and 12 and kick on step 0", () => {
  const pattern = generatePattern({ style: "trap", seed: 1 });
  assert.equal(pattern.tracks.snare[4], 1);
  assert.equal(pattern.tracks.snare[12], 1);
  assert.equal(pattern.tracks.kick[0], 1);
});

test("beats: house has four-on-the-floor kick and clap on 4 and 12", () => {
  const pattern = generatePattern({ style: "house", seed: 1 });
  for (const step of [0, 4, 8, 12]) assert.equal(pattern.tracks.kick[step], 1);
  assert.equal(pattern.tracks.clap[4], 1);
  assert.equal(pattern.tracks.clap[12], 1);
});

test("beats: invalid parameters are rejected", () => {
  assert.throws(() => normalizeParams({ bpm: 10 }), RangeError);
  assert.throws(() => normalizeParams({ steps: 15 }), RangeError);
  assert.throws(() => normalizeParams({ swing: 0.9 }), RangeError);
  assert.throws(() => normalizeParams({ style: "polka" }), RangeError);
  assert.throws(() => normalizeParams({ seed: 1.5 }), TypeError);
  assert.throws(() => generatePattern({ bpm: 120, steps: 7 }), RangeError);
});

test("beats: emptyPattern has no hits but is valid", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  validatePattern(pattern);
  assert.deepEqual(schedulePattern(pattern), []);
});

// ---------------------------------------------------------------------------
// Scheduling: exact step/instrument/time schedule
// ---------------------------------------------------------------------------
test("beats: schedule of a hand-built pattern has exact times (bpm 120, no swing)", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  pattern.tracks.kick[0] = 1;
  pattern.tracks.kick[8] = 0.9;
  pattern.tracks.snare[4] = 1;
  pattern.tracks.hihat[2] = 0.5;
  const events = schedulePattern(pattern);
  assert.deepEqual(events, [
    { bar: 0, step: 0, instrument: "kick", velocity: 1, time: 0 },
    { bar: 0, step: 2, instrument: "hihat", velocity: 0.5, time: 0.25 },
    { bar: 0, step: 4, instrument: "snare", velocity: 1, time: 0.5 },
    { bar: 0, step: 8, instrument: "kick", velocity: 0.9, time: 1 },
  ]);
});

test("beats: swing shifts odd-step events later and keeps even steps fixed", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16, swing: 0.5 });
  pattern.tracks.hihat[0] = 1;
  pattern.tracks.hihat[1] = 1;
  pattern.tracks.hihat[2] = 1;
  pattern.tracks.hihat[3] = 1;
  const events = schedulePattern(pattern);
  assert.deepEqual(events.map((e) => e.time), [0, 0.1875, 0.25, 0.4375]);
});

test("beats: schedule repeats per bar with the bar offset", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16, bars: 2 });
  pattern.tracks.kick[0] = 1;
  const events = schedulePattern(pattern);
  assert.equal(events.length, 2);
  assert.equal(events[0].time, 0);
  assert.equal(events[0].bar, 0);
  assert.equal(events[1].time, 2);
  assert.equal(events[1].bar, 1);
});

test("beats: schedule honors startTime", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  pattern.tracks.kick[0] = 1;
  const events = schedulePattern(pattern, { startTime: 5 });
  assert.equal(events[0].time, 5);
});

// ---------------------------------------------------------------------------
// JSON export / import
// ---------------------------------------------------------------------------
test("beats: JSON round-trip preserves the pattern exactly", () => {
  const pattern = generatePattern({ bpm: 140, style: "boom-bap", seed: 99, swing: 0.3, bars: 2 });
  const restored = patternFromJSON(patternToJSON(pattern));
  assert.deepEqual(restored, pattern);
});

test("beats: invalid JSON and invalid patterns are rejected on import", () => {
  assert.throws(() => patternFromJSON("not json"), TypeError);
  assert.throws(() => patternFromJSON(JSON.stringify({ version: 999 })), RangeError);
  const pattern = generatePattern({ seed: 1 });
  const bad = JSON.parse(patternToJSON(pattern));
  bad.tracks.kick[0] = 2;
  assert.throws(() => patternFromJSON(bad), RangeError);
  const short = JSON.parse(patternToJSON(pattern));
  short.tracks.snare = short.tracks.snare.slice(0, 8);
  assert.throws(() => patternFromJSON(short), TypeError);
});

// ---------------------------------------------------------------------------
// Offline render: real computed audio, deterministic
// ---------------------------------------------------------------------------
test("beats: offline render has the expected duration and is non-silent", () => {
  const pattern = generatePattern({ bpm: 120, steps: 16, seed: 3, style: "trap" });
  const rendered = renderPatternSamples(pattern, { sampleRate: 44100 });
  assert.equal(rendered.samples.length, 2 * 44100);
  assert.equal(rendered.duration, 2);
  const stats = bufferStats(rendered.samples);
  assert.ok(stats.peak > 0.1, `peak ${stats.peak} should be clearly audible`);
  assert.ok(stats.peak <= 1, "peak must stay inside [-1, 1]");
  assert.ok(stats.rms > 0.01, `rms ${stats.rms} should be non-trivial`);
  assert.ok(stats.nonSilentSamples > 10000, "most of the bar should contain sound");
  assert.equal(rendered.events, schedulePattern(pattern).length);
});

test("beats: offline render is deterministic (identical samples, same seed)", () => {
  const pattern = generatePattern({ bpm: 120, style: "house", seed: 5 });
  const a = renderPatternSamples(pattern, { sampleRate: 22050 });
  const b = renderPatternSamples(pattern, { sampleRate: 22050 });
  assert.deepEqual(a.samples, b.samples);
});

test("beats: offline render of an empty pattern is silent", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  const rendered = renderPatternSamples(pattern, { sampleRate: 8000 });
  const stats = bufferStats(rendered.samples);
  assert.equal(stats.peak, 0);
  assert.equal(stats.nonSilentSamples, 0);
});

test("beats: a kick hit produces sound at the start of the buffer", () => {
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  pattern.tracks.kick[0] = 1;
  const rendered = renderPatternSamples(pattern, { sampleRate: 44100 });
  // First 0.2 s must contain the kick; the last 0.5 s must be silent.
  const first = bufferStats(rendered.samples.slice(0, 8820));
  const last = bufferStats(rendered.samples.slice(-22050));
  assert.ok(first.peak > 0.5, "kick must be loud at the start");
  assert.equal(last.peak, 0, "tail after the hit must be silent");
});

test("beats: WAV encoding has a valid RIFF header and the right data size", () => {
  const pattern = generatePattern({ bpm: 120, style: "trap", seed: 11 });
  const { wav, sampleRate, duration, nonSilentSamples } = renderPatternWav(pattern, { sampleRate: 44100 });
  const text = (offset, length) => String.fromCharCode(...wav.slice(offset, offset + length));
  assert.equal(text(0, 4), "RIFF");
  assert.equal(text(8, 4), "WAVE");
  assert.equal(text(12, 4), "fmt ");
  assert.equal(text(36, 4), "data");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint32(24, true), 44100); // sample rate
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(view.getUint32(40, true), duration * sampleRate * 2);
  assert.equal(wav.length, 44 + duration * sampleRate * 2);
  assert.ok(nonSilentSamples > 10000);
  // WAV bytes are deterministic for the same pattern.
  const again = renderPatternWav(pattern, { sampleRate: 44100 });
  assert.deepEqual(again.wav, wav);
});

test("beats: encodeWav rejects bad input", () => {
  assert.throws(() => encodeWav([0, 1], 44100), TypeError);
  assert.throws(() => renderPatternSamples(generatePattern({}), { sampleRate: 100 }), RangeError);
});

// ---------------------------------------------------------------------------
// Web Audio graph: asserted against a fake AudioContext in Node
// ---------------------------------------------------------------------------
function createFakeAudioContext() {
  const calls = [];
  const makeParam = (initial) => ({
    value: initial,
    setValueAtTime: (v, t) => calls.push(["param.setValueAtTime", v, t]),
    exponentialRampToValueAtTime: (v, t) => calls.push(["param.exponentialRampToValueAtTime", v, t]),
    linearRampToValueAtTime: (v, t) => calls.push(["param.linearRampToValueAtTime", v, t]),
  });
  const makeNode = (kind) => {
    const node = {
      kind,
      connect: (target) => calls.push([`${kind}.connect`, target?.kind || "destination"]),
      frequency: makeParam(440),
      gain: makeParam(1),
      type: "",
      buffer: null,
      start: (t) => calls.push([`${kind}.start`, t]),
      stop: (t) => calls.push([`${kind}.stop`, t]),
    };
    if (kind === "gain") node.gain = makeParam(1);
    return node;
  };
  const ctx = {
    currentTime: 10,
    sampleRate: 44100,
    destination: { kind: "destination" },
    createOscillator: () => makeNode("oscillator"),
    createGain: () => makeNode("gain"),
    createBufferSource: () => makeNode("buffersource"),
    createBiquadFilter: () => makeNode("biquadfilter"),
    createBuffer: (channels, length, rate) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    }),
    _calls: calls,
  };
  return ctx;
}

test("beats: kick hit builds a sine oscillator with a pitch drop and gain envelope", () => {
  const ctx = createFakeAudioContext();
  const sources = createHitNodes(ctx, "kick", 10, 1, ctx.destination);
  assert.equal(sources.length, 1);
  const calls = ctx._calls;
  assert.ok(calls.some((c) => c[0] === "param.setValueAtTime" && c[1] === SYNTH.kick.freqStart && c[2] === 10));
  assert.ok(calls.some((c) => c[0] === "param.exponentialRampToValueAtTime" && c[1] === SYNTH.kick.freqEnd));
  assert.ok(calls.some((c) => c[0] === "oscillator.start" && c[1] === 10));
  assert.ok(calls.some((c) => c[0] === "oscillator.stop" && c[1] > 10));
});

test("beats: snare hit builds a noise source plus a body oscillator", () => {
  const ctx = createFakeAudioContext();
  const sources = createHitNodes(ctx, "snare", 10.5, 0.8, ctx.destination);
  assert.equal(sources.length, 2);
  assert.ok(ctx._calls.some((c) => c[0] === "buffersource.start" && c[1] === 10.5));
  assert.ok(ctx._calls.some((c) => c[0] === "oscillator.start" && c[1] === 10.5));
});

test("beats: clap hit builds three bursts, hats build one filtered noise source", () => {
  const ctx = createFakeAudioContext();
  assert.equal(createHitNodes(ctx, "clap", 11, 1, ctx.destination).length, 3);
  const ctx2 = createFakeAudioContext();
  assert.equal(createHitNodes(ctx2, "hihat", 11, 1, ctx2.destination).length, 1);
  assert.equal(createHitNodes(ctx2, "openhat", 11, 1, ctx2.destination).length, 1);
  assert.throws(() => createHitNodes(ctx2, "cowbell", 11, 1, ctx2.destination), RangeError);
  assert.throws(() => createHitNodes(ctx2, "kick", 11, 0, ctx2.destination), RangeError);
  assert.throws(() => createHitNodes(null, "kick", 11, 1), TypeError);
});

test("beats: scheduling a pattern builds the full node graph at the right times", () => {
  const ctx = createFakeAudioContext();
  const pattern = emptyPattern({ bpm: 120, steps: 16 });
  pattern.tracks.kick[0] = 1;
  pattern.tracks.snare[4] = 1;
  pattern.tracks.hihat[2] = 0.5;
  const result = schedulePatternAudio(ctx, pattern);
  assert.equal(result.events.length, 3);
  // kick(1 node) + snare(2 nodes) + hihat(1 node) = 4 source nodes.
  assert.equal(result.nodeCount, 4);
  assert.equal(result.duration, 2);
  const starts = ctx._calls.filter((c) => c[0].endsWith(".start")).map((c) => c[1]);
  assert.deepEqual(starts, [10.05, 10.3, 10.55, 10.55]);
});
