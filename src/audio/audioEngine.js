const DEFAULT_MAX_ACTIVE_VOICES = 8;
const DEFAULT_COOLDOWNS_MS = Object.freeze({
  grab: 60,
  release: 60,
  collision: 85,
  target: 80,
  resonance: 450
});

// Pure harmonic ratios anchored around D4 (293.66 Hz)
const HARMONIC_RATIOS = Object.freeze([1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 2]);
const BASE_FREQUENCY_HZ = 293.66;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getDefaultAudioContextClass() {
  if (typeof globalThis === "undefined") {
    return null;
  }
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

/**
 * Create a lightweight, procedural Web Audio API sound engine with lazy
 * user-gesture unlock, voice capping, event cooldowns, and graceful fallback
 * when Web Audio is unavailable.
 *
 * @param {object} [options]
 * @param {Function | null} [options.AudioContextClass]
 * @param {boolean} [options.muted=false]
 * @param {number} [options.maxActiveVoices=8]
 * @param {() => number} [options.nowMs]
 */
export function createAudioEngine({
  AudioContextClass = getDefaultAudioContextClass(),
  muted = false,
  maxActiveVoices = DEFAULT_MAX_ACTIVE_VOICES,
  nowMs = () => Date.now()
} = {}) {
  let isMuted = Boolean(muted);
  let ctx = null;
  let masterGain = null;
  let unlocked = false;
  let initFailed = false;
  const activeVoices = new Set();
  const lastPlayedAt = new Map();

  const isSupported = () => typeof AudioContextClass === "function" && !initFailed;

  const ensureContext = () => {
    if (!isSupported()) {
      return null;
    }
    if (!ctx) {
      try {
        ctx = new AudioContextClass();
        masterGain = ctx.createGain();
        masterGain.gain.value = isMuted ? 0 : 0.35;
        masterGain.connect(ctx.destination);
      } catch {
        initFailed = true;
        ctx = null;
        masterGain = null;
        return null;
      }
    }
    return ctx;
  };

  const unlock = () => {
    const audioCtx = ensureContext();
    if (!audioCtx) {
      return false;
    }
    unlocked = true;
    try {
      if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
        const res = audioCtx.resume();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const setMuted = (nextMuted) => {
    isMuted = Boolean(nextMuted);
    if (masterGain && ctx) {
      try {
        masterGain.gain.setValueAtTime(isMuted ? 0 : 0.35, ctx.currentTime || 0);
      } catch {
        masterGain.gain.value = isMuted ? 0 : 0.35;
      }
    }
    return isMuted;
  };

  const toggleMute = () => setMuted(!isMuted);

  const canPlayEvent = (key, cooldownMs) => {
    const current = nowMs();
    const prev = lastPlayedAt.get(key);
    if (prev !== undefined && current - prev < cooldownMs) {
      return false;
    }
    lastPlayedAt.set(key, current);
    return true;
  };

  const spawnTone = ({
    frequency,
    endFrequency = frequency,
    type = "sine",
    gain = 0.15,
    attack = 0.008,
    duration = 0.14,
    delay = 0
  }) => {
    if (isMuted || !unlocked) {
      return false;
    }
    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain || activeVoices.size >= maxActiveVoices) {
      return false;
    }

    try {
      const startTime = (audioCtx.currentTime || 0) + Math.max(0, delay);
      const stopTime = startTime + Math.max(0.02, duration);

      const osc = audioCtx.createOscillator();
      const env = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, frequency), startTime);
      if (endFrequency !== frequency) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFrequency), stopTime);
      }

      const peak = clamp(gain, 0.001, 0.5);
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(peak, startTime + Math.min(attack, duration * 0.4));
      env.gain.exponentialRampToValueAtTime(0.0001, stopTime);

      osc.connect(env);
      env.connect(masterGain);

      const voice = { osc, env };
      activeVoices.add(voice);
      osc.onended = () => {
        activeVoices.delete(voice);
        try {
          osc.disconnect();
          env.disconnect();
        } catch {
          // Ignore disconnect errors during teardown
        }
      };

      osc.start(startTime);
      osc.stop(stopTime);
      return true;
    } catch {
      return false;
    }
  };

  const playGrab = () => {
    if (!canPlayEvent("grab", DEFAULT_COOLDOWNS_MS.grab)) {
      return false;
    }
    return spawnTone({
      frequency: 440,
      endFrequency: 523.25,
      type: "triangle",
      gain: 0.12,
      duration: 0.09
    });
  };

  const playRelease = (speed = 0) => {
    if (!canPlayEvent("release", DEFAULT_COOLDOWNS_MS.release)) {
      return false;
    }
    const factor = clamp(speed / 500, 0, 1);
    return spawnTone({
      frequency: 392 + factor * 80,
      endFrequency: 329.63,
      type: "sine",
      gain: 0.09 + factor * 0.05,
      duration: 0.11
    });
  };

  const playCollision = (intensity = 0.5) => {
    if (!canPlayEvent("collision", DEFAULT_COOLDOWNS_MS.collision)) {
      return false;
    }
    const clamped = clamp(intensity, 0.05, 1);
    return spawnTone({
      frequency: 190 + clamped * 140,
      endFrequency: 120,
      type: "triangle",
      gain: 0.05 + clamped * 0.11,
      attack: 0.004,
      duration: 0.075
    });
  };

  const playTargetMatched = (matchedCount = 1, resonance = 0.5) => {
    if (!canPlayEvent("target", DEFAULT_COOLDOWNS_MS.target)) {
      return false;
    }
    const idx = Math.max(0, (matchedCount - 1) % HARMONIC_RATIOS.length);
    const freq = BASE_FREQUENCY_HZ * HARMONIC_RATIOS[idx];
    const gain = 0.12 + clamp(resonance, 0, 1) * 0.08;
    const primary = spawnTone({
      frequency: freq,
      type: "sine",
      gain,
      duration: 0.28
    });
    spawnTone({
      frequency: freq * 2,
      type: "sine",
      gain: gain * 0.35,
      duration: 0.22
    });
    return primary;
  };

  const playResonanceCue = ({ resonance = 0.5, dissonance = 0 } = {}) => {
    if (!canPlayEvent("resonance", DEFAULT_COOLDOWNS_MS.resonance)) {
      return false;
    }
    if (dissonance > 0.35 && dissonance > resonance) {
      return spawnTone({
        frequency: 220,
        endFrequency: 207.65,
        type: "sawtooth",
        gain: 0.06 + clamp(dissonance, 0, 1) * 0.05,
        duration: 0.24
      });
    }
    return spawnTone({
      frequency: BASE_FREQUENCY_HZ * 1.5,
      type: "sine",
      gain: 0.09 + clamp(resonance, 0, 1) * 0.07,
      duration: 0.32
    });
  };

  const playWin = () => {
    const notes = [1, 5 / 4, 3 / 2, 2];
    let played = false;
    for (let i = 0; i < notes.length; i += 1) {
      const ok = spawnTone({
        frequency: BASE_FREQUENCY_HZ * notes[i],
        type: "sine",
        gain: 0.14,
        duration: 0.34,
        delay: i * 0.09
      });
      played = played || ok;
    }
    return played;
  };

  const playLose = () => {
    const notes = [3 / 2, 6 / 5, 1];
    let played = false;
    for (let i = 0; i < notes.length; i += 1) {
      const ok = spawnTone({
        frequency: BASE_FREQUENCY_HZ * 0.5 * notes[i],
        type: "triangle",
        gain: 0.13,
        duration: 0.32,
        delay: i * 0.11
      });
      played = played || ok;
    }
    return played;
  };

  const stopAll = () => {
    for (const voice of activeVoices) {
      try {
        voice.osc.stop();
      } catch {
        // Ignore already-stopped oscillators
      }
      try {
        voice.osc.disconnect();
        voice.env.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    activeVoices.clear();
    lastPlayedAt.clear();
  };

  const getState = () => ({
    supported: isSupported(),
    initialized: ctx !== null,
    unlocked,
    muted: isMuted,
    activeVoices: activeVoices.size
  });

  return {
    unlock,
    setMuted,
    toggleMute,
    isMuted: () => isMuted,
    playGrab,
    playRelease,
    playCollision,
    playTargetMatched,
    playResonanceCue,
    playWin,
    playLose,
    stopAll,
    getState
  };
}
