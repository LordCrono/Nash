// NASH Beats — Web Audio renderer + deterministic offline renderer (F5).
// Two real render paths for the same patterns from beat-engine.js:
//
// 1. Web Audio (browser): schedulePatternAudio() builds a genuine node
//    graph — OscillatorNode pitch drops for the kick, filtered noise
//    buffers for snare/clap/hats — on a real (or supplied) AudioContext.
//    No audio files, no network, no paid APIs.
// 2. Offline sample renderer (Node or browser): renderPatternSamples()
//    synthesizes the same instruments sample-by-sample into a Float32Array
//    with a seeded noise source, so the result is deterministic and
//    testable without an audio device. encodeWav() turns it into a real
//    16-bit PCM WAV file.
//
// The two paths share the same synthesis design (frequencies, decays,
// filter cutoffs) so what the tests assert offline is what the browser
// plays.

import { INSTRUMENTS, createRng, patternDurationSeconds, schedulePattern, validatePattern } from "./beat-engine.js";

export const DEFAULT_SAMPLE_RATE = 44100;

// Instrument synthesis constants (shared by both render paths).
export const SYNTH = {
  kick: { freqStart: 150, freqEnd: 45, pitchTime: 0.1, decay: 0.32 },
  snare: { bodyFreq: 180, bodyDecay: 0.09, noiseDecay: 0.16, bandpassFreq: 1800 },
  clap: { bursts: [0, 0.012, 0.024], bandpassFreq: 1200, decay: 0.18 },
  hihat: { highpassFreq: 7500, decay: 0.05 },
  openhat: { highpassFreq: 7500, decay: 0.3 },
};

// ---------------------------------------------------------------------------
// Web Audio path
// ---------------------------------------------------------------------------
const noiseBufferCache = new WeakMap();

export function getNoiseBuffer(ctx, seconds = 1) {
  let cached = noiseBufferCache.get(ctx);
  if (!cached || cached.duration < seconds) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const rng = createRng(0xbeef);
    for (let i = 0; i < length; i += 1) data[i] = rng() * 2 - 1;
    cached = buffer;
    noiseBufferCache.set(ctx, buffer);
  }
  return cached;
}

function requireAudioContext(ctx) {
  if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function"
    || typeof ctx.createBufferSource !== "function" || typeof ctx.createBiquadFilter !== "function"
    || typeof ctx.createBuffer !== "function" || !ctx.destination) {
    throw new TypeError("a Web Audio AudioContext (or compatible object) is required");
  }
}

function connectChain(ctx, source, nodes, destination) {
  let current = source;
  for (const node of nodes) current.connect(node);
  current.connect(destination);
  return source;
}

// Builds the node graph for ONE hit. Returns the source nodes created so
// callers (and tests) can inspect what was scheduled.
export function createHitNodes(ctx, instrument, time, velocity, destination) {
  requireAudioContext(ctx);
  if (!INSTRUMENTS.includes(instrument)) throw new RangeError(`unknown instrument: ${instrument}`);
  if (!Number.isFinite(time) || time < 0) throw new RangeError("time must be >= 0");
  if (!Number.isFinite(velocity) || velocity <= 0 || velocity > 1) throw new RangeError("velocity must be in (0, 1]");
  const dest = destination || ctx.destination;
  const sources = [];

  if (instrument === "kick") {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(SYNTH.kick.freqStart, time);
    osc.frequency.exponentialRampToValueAtTime(SYNTH.kick.freqEnd, time + SYNTH.kick.pitchTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(velocity, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + SYNTH.kick.decay);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + SYNTH.kick.decay + 0.05);
    sources.push(osc);
  } else if (instrument === "snare") {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = SYNTH.snare.bandpassFreq;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(velocity * 0.8, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + SYNTH.snare.noiseDecay);
    connectChain(ctx, noise, [filter, noiseGain], dest);
    noise.start(time);
    noise.stop(time + SYNTH.snare.noiseDecay + 0.05);
    sources.push(noise);

    const body = ctx.createOscillator();
    body.type = "triangle";
    body.frequency.value = SYNTH.snare.bodyFreq;
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(velocity * 0.6, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + SYNTH.snare.bodyDecay);
    body.connect(bodyGain);
    bodyGain.connect(dest);
    body.start(time);
    body.stop(time + SYNTH.snare.bodyDecay + 0.05);
    sources.push(body);
  } else if (instrument === "clap") {
    for (const offset of SYNTH.clap.bursts) {
      const burst = ctx.createBufferSource();
      burst.buffer = getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = SYNTH.clap.bandpassFreq;
      const gain = ctx.createGain();
      const start = time + offset;
      gain.gain.setValueAtTime(velocity * 0.7, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + SYNTH.clap.decay);
      connectChain(ctx, burst, [filter, gain], dest);
      burst.start(start);
      burst.stop(start + SYNTH.clap.decay + 0.05);
      sources.push(burst);
    }
  } else {
    // hihat / openhat: high-passed noise, short or long decay.
    const cfg = instrument === "openhat" ? SYNTH.openhat : SYNTH.hihat;
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = cfg.highpassFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(velocity * 0.5, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + cfg.decay);
    connectChain(ctx, noise, [filter, gain], dest);
    noise.start(time);
    noise.stop(time + cfg.decay + 0.05);
    sources.push(noise);
  }
  return sources;
}

