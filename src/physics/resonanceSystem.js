import { addVector2, assertVector2 } from "./vector2.js";
import { SHAPE_TYPES } from "./collision.js";
import { FLOAT_EPSILON } from "../entities/monochord.js";

const TWO_PI = Math.PI * 2;
const MAX_COUPLING_ALPHA = 0.45;

export const RESONANCE_REGIMES = Object.freeze({
  IDLE: "idle",
  MATCHED: "matched",
  UNMATCHED: "unmatched",
  DECAYING: "decaying"
});

export const DEFAULT_RESONANCE_CONFIG = Object.freeze({
  sampleCount: 25,
  maxDisplacement: 14,
  naturalDecayRate: 1.6,
  matchedDecayRate: 0.25,
  dissonantDecayRate: 6.5,
  resonanceRiseRate: 2.2,
  resonanceFallRate: 1.8,
  dissonantResonanceDecayRate: 5.0,
  dissonanceRiseRate: 3.5,
  dissonanceFallRate: 2.8,
  sustainAmplitude: 0.42,
  sustainThreshold: 0.7,
  couplingRate: 4.5,
  contactPluckBase: 0.35,
  speedExcitationScale: 0.0022,
  slideExcitationScale: 0.012,
  matchedBoost: 0.45,
  referenceLength: 500,
  baseAngularSpeed: 38
});

function assertPositiveFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
  return value;
}

function assertNonNegativeFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative finite number.`);
  }
  return value;
}

function assertUnitInterval(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be a finite number in [0, 1].`);
  }
  return value;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function assertMonochordString(str, index) {
  if (
    !str ||
    typeof str !== "object" ||
    typeof str.id !== "string" ||
    str.id.trim().length === 0 ||
    typeof str.length !== "number" ||
    !Number.isFinite(str.length) ||
    str.length <= 0 ||
    !Array.isArray(str.targets) ||
    typeof str.projectPoint !== "function" ||
    typeof str.getPointAtRatio !== "function"
  ) {
    throw new TypeError(`strings[${index}] must be a valid monochord string.`);
  }
  assertVector2(str.start, `strings[${index}].start`);
  assertVector2(str.end, `strings[${index}].end`);
  assertVector2(str.normal, `strings[${index}].normal`);
}

function extractShards(shardsOrManager) {
  if (shardsOrManager === undefined || shardsOrManager === null) {
    return [];
  }
  let raw;
  if (Array.isArray(shardsOrManager)) {
    raw = shardsOrManager;
  } else if (
    typeof shardsOrManager === "object" &&
    typeof shardsOrManager.getShards === "function"
  ) {
    raw = shardsOrManager.getShards();
    if (!Array.isArray(raw)) {
      throw new TypeError("shardsOrManager.getShards() must return an array.");
    }
  } else {
    throw new TypeError(
      "shardsOrManager must be an array of shards, a ShardManager, or omitted."
    );
  }

  const parsed = new Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    const shard = raw[i];
    if (
      !shard ||
      typeof shard !== "object" ||
      typeof shard.id !== "string" ||
      shard.id.trim().length === 0 ||
      !shard.body ||
      typeof shard.body !== "object" ||
      typeof shard.body.isStatic !== "boolean" ||
      !shard.shape ||
      typeof shard.shape !== "object"
    ) {
      throw new TypeError(`shards[${i}] must be a valid shard entity.`);
    }
    const position = assertVector2(shard.body.position, `shards[${i}].body.position`);
    const velocity = assertVector2(shard.body.velocity, `shards[${i}].body.velocity`);
    const offset = assertVector2(shard.offset, `shards[${i}].offset`);

    if (shard.shape.type === SHAPE_TYPES.CIRCLE) {
      assertPositiveFinite(shard.shape.radius, `shards[${i}].shape.radius`);
    } else if (shard.shape.type === SHAPE_TYPES.AABB) {
      assertPositiveFinite(shard.shape.width, `shards[${i}].shape.width`);
      assertPositiveFinite(shard.shape.height, `shards[${i}].shape.height`);
    } else {
      throw new RangeError(`shards[${i}].shape.type "${String(shard.shape.type)}" is unsupported.`);
    }

    parsed[i] = {
      id: shard.id,
      isStatic: shard.body.isStatic,
      center: addVector2(position, offset),
      velocity,
      shape: shard.shape
    };
  }
  return parsed;
}

function getEffectiveContactRadius(shape, normal) {
  if (shape.type === SHAPE_TYPES.CIRCLE) {
    return shape.radius;
  }
  return shape.width * 0.5 * Math.abs(normal.x) + shape.height * 0.5 * Math.abs(normal.y);
}

