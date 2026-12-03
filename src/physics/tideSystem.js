import { assertVector2, cloneVector2, zeroVector2 } from "./vector2.js";

export const TIDE_PHASES = Object.freeze({
  CALM: "calm",
  EBB: "ebb",
  SLACK: "slack",
  FLOOD: "flood"
});

/**
 * Default thresholds for fair harmonic integrity drain and recovery.
 * Integrity only drains during active tidal movement when significant dissonance
 * persists past the grace window, and recovers when dissonance clears.
 */
export const DEFAULT_INTEGRITY_CONFIG = Object.freeze({
  graceSeconds: 0.75,
  dissonanceDrainThreshold: 0.35,
  minEnergyForDrain: 0.1,
  minTideIntensityForDrain: 0.05,
  drainRatePerSecond: 0.08,
  recoveryThreshold: 0.15,
  recoveryRatePerSecond: 0.1
});

/**
 * Advance harmonic integrity by one fixed step using fair tidal-dissonance rules.
 *
 * @param {object} params
 * @param {number} params.integrity Current integrity in [0, 1]
 * @param {number} params.dissonanceHoldTime Continuous dissonance duration in seconds
 * @param {number} params.deltaTime Fixed step in seconds (> 0)
 * @param {boolean} params.allMatched Whether all targets are currently matched
 * @param {{ dissonance?: number, totalEnergy?: number } | null} params.soundboard
 * @param {{ enabled?: boolean, normalizedIntensity?: number } | null} params.tideState
 * @param {typeof DEFAULT_INTEGRITY_CONFIG} [params.config]
 * @returns {{ harmonicIntegrity: number, dissonanceHoldTime: number, isDraining: boolean, isDepleted: boolean }}
 */
export function stepHarmonicIntegrity({
  integrity,
  dissonanceHoldTime,
  deltaTime,
  allMatched,
  soundboard,
  tideState,
  config = DEFAULT_INTEGRITY_CONFIG
}) {
  const clampedIntegrity = Math.min(1, Math.max(0, Number.isFinite(integrity) ? integrity : 1));
  const currentHold = Math.max(0, Number.isFinite(dissonanceHoldTime) ? dissonanceHoldTime : 0);
  const dissonance = soundboard && typeof soundboard.dissonance === "number" ? soundboard.dissonance : 0;
  const totalEnergy = soundboard && typeof soundboard.totalEnergy === "number" ? soundboard.totalEnergy : 0;
  const tideActive =
    Boolean(tideState && tideState.enabled) &&
    typeof tideState.normalizedIntensity === "number" &&
    tideState.normalizedIntensity > config.minTideIntensityForDrain;

  const hasSignificantTidalDissonance =
    !allMatched &&
    tideActive &&
    dissonance > config.dissonanceDrainThreshold &&
    totalEnergy > config.minEnergyForDrain;

  if (hasSignificantTidalDissonance) {
    const nextHold = currentHold + deltaTime;
    if (nextHold >= config.graceSeconds) {
      const nextIntegrity = Math.max(0, clampedIntegrity - config.drainRatePerSecond * deltaTime);
      return {
        harmonicIntegrity: nextIntegrity,
        dissonanceHoldTime: nextHold,
        isDraining: true,
        isDepleted: nextIntegrity <= 0
      };
    }
    return {
      harmonicIntegrity: clampedIntegrity,
      dissonanceHoldTime: nextHold,
      isDraining: false,
      isDepleted: clampedIntegrity <= 0
    };
  }

  const canRecover = allMatched || dissonance <= config.recoveryThreshold;
  const nextIntegrity = canRecover
    ? Math.min(1, clampedIntegrity + config.recoveryRatePerSecond * deltaTime)
    : clampedIntegrity;

  return {
    harmonicIntegrity: nextIntegrity,
    dissonanceHoldTime: 0,
    isDraining: false,
    isDepleted: nextIntegrity <= 0
  };
}

const DEFAULT_AXIS = Object.freeze({ x: 1, y: 0 });
const DEFAULT_PERIOD_SECONDS = 16;
const DEFAULT_SLACK_SECONDS = 2;
const DEFAULT_WARNING_SECONDS = 2;