// Schedules a whole pattern on a real AudioContext. Returns the events
// scheduled and how many source nodes were created.
export function schedulePatternAudio(ctx, pattern, options = {}) {
  requireAudioContext(ctx);
  validatePattern(pattern);
  const destination = options.destination || ctx.destination;
  const baseTime = options.startTime !== undefined ? options.startTime : ctx.currentTime + 0.05;
  const events = schedulePattern(pattern, { startTime: 0 });
  let nodeCount = 0;
  for (const event of events) {
    const sources = createHitNodes(ctx, event.instrument, baseTime + event.time, event.velocity, destination);
    nodeCount += sources.length;
  }
  return { events, nodeCount, startTime: baseTime, duration: patternDurationSeconds(pattern) };
}

// ---------------------------------------------------------------------------
// Offline sample renderer (deterministic, no audio device needed)
// ---------------------------------------------------------------------------
function instrumentSeed(pattern, step, instrument) {
  let h = (pattern.seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ step, 2654435761);
  h = Math.imul(h ^ INSTRUMENTS.indexOf(instrument), 40503);
  return h >>> 0;
}

// One-pole high-pass used by the offline hat synthesis.
function highpass(samples, cutoff, sampleRate) {
  const rc = 1 / (1 + 2 * Math.PI * cutoff / sampleRate);
  let prevIn = 0;
  let prevOut = 0;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    out[i] = rc * (prevOut + x - prevIn);
    prevIn = x;
    prevOut = out[i];
  }
  return out;
}