function buildStringRecord(monochordString, sampleCount, baseAngularSpeed, referenceLength) {
  const start = monochordString.start;
  const end = monochordString.end;
  const normal = monochordString.normal;
  const targets = monochordString.targets;

  const samples = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / (sampleCount - 1);
    const point = monochordString.getPointAtRatio(t);
    samples[i] = {
      t,
      baseX: point.x,
      baseY: point.y,
      x: point.x,
      y: point.y,
      displacement: 0
    };
  }

  // Mechanical standing-wave rate scales cleanly with string length alone,
  // independent of targetRatio / pitch mapping.
  const angularFrequency = baseAngularSpeed * (referenceLength / monochordString.length);

  return {
    stringRef: monochordString,
    id: monochordString.id,
    startX: start.x,
    startY: start.y,
    endX: end.x,
    endY: end.y,
    normalX: normal.x,
    normalY: normal.y,
    length: monochordString.length,
    angularFrequency,
    targets,
    amplitude: 0,
    phase: 0,
    excitationT: 0.5,
    resonance: 0,
    dissonance: 0,
    decayRate: DEFAULT_RESONANCE_CONFIG.naturalDecayRate,
    regime: RESONANCE_REGIMES.IDLE,
    contactCount: 0,
    matchedCount: 0,
    totalTargets: targets.length,
    isAligned: false,
    wasMatched: false,
    activeHarmonicModes: [],
    nodes: [0, 1],
    samples,
    shardContacts: new Map()
  };
}

function updateStandingWave(record, maxDisplacement) {
  const amp = record.amplitude;
  const waveScalar = amp * Math.sin(record.phase) * maxDisplacement;
  const modes = record.activeHarmonicModes;
  const modeCount = modes.length;
  const normalX = record.normalX;
  const normalY = record.normalY;
  const excitationT = record.excitationT;
  const isUnmatched = record.regime === RESONANCE_REGIMES.UNMATCHED;
  const samples = record.samples;

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    const t = sample.t;
    let spatial;

    if (modeCount > 0) {
      let sum = 0;
      for (let m = 0; m < modeCount; m += 1) {
        sum += Math.sin(modes[m] * Math.PI * t);
      }
      spatial = sum / modeCount;
    } else {
      spatial = Math.sin(Math.PI * t);
      if (isUnmatched) {
        // Off-ratio shard contact attenuates displacement locally around contact point
        const dist = t - excitationT;
        const damper = 1 - 0.85 * Math.exp(-(dist * dist) / 0.012);
        spatial *= damper;
      }
    }

    const displacement = waveScalar * spatial;
    sample.displacement = displacement;
    sample.x = sample.baseX + normalX * displacement;
    sample.y = sample.baseY + normalY * displacement;
  }

  // Populate normalized standing-wave node coordinates in [0, 1]
  const nodes = record.nodes;
  nodes.length = 0;
  nodes.push(0);
  if (modeCount > 0) {
    // Include matched harmonic ratio positions along the string as exact nodal anchors
    const seen = new Set([0, 1]);
    for (let i = 0; i < record.matchedTargetRatios.length; i += 1) {
      const ratio = record.matchedTargetRatios[i];
      if (!seen.has(ratio)) {
        seen.add(ratio);
        nodes.push(ratio);
      }
    }
    nodes.sort((a, b) => a - b);
  }
  nodes.push(1);
}

/**
 * Create a pure, deterministic acoustic resonance simulation decoupled from DOM,
 * Canvas, and Web Audio.
 *
 * @param {object} [options]
 */