function normalizeAxis(axis) {
  const raw = axis === undefined ? DEFAULT_AXIS : assertVector2(axis, "tide.axis");
  const mag = Math.hypot(raw.x, raw.y);
  if (!Number.isFinite(mag) || mag <= 1e-8) {
    throw new RangeError("tide.axis must have non-zero length.");
  }
  return {
    x: raw.x / mag,
    y: raw.y / mag
  };
}

function assertNonNegativeFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite number >= 0.`);
  }
  return value;
}

function assertPositiveFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
  return value;
}

/**
 * Validate and normalize a level's tide configuration.
 *
 * @param {object} [config]
 * @returns {{ enabled: boolean, axis: { x: number, y: number }, strength: number, periodSeconds: number, slackSeconds: number, warningSeconds: number }}
 */
export function normalizeTideConfig(config = {}) {
  if (config === null || typeof config !== "object") {
    throw new TypeError("tide config must be an object when provided.");
  }

  const enabled = Boolean(config.enabled);
  const axis = config.axis === undefined && !enabled ? { ...DEFAULT_AXIS } : normalizeAxis(config.axis);
  const strength = config.strength === undefined ? 0 : assertNonNegativeFinite(config.strength, "tide.strength");
  const periodSeconds =
    config.periodSeconds === undefined
      ? DEFAULT_PERIOD_SECONDS
      : assertPositiveFinite(config.periodSeconds, "tide.periodSeconds");
  const slackSeconds =
    config.slackSeconds === undefined
      ? DEFAULT_SLACK_SECONDS
      : assertNonNegativeFinite(config.slackSeconds, "tide.slackSeconds");
  const warningSeconds =
    config.warningSeconds === undefined
      ? DEFAULT_WARNING_SECONDS
      : assertNonNegativeFinite(config.warningSeconds, "tide.warningSeconds");

  if (slackSeconds * 2 >= periodSeconds) {
    throw new RangeError("tide.slackSeconds * 2 must be strictly less than tide.periodSeconds.");
  }

  return {
    enabled,
    axis,
    strength,
    periodSeconds,
    slackSeconds,
    warningSeconds
  };
}

function resolveShardList(shardsOrManager) {
  if (!shardsOrManager) {
    return [];
  }
  if (Array.isArray(shardsOrManager)) {
    return shardsOrManager;
  }
  if (typeof shardsOrManager.getShards === "function") {
    return shardsOrManager.getShards();
  }
  throw new TypeError("shardsOrManager must be an array of shards or a shardManager with getShards().");
}

/**
 * Create a deterministic, DOM-free ebb-and-flood tide system that applies
 * smooth directional currents via body.applyForce().
 */
export function createTideSystem(initialConfig = { enabled: false }) {
  let config = normalizeTideConfig(initialConfig);
  let elapsedSeconds = 0;

  const computeState = () => {
    if (!config.enabled) {
      return {
        enabled: false,
        phase: TIDE_PHASES.CALM,
        nextPhase: TIDE_PHASES.CALM,
        phaseProgress: 0,
        cycleProgress: 0,
        strength: config.strength,
        normalizedIntensity: 0,
        signedIntensity: 0,
        direction: zeroVector2(),
        axis: cloneVector2(config.axis),
        isWarning: false,
        warningProgress: 0,
        secondsToReversal: 0
      };
    }

    const { periodSeconds, slackSeconds, warningSeconds, axis, strength } = config;
    const activeDuration = (periodSeconds - slackSeconds * 2) * 0.5;
    const cycleTime = ((elapsedSeconds % periodSeconds) + periodSeconds) % periodSeconds;
    const cycleProgress = cycleTime / periodSeconds;

    let phase = TIDE_PHASES.EBB;
    let nextPhase = TIDE_PHASES.SLACK;
    let phaseProgress = 0;
    let envelope = 0;
    let sign = 0;
    let secondsToReversal = 0;
    let isWarning = false;
    let warningProgress = 0;

    if (cycleTime < activeDuration) {
      phase = TIDE_PHASES.EBB;
      nextPhase = TIDE_PHASES.FLOOD;
      phaseProgress = cycleTime / activeDuration;
      envelope = Math.sin(Math.PI * phaseProgress);
      sign = -1;
      secondsToReversal = activeDuration - cycleTime;
    } else if (cycleTime < activeDuration + slackSeconds) {
      phase = TIDE_PHASES.SLACK;
      nextPhase = TIDE_PHASES.FLOOD;
      const localTime = cycleTime - activeDuration;
      phaseProgress = slackSeconds > 0 ? localTime / slackSeconds : 1;
      envelope = 0;
      sign = 0;
      secondsToReversal = activeDuration + slackSeconds - cycleTime;
    } else if (cycleTime < activeDuration * 2 + slackSeconds) {
      phase = TIDE_PHASES.FLOOD;
      nextPhase = TIDE_PHASES.EBB;
      const localTime = cycleTime - activeDuration - slackSeconds;
      phaseProgress = localTime / activeDuration;
      envelope = Math.sin(Math.PI * phaseProgress);
      sign = 1;
      secondsToReversal = activeDuration - localTime;
    } else {
      phase = TIDE_PHASES.SLACK;
      nextPhase = TIDE_PHASES.EBB;
      const localTime = cycleTime - activeDuration * 2 - slackSeconds;
      phaseProgress = slackSeconds > 0 ? localTime / slackSeconds : 1;
      envelope = 0;
      sign = 0;
      secondsToReversal = periodSeconds - cycleTime;
    }

    if (
      (phase === TIDE_PHASES.EBB || phase === TIDE_PHASES.FLOOD) &&
      warningSeconds > 0 &&
      secondsToReversal <= warningSeconds
    ) {
      const effectiveWarning = Math.min(warningSeconds, activeDuration);
      isWarning = true;
      warningProgress = Math.min(1, Math.max(0, 1 - secondsToReversal / effectiveWarning));
    }

    return {
      enabled: true,
      phase,
      nextPhase,
      phaseProgress,
      cycleProgress,
      strength,
      normalizedIntensity: envelope,
      signedIntensity: sign * envelope,
      direction:
        sign === 0
          ? zeroVector2()
          : { x: axis.x * sign || 0, y: axis.y * sign || 0 },
      axis: cloneVector2(axis),
      isWarning,
      warningProgress,
      secondsToReversal
    };
  };

  const configure = (nextConfig = { enabled: false }) => {
    config = normalizeTideConfig(nextConfig);
    elapsedSeconds = 0;
    return computeState();
  };

  const reset = () => {
    elapsedSeconds = 0;
    return computeState();
  };

  const clear = () => {
    config = normalizeTideConfig({ enabled: false });
    elapsedSeconds = 0;
    return computeState();
  };

  const update = (
    deltaTime,
    shardsOrManager = null,
    { matchedShardIds = null, matchedAttenuation = 0.08 } = {}
  ) => {
    if (typeof deltaTime !== "number" || !Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new RangeError("tideSystem.update requires a positive finite deltaTime in seconds.");
    }

    if (config.enabled) {
      elapsedSeconds += deltaTime;
    }

    const snapshot = computeState();
    if (snapshot.enabled && snapshot.normalizedIntensity > 0 && snapshot.strength > 0 && shardsOrManager) {
      const shards = resolveShardList(shardsOrManager);
      const accelX = snapshot.direction.x * snapshot.strength * snapshot.normalizedIntensity;
      const accelY = snapshot.direction.y * snapshot.strength * snapshot.normalizedIntensity;
      for (let i = 0; i < shards.length; i += 1) {
        const shard = shards[i];
        if (!shard || !shard.body || shard.body.isStatic) {
          continue;
        }
        const scale =
          matchedShardIds && matchedShardIds.has(shard.id) ? matchedAttenuation : 1;
        shard.body.applyForce({
          x: accelX * shard.body.mass * scale,
          y: accelY * shard.body.mass * scale
        });
      }
    }

    return snapshot;
  };

  return {
    configure,
    reset,
    clear,
    update,
    getSnapshot: computeState
  };
}