// Synthesizes one hit into `mix` starting at sample `startSample`.
// `rng` is the per-hit seeded noise source, so renders are deterministic.
function renderHitInto(mix, sampleRate, instrument, startSample, velocity, rng) {
  const durationByInstrument = { kick: 0.4, snare: 0.25, clap: 0.25, hihat: 0.08, openhat: 0.35 };
  const hitSeconds = durationByInstrument[instrument];
  const hitSamples = Math.floor(hitSeconds * sampleRate);
  const end = Math.min(mix.length, startSample + hitSamples);
  const noise = new Float32Array(hitSamples);
  for (let i = 0; i < hitSamples; i += 1) noise[i] = rng() * 2 - 1;

  if (instrument === "kick") {
    let phase = 0;
    for (let i = startSample; i < end; i += 1) {
      const t = (i - startSample) / sampleRate;
      // Exponential pitch drop 150 -> 45 Hz over the first 0.1 s.
      const frac = Math.min(1, t / SYNTH.kick.pitchTime);
      const freq = SYNTH.kick.freqStart * Math.pow(SYNTH.kick.freqEnd / SYNTH.kick.freqStart, frac);
      phase += (2 * Math.PI * freq) / sampleRate;
      const amp = velocity * Math.exp(-t / 0.11);
      mix[i] += Math.sin(phase) * amp;
    }
    return;
  }

  if (instrument === "snare") {
    for (let i = startSample; i < end; i += 1) {
      const t = (i - startSample) / sampleRate;
      const n = noise[i - startSample] * velocity * 0.8 * Math.exp(-t / 0.06);
      const body = Math.sin(2 * Math.PI * SYNTH.snare.bodyFreq * t) * velocity * 0.6 * Math.exp(-t / 0.035);
      mix[i] += n * 0.7 + body;
    }
    return;
  }

  if (instrument === "clap") {
    for (const offset of SYNTH.clap.bursts) {
      const burstStart = startSample + Math.floor(offset * sampleRate);
      const burstEnd = Math.min(mix.length, burstStart + Math.floor(0.2 * sampleRate));
      for (let i = burstStart; i < burstEnd; i += 1) {
        const t = (i - burstStart) / sampleRate;
        mix[i] += noise[i - startSample] * velocity * 0.7 * Math.exp(-t / 0.06);
      }
    }
    return;
  }

  // hihat / openhat: high-passed noise.
  const cfg = instrument === "openhat" ? SYNTH.openhat : SYNTH.hihat;
  const filtered = highpass(noise, cfg.highpassFreq, sampleRate);
  const tau = cfg.decay / 3;
  for (let i = startSample; i < end; i += 1) {
    const t = (i - startSample) / sampleRate;
    mix[i] += filtered[i - startSample] * velocity * 0.5 * Math.exp(-t / tau);
  }
}

export function renderPatternSamples(pattern, options = {}) {
  validatePattern(pattern);
  const sampleRate = options.sampleRate || DEFAULT_SAMPLE_RATE;
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new RangeError("sampleRate must be an integer between 8000 and 192000");
  }
  const duration = patternDurationSeconds(pattern);
  const totalSamples = Math.ceil(duration * sampleRate);
  const mix = new Float32Array(totalSamples);
  const events = schedulePattern(pattern, { startTime: 0 });
  for (const event of events) {
    const startSample = Math.floor(event.time * sampleRate);
    if (startSample >= totalSamples) continue;
    const rng = createRng(instrumentSeed(pattern, event.step, event.instrument));
    renderHitInto(mix, sampleRate, event.instrument, startSample, event.velocity, rng);
  }
  // Soft clamp: keep peaks inside [-1, 1] without changing quiet material.
  let peak = 0;
  for (let i = 0; i < mix.length; i += 1) peak = Math.max(peak, Math.abs(mix[i]));
  if (peak > 0.95) {
    const scale = 0.95 / peak;
    for (let i = 0; i < mix.length; i += 1) mix[i] *= scale;
    peak = 0.95;
  }
  return { samples: mix, sampleRate, duration, peak, events: events.length };
}

export function bufferStats(samples) {
  let peak = 0;
  let sumSq = 0;
  let nonSilent = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
    sumSq += samples[i] * samples[i];
    if (abs > 0.001) nonSilent += 1;
  }
  return { peak, rms: samples.length ? Math.sqrt(sumSq / samples.length) : 0, nonSilentSamples: nonSilent };
}

// ---------------------------------------------------------------------------
// WAV encoding (16-bit PCM mono, standard 44-byte header)
// ---------------------------------------------------------------------------
export function encodeWav(samples, sampleRate) {
  if (!(samples instanceof Float32Array)) throw new TypeError("samples must be a Float32Array");
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be a positive integer");
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return new Uint8Array(buffer);
}

export function renderPatternWav(pattern, options = {}) {
  const rendered = renderPatternSamples(pattern, options);
  const wav = encodeWav(rendered.samples, rendered.sampleRate);
  const stats = bufferStats(rendered.samples);
  return { wav, sampleRate: rendered.sampleRate, duration: rendered.duration, peak: stats.peak, rms: stats.rms, nonSilentSamples: stats.nonSilentSamples, events: rendered.events };
}