export function createResonanceSystem(options = {}) {
  if (options !== undefined && (!options || typeof options !== "object" || Array.isArray(options))) {
    throw new TypeError("createResonanceSystem options must be a plain object when provided.");
  }

  const config = {
    ...DEFAULT_RESONANCE_CONFIG,
    ...options
  };

  if (!Number.isInteger(config.sampleCount) || config.sampleCount < 3) {
    throw new RangeError("sampleCount must be an integer >= 3.");
  }
  assertPositiveFinite(config.maxDisplacement, "maxDisplacement");
  assertNonNegativeFinite(config.naturalDecayRate, "naturalDecayRate");
  assertNonNegativeFinite(config.matchedDecayRate, "matchedDecayRate");
  assertNonNegativeFinite(config.dissonantDecayRate, "dissonantDecayRate");
  assertNonNegativeFinite(config.resonanceRiseRate, "resonanceRiseRate");
  assertNonNegativeFinite(config.resonanceFallRate, "resonanceFallRate");
  assertNonNegativeFinite(config.dissonantResonanceDecayRate, "dissonantResonanceDecayRate");
  assertNonNegativeFinite(config.dissonanceRiseRate, "dissonanceRiseRate");
  assertNonNegativeFinite(config.dissonanceFallRate, "dissonanceFallRate");
  assertUnitInterval(config.sustainAmplitude, "sustainAmplitude");
  assertUnitInterval(config.sustainThreshold, "sustainThreshold");
  assertNonNegativeFinite(config.couplingRate, "couplingRate");
  assertUnitInterval(config.contactPluckBase, "contactPluckBase");
  assertNonNegativeFinite(config.speedExcitationScale, "speedExcitationScale");
  assertNonNegativeFinite(config.slideExcitationScale, "slideExcitationScale");
  assertUnitInterval(config.matchedBoost, "matchedBoost");
  assertPositiveFinite(config.referenceLength, "referenceLength");
  assertPositiveFinite(config.baseAngularSpeed, "baseAngularSpeed");

  /** @type {Map<string, ReturnType<typeof buildStringRecord>>} */
  const recordsById = new Map();
  /** @type {Map<string, number>} */
  const indexById = new Map();
  /** @type {Array<ReturnType<typeof buildStringRecord>>} */
  const orderedRecords = [];

  // Pre-allocated synchronous coupling buffers sized with orderedRecords.length
  let couplingSnapshotAmps = new Float64Array(0);
  let couplingDeltas = new Float64Array(0);
  let couplingOutWeights = new Float64Array(0);
  let oneWayInRequested = new Float64Array(0);
  let oneWayInScales = new Float64Array(0);
  let edgeFluxBuffer = new Float64Array(0);

  /** @type {Array<{ fromStringId: string, toStringId: string, fromIndex: number, toIndex: number, factor: number, bidirectional: boolean }>} */
  const explicitCouplings = [];

  const soundboard = {
    stringCount: 0,
    totalEnergy: 0,
    averageAmplitude: 0,
    peakAmplitude: 0,
    resonance: 0,
    dissonance: 0,
    matchedStringCount: 0,
    alignedStringCount: 0,
    isResonant: false
  };

  const resetSoundboard = () => {
    soundboard.stringCount = orderedRecords.length;
    soundboard.totalEnergy = 0;
    soundboard.averageAmplitude = 0;
    soundboard.peakAmplitude = 0;
    soundboard.resonance = 0;
    soundboard.dissonance = 0;
    soundboard.matchedStringCount = 0;
    soundboard.alignedStringCount = 0;
    soundboard.isResonant = false;
  };

  const resetStringRecord = (record) => {
    record.amplitude = 0;
    record.phase = 0;
    record.excitationT = 0.5;
    record.resonance = 0;
    record.dissonance = 0;
    record.decayRate = config.naturalDecayRate;
    record.regime = RESONANCE_REGIMES.IDLE;
    record.contactCount = 0;
    record.matchedCount = 0;
    record.isAligned = false;
    record.wasMatched = false;
    record.activeHarmonicModes.length = 0;
    record.matchedTargetRatios = [];
    record.shardContacts.clear();
    updateStandingWave(record, config.maxDisplacement);
  };

  /**
   * Load monochord strings from a MonochordSystem or an array of createMonochordString objects.
   *
   * @param {Array<object> | { getStrings: () => Array<object> }} stringsOrSystem
   */
  const loadStrings = (stringsOrSystem) => {
    let rawStrings;
    if (Array.isArray(stringsOrSystem)) {
      rawStrings = stringsOrSystem;
    } else if (
      stringsOrSystem &&
      typeof stringsOrSystem === "object" &&
      typeof stringsOrSystem.getStrings === "function"
    ) {
      rawStrings = stringsOrSystem.getStrings();
      if (!Array.isArray(rawStrings)) {
        throw new TypeError("stringsOrSystem.getStrings() must return an array.");
      }
    } else {
      throw new TypeError(
        "loadStrings requires an array of monochord strings or a MonochordSystem."
      );
    }

    const nextById = new Map();
    const nextOrdered = new Array(rawStrings.length);

    for (let i = 0; i < rawStrings.length; i += 1) {
      const str = rawStrings[i];
      assertMonochordString(str, i);
      if (nextById.has(str.id)) {
        throw new Error(`Duplicate monochord string id "${str.id}" supplied to loadStrings().`);
      }
      const record = buildStringRecord(
        str,
        config.sampleCount,
        config.baseAngularSpeed,
        config.referenceLength
      );
      record.matchedTargetRatios = [];
      nextById.set(str.id, record);
      nextOrdered[i] = record;
    }

    recordsById.clear();
    indexById.clear();
    orderedRecords.length = 0;
    for (let i = 0; i < nextOrdered.length; i += 1) {
      recordsById.set(nextOrdered[i].id, nextOrdered[i]);
      indexById.set(nextOrdered[i].id, i);
      orderedRecords.push(nextOrdered[i]);
    }

    couplingSnapshotAmps = new Float64Array(orderedRecords.length);
    couplingDeltas = new Float64Array(orderedRecords.length);
    couplingOutWeights = new Float64Array(orderedRecords.length);
    oneWayInRequested = new Float64Array(orderedRecords.length);
    oneWayInScales = new Float64Array(orderedRecords.length);
    edgeFluxBuffer = new Float64Array(0);
    explicitCouplings.length = 0;
    resetSoundboard();
    return orderedRecords.length;
  };

  /**
   * Reset all dynamic vibration, excitation, contact memory, and soundboard state
   * while preserving loaded monochord strings and explicit couplings.
   */
  const reset = () => {
    for (let i = 0; i < orderedRecords.length; i += 1) {
      resetStringRecord(orderedRecords[i]);
    }
    couplingSnapshotAmps.fill(0);
    couplingDeltas.fill(0);
    oneWayInRequested.fill(0);
    oneWayInScales.fill(1);
    edgeFluxBuffer.fill(0);
    resetSoundboard();
  };

  /**
   * Remove all loaded monochord strings, explicit couplings, and reset state.
   */
  const clear = () => {
    recordsById.clear();
    indexById.clear();
    orderedRecords.length = 0;
    couplingSnapshotAmps = new Float64Array(0);
    couplingDeltas = new Float64Array(0);
    couplingOutWeights = new Float64Array(0);
    oneWayInRequested = new Float64Array(0);
    oneWayInScales = new Float64Array(0);
    edgeFluxBuffer = new Float64Array(0);
    explicitCouplings.length = 0;
    resetSoundboard();
  };

  /**
   * Register explicit inter-string amplitude couplings against loaded strings.
   *
   * @param {Array<{ fromStringId: string, toStringId: string, factor?: number, bidirectional?: boolean }>} couplings
   */
  const setExplicitCouplings = (couplings = []) => {
    if (!Array.isArray(couplings)) {
      throw new TypeError("couplings must be an array.");
    }

    const seenDirectedPairs = new Set();
    const nextWeights = new Float64Array(orderedRecords.length);
    const validated = new Array(couplings.length);

    for (let i = 0; i < couplings.length; i += 1) {
      const entry = couplings[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new TypeError(`couplings[${i}] must be a plain coupling object.`);
      }
      const { fromStringId, toStringId, factor = 0, bidirectional = true } = entry;
      if (typeof fromStringId !== "string" || fromStringId.trim().length === 0) {
        throw new TypeError(`couplings[${i}].fromStringId must be a non-empty string.`);
      }
      if (typeof toStringId !== "string" || toStringId.trim().length === 0) {
        throw new TypeError(`couplings[${i}].toStringId must be a non-empty string.`);
      }

      const fromIndex = indexById.get(fromStringId);
      if (fromIndex === undefined) {
        throw new RangeError(
          `couplings[${i}].fromStringId "${fromStringId}" is not loaded in this ResonanceSystem.`
        );
      }
      const toIndex = indexById.get(toStringId);
      if (toIndex === undefined) {
        throw new RangeError(
          `couplings[${i}].toStringId "${toStringId}" is not loaded in this ResonanceSystem.`
        );
      }
      if (fromStringId === toStringId) {
        throw new RangeError(`couplings[${i}] cannot self-connect string "${fromStringId}".`);
      }

      const validFactor = assertUnitInterval(factor, `couplings[${i}].factor`);
      if (typeof bidirectional !== "boolean") {
        throw new TypeError(`couplings[${i}].bidirectional must be a boolean.`);
      }

      const forwardKey = `${fromStringId}\0${toStringId}`;
      const reverseKey = `${toStringId}\0${fromStringId}`;
      if (seenDirectedPairs.has(forwardKey) || (bidirectional && seenDirectedPairs.has(reverseKey))) {
        throw new Error(`Duplicate coupling pair between "${fromStringId}" and "${toStringId}".`);
      }
      seenDirectedPairs.add(forwardKey);
      if (bidirectional) {
        seenDirectedPairs.add(reverseKey);
        nextWeights[fromIndex] += validFactor;
        nextWeights[toIndex] += validFactor;
      } else {
        nextWeights[fromIndex] += validFactor;
      }

      validated[i] = {
        fromStringId,
        toStringId,
        fromIndex,
        toIndex,
        factor: validFactor,
        bidirectional
      };
    }

    couplingOutWeights = nextWeights;
    edgeFluxBuffer = new Float64Array(validated.length);
    explicitCouplings.length = 0;
    for (let i = 0; i < validated.length; i += 1) {
      explicitCouplings.push(validated[i]);
    }
  };

  /**
   * Synchronously propagate vibration amplitudes across explicit couplings using
   * a pre-transfer snapshot of amplitudes so results are independent of edge order
   * and strictly bounded even in cyclic graphs.
   */
  const applyExplicitCouplings = (deltaTime) => {
    const stringCount = orderedRecords.length;
    if (stringCount === 0 || explicitCouplings.length === 0 || config.couplingRate <= 0) {
      return;
    }

    for (let i = 0; i < stringCount; i += 1) {
      couplingSnapshotAmps[i] = orderedRecords[i].amplitude;
      couplingDeltas[i] = 0;
      oneWayInRequested[i] = 0;
      oneWayInScales[i] = 1;
    }

    const baseAlpha = Math.min(MAX_COUPLING_ALPHA, config.couplingRate * deltaTime);

    // 1. Accumulate bidirectional diffusive transfers and compute raw one-way directional outflows.
    for (let i = 0; i < explicitCouplings.length; i += 1) {
      const edge = explicitCouplings[i];
      edgeFluxBuffer[i] = 0;
      if (edge.factor <= 0) {
        continue;
      }

      const fromIdx = edge.fromIndex;
      const toIdx = edge.toIndex;
      const ampFrom = couplingSnapshotAmps[fromIdx];
      const ampTo = couplingSnapshotAmps[toIdx];

      if (edge.bidirectional) {
        const maxWeight = Math.max(1, couplingOutWeights[fromIdx], couplingOutWeights[toIdx]);
        const alpha = (baseAlpha * edge.factor) / maxWeight;
        const flux = alpha * (ampFrom - ampTo);
        couplingDeltas[fromIdx] -= flux;
        couplingDeltas[toIdx] += flux;
      } else {
        const sourceRecord = orderedRecords[fromIdx];
        const sourceFloor =
          sourceRecord.regime === RESONANCE_REGIMES.MATCHED
            ? sourceRecord.resonance * config.sustainAmplitude
            : 0;
        const availableSource = Math.max(0, ampFrom - sourceFloor);
        if (availableSource <= 0) {
          continue;
        }
        const outWeight = Math.max(1, couplingOutWeights[fromIdx]);
        const alpha = (baseAlpha * edge.factor) / outWeight;
        const flux = alpha * availableSource;
        edgeFluxBuffer[i] = flux;
        oneWayInRequested[toIdx] += flux;
      }
    }

    // 2. Prevent destination saturation above 1.0 by scaling incoming one-way transfers cleanly
    // so source decrease always matches destination increase identically.
    for (let i = 0; i < stringCount; i += 1) {
      const requested = oneWayInRequested[i];
      if (requested > 0) {
        const currentProjected = couplingSnapshotAmps[i] + Math.max(0, couplingDeltas[i]);
        const headroom = Math.max(0, 1 - currentProjected);
        if (requested > headroom) {
          oneWayInScales[i] = headroom / requested;
        }
      }
    }

    for (let i = 0; i < explicitCouplings.length; i += 1) {
      const flux = edgeFluxBuffer[i];
      if (flux <= 0) {
        continue;
      }
      const edge = explicitCouplings[i];
      const conservedFlux = flux * oneWayInScales[edge.toIndex];
      couplingDeltas[edge.fromIndex] -= conservedFlux;
      couplingDeltas[edge.toIndex] += conservedFlux;
    }

    // 3. Apply clamped deltas, preserving matched-string sustain floors.
    for (let i = 0; i < stringCount; i += 1) {
      const record = orderedRecords[i];
      const sustainFloor =
        record.regime === RESONANCE_REGIMES.MATCHED
          ? record.resonance * config.sustainAmplitude
          : 0;

      let nextAmp = clamp01(
        Math.max(sustainFloor, couplingSnapshotAmps[i] + couplingDeltas[i])
      );
      if (nextAmp < 1e-5 && record.regime !== RESONANCE_REGIMES.MATCHED) {
        nextAmp = 0;
      }
      record.amplitude = nextAmp;

      // Idle neighbors excited via coupling enter DECAYING, never MATCHED.
      if (record.regime === RESONANCE_REGIMES.IDLE && record.amplitude > 1e-4) {
        record.regime = RESONANCE_REGIMES.DECAYING;
      }
    }
  };

  /**
   * Inject deterministic vibration energy onto a loaded string at normalized ratio t.
   * Useful for direct plucks, collision impulses, or future explicit coupling.
   *
   * @param {string} stringId
   * @param {number} energyDelta Amount in [0, 1]
   * @param {number} [t=0.5] Normalized excitation coordinate in [0, 1]
   */
  const exciteString = (stringId, energyDelta, t = 0.5) => {
    const record = recordsById.get(stringId);
    if (!record) {
      return false;
    }
    assertUnitInterval(energyDelta, "energyDelta");
    assertUnitInterval(t, "t");
    if (energyDelta > 0) {
      record.amplitude = clamp01(record.amplitude + energyDelta);
      record.excitationT = t;
    }
    return true;
  };

  /**
   * Advance the acoustic simulation by fixed deltaTime using current shard states
   * and monochord evaluation output.
   *
   * @param {number} deltaTime Fixed simulation step in seconds (> 0)
   * @param {object} [context]
   * @param {Array<object> | { getShards: () => Array<object> }} [context.shardsOrManager]
   * @param {object | null} [context.evaluationResult]
   * @param {number} [context.contactPadding=0]
   * @param {boolean} [context.includeStatic=true]
   */
  const update = (deltaTime, context = {}) => {
    assertPositiveFinite(deltaTime, "deltaTime");
    if (context !== undefined && (!context || typeof context !== "object")) {
      throw new TypeError("update context must be an object when provided.");
    }

    const {
      shardsOrManager = null,
      evaluationResult = null,
      contactPadding = 0,
      includeStatic = true
    } = context ?? {};

    assertNonNegativeFinite(contactPadding, "contactPadding");
    if (typeof includeStatic !== "boolean") {
      throw new TypeError("includeStatic must be a boolean.");
    }

    const shards = extractShards(shardsOrManager);
    const eligibleShards = includeStatic ? shards : shards.filter((s) => !s.isStatic);

    // Map evaluation strings by ID without mutating input evaluationResult
    /** @type {Map<string, object>} */
    const evalByStringId = new Map();
    if (evaluationResult && typeof evaluationResult === "object" && Array.isArray(evaluationResult.strings)) {
      for (let i = 0; i < evaluationResult.strings.length; i += 1) {
        const s = evaluationResult.strings[i];
        if (s && typeof s.stringId === "string") {
          evalByStringId.set(s.stringId, s);
        }
      }
    }

    let sumAmplitude = 0;
    let peakAmplitude = 0;
    let sumResonance = 0;
    let sumDissonance = 0;
    let matchedStringCount = 0;
    let alignedStringCount = 0;

    for (let i = 0; i < orderedRecords.length; i += 1) {
      const record = orderedRecords[i];
      const stringObj = record.stringRef;
      const normal = { x: record.normalX, y: record.normalY };

      let contactCount = 0;
      const matchedShardIds = new Set();

      const stringEval = evalByStringId.get(record.id) ?? null;
      const matchedCount = stringEval ? stringEval.matchedCount : 0;
      const totalTargets = stringEval ? stringEval.totalTargets : record.totalTargets;
      const isAligned = stringEval ? Boolean(stringEval.isAligned) : false;

      record.activeHarmonicModes.length = 0;
      record.matchedTargetRatios.length = 0;

      let totalAccuracy = 0;
      if (stringEval && Array.isArray(stringEval.targets)) {
        for (let t = 0; t < stringEval.targets.length; t += 1) {
          const target = stringEval.targets[t];
          if (target.matched) {
            if (typeof target.shardId === "string") {
              matchedShardIds.add(target.shardId);
            }
            record.matchedTargetRatios.push(target.targetRatio);
            if (Number.isInteger(target.denominator) && target.denominator >= 1) {
              record.activeHarmonicModes.push(target.denominator);
            }
            const tol = Math.max(target.tolerance ?? 0.015, FLOAT_EPSILON);
            const accuracy = clamp01(1 - (target.ratioError ?? 0) / tol * 0.25);
            totalAccuracy += accuracy;
          }
        }
      }

      // 1. Inspect shard contacts and movement relative to this string
      let unmatchedContactCount = 0;
      const activeShardIds = new Set();

      for (let si = 0; si < eligibleShards.length; si += 1) {
        const shard = eligibleShards[si];
        activeShardIds.add(shard.id);

        const projection = stringObj.projectPoint(shard.center);
        const effRadius = getEffectiveContactRadius(shard.shape, normal);
        const inContact =
          projection.isOnSegment &&
          projection.perpendicularDistance <= effRadius + contactPadding + FLOAT_EPSILON;

        const prevContact = record.shardContacts.get(shard.id);
        const wasInContact = prevContact ? prevContact.inContact : false;
        const prevCenter = prevContact ? prevContact.center : shard.center;

        const movedDist = Math.hypot(shard.center.x - prevCenter.x, shard.center.y - prevCenter.y);
        const velMag = Math.hypot(shard.velocity.x, shard.velocity.y);
        const effectiveSpeed = Math.max(velMag, movedDist / deltaTime);

        if (inContact) {
          contactCount += 1;
          if (!matchedShardIds.has(shard.id)) {
            unmatchedContactCount += 1;
          }

          if (!wasInContact) {
            // New contact pluck
            const impulse = clamp01(config.contactPluckBase + effectiveSpeed * config.speedExcitationScale);
            record.amplitude = clamp01(record.amplitude + impulse);
            record.excitationT = projection.clampedT;
          } else if (movedDist > 1e-6 || velMag > 1) {
            // Continuous sliding friction excitation while touching the string
            const slideEnergy = clamp01(effectiveSpeed * config.slideExcitationScale * deltaTime);
            if (slideEnergy > 0) {
              record.amplitude = clamp01(record.amplitude + slideEnergy);
              record.excitationT = projection.clampedT;
            }
          }
        } else if (wasInContact && effectiveSpeed > 25) {
          // Brisk release pluck when pulling a shard off the string
          const releaseImpulse = clamp01(
            (config.contactPluckBase * 0.6) + effectiveSpeed * (config.speedExcitationScale * 0.7)
          );
          record.amplitude = clamp01(record.amplitude + releaseImpulse);
          record.excitationT = prevContact ? prevContact.clampedT : projection.clampedT;
        }

        if (!prevContact) {
          record.shardContacts.set(shard.id, {
            inContact,
            clampedT: projection.clampedT,
            center: { x: shard.center.x, y: shard.center.y }
          });
        } else {
          prevContact.inContact = inContact;
          prevContact.clampedT = projection.clampedT;
          prevContact.center.x = shard.center.x;
          prevContact.center.y = shard.center.y;
        }
      }

      // Prune shard contact memory for shards no longer present
      for (const knownId of record.shardContacts.keys()) {
        if (!activeShardIds.has(knownId)) {
          record.shardContacts.delete(knownId);
        }
      }

      // Newly locked harmonic match provides a subtle resonance chime pluck
      const nowMatched = matchedCount > 0;
      if (nowMatched && !record.wasMatched) {
        record.amplitude = clamp01(Math.max(record.amplitude, config.matchedBoost));
        if (record.matchedTargetRatios.length > 0) {
          record.excitationT = record.matchedTargetRatios[0];
        }
      }
      record.wasMatched = nowMatched;

      // 2. Determine acoustic regime & update decay, resonance, dissonance
      record.contactCount = contactCount;
      record.matchedCount = matchedCount;
      record.totalTargets = totalTargets;
      record.isAligned = isAligned;

      if (nowMatched && unmatchedContactCount === 0) {
        record.regime = RESONANCE_REGIMES.MATCHED;
        record.decayRate = config.matchedDecayRate;

        const matchFraction = totalTargets > 0 ? matchedCount / totalTargets : 0;
        const meanAccuracy = totalAccuracy / matchedCount;
        const targetResonance = clamp01(matchFraction * meanAccuracy);

        const riseAlpha = 1 - Math.exp(-config.resonanceRiseRate * deltaTime);
        record.resonance = clamp01(
          record.resonance + (targetResonance - record.resonance) * riseAlpha
        );
        record.dissonance *= Math.exp(-config.dissonanceFallRate * deltaTime);

        // Matched harmonic standing wave sustains smoothly without dropping to zero
        const decayedAmp = record.amplitude * Math.exp(-config.matchedDecayRate * deltaTime);
        const sustainFloor = record.resonance * config.sustainAmplitude;
        record.amplitude = clamp01(Math.max(decayedAmp, sustainFloor));
      } else if (contactCount > 0) {
        record.regime = RESONANCE_REGIMES.UNMATCHED;
        record.decayRate = config.dissonantDecayRate;

        // Off-ratio contact rapidly damps amplitude & suppresses resonance
        record.amplitude *= Math.exp(-config.dissonantDecayRate * deltaTime);
        record.resonance *= Math.exp(-config.dissonantResonanceDecayRate * deltaTime);

        const dissonanceTarget = nowMatched ? 0.45 : 1;
        const disAlpha = 1 - Math.exp(-config.dissonanceRiseRate * deltaTime);
        record.dissonance = clamp01(
          record.dissonance + (dissonanceTarget - record.dissonance) * disAlpha
        );
      } else {
        // Free string (no contact): natural decay
        record.amplitude *= Math.exp(-config.naturalDecayRate * deltaTime);
        record.resonance *= Math.exp(-config.resonanceFallRate * deltaTime);
        record.dissonance *= Math.exp(-config.dissonanceFallRate * deltaTime);
        record.decayRate = config.naturalDecayRate;
        record.regime =
          record.amplitude > 1e-4 || record.resonance > 1e-4
            ? RESONANCE_REGIMES.DECAYING
            : RESONANCE_REGIMES.IDLE;
      }

      if (record.amplitude < 1e-5 && record.regime !== RESONANCE_REGIMES.MATCHED) {
        record.amplitude = 0;
      }
      if (record.resonance < 1e-5 && record.regime !== RESONANCE_REGIMES.MATCHED) {
        record.resonance = 0;
      }
      if (record.dissonance < 1e-5) {
        record.dissonance = 0;
      }

      // Advance phase deterministically, wrapped to [0, 2π)
      record.phase = (record.phase + record.angularFrequency * deltaTime) % TWO_PI;

      if (matchedCount > 0) {
        matchedStringCount += 1;
      }
      if (isAligned) {
        alignedStringCount += 1;
      }
    }

    // Propagate vibration amplitudes synchronously across explicit couplings
    applyExplicitCouplings(deltaTime);

    // Update standing waves and aggregate soundboard metrics from post-coupling amplitudes
    for (let i = 0; i < orderedRecords.length; i += 1) {
      const record = orderedRecords[i];
      updateStandingWave(record, config.maxDisplacement);

      sumAmplitude += record.amplitude;
      if (record.amplitude > peakAmplitude) {
        peakAmplitude = record.amplitude;
      }
      sumResonance += record.resonance;
      sumDissonance += record.dissonance;
    }

    const count = orderedRecords.length;
    soundboard.stringCount = count;
    soundboard.averageAmplitude = count > 0 ? clamp01(sumAmplitude / count) : 0;
    soundboard.peakAmplitude = clamp01(peakAmplitude);
    soundboard.resonance = count > 0 ? clamp01(sumResonance / count) : 0;
    soundboard.dissonance = count > 0 ? clamp01(sumDissonance / count) : 0;
    soundboard.totalEnergy =
      count > 0 ? clamp01((soundboard.averageAmplitude + soundboard.resonance) * 0.5) : 0;
    soundboard.matchedStringCount = matchedStringCount;
    soundboard.alignedStringCount = alignedStringCount;
    soundboard.isResonant =
      count > 0 &&
      alignedStringCount === count &&
      soundboard.resonance >= config.sustainThreshold;

    return getSnapshot();
  };

  const cloneStringState = (record) => ({
    id: record.id,
    amplitude: record.amplitude,
    phase: record.phase,
    excitationT: record.excitationT,
    decayRate: record.decayRate,
    resonance: record.resonance,
    dissonance: record.dissonance,
    regime: record.regime,
    contactCount: record.contactCount,
    matchedCount: record.matchedCount,
    totalTargets: record.totalTargets,
    isAligned: record.isAligned,
    standingWave: {
      nodes: record.nodes.slice(),
      samples: record.samples.map((s) => ({
        t: s.t,
        x: s.x,
        y: s.y,
        displacement: s.displacement
      }))
    }
  });

  const getStringState = (stringId) => {
    if (typeof stringId !== "string") {
      return null;
    }
    const record = recordsById.get(stringId);
    return record ? cloneStringState(record) : null;
  };

  const getSoundboardState = () => ({ ...soundboard });

  const getSnapshot = () => ({
    soundboard: { ...soundboard },
    strings: orderedRecords.map(cloneStringState),
    explicitCouplingCount: explicitCouplings.length
  });

  return {
    get stringCount() {
      return orderedRecords.length;
    },
    loadStrings,
    reset,
    clear,
    update,
    exciteString,
    setExplicitCouplings,
    getStringState,
    getSoundboardState,
    getSnapshot
  };
}
