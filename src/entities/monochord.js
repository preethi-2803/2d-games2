import {
  addVector2,
  assertVector2,
  cloneVector2,
  createVector2,
  dotVector2,
  normalizeVector2,
  scaleVector2,
  subtractVector2
} from "../physics/vector2.js";

export const RATIO_MODES = Object.freeze({
  PART_TO_WHOLE: "part-to-whole"
});

export const DEFAULT_RATIO_TOLERANCE = 0.015;
export const FLOAT_EPSILON = 1e-9;

/**
 * Validate a non-empty string identifier.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
function assertNonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
  return value;
}

/**
 * Validate a positive finite number.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
function assertPositiveFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
  return value;
}

/**
 * Validate normalized ratio tolerance in [0, 1).
 *
 * @param {unknown} tolerance
 * @returns {number}
 */
function validateTolerance(tolerance) {
  if (
    typeof tolerance !== "number" ||
    !Number.isFinite(tolerance) ||
    tolerance < 0 ||
    tolerance >= 1
  ) {
    throw new RangeError("tolerance must be a finite number in [0, 1).");
  }
  return tolerance;
}

/**
 * Create a directional part-to-whole monochord ratio target.
 * Target position is strictly numerator / denominator measured from string start.
 *
 * @param {object} options
 * @param {string} options.id Unique target identifier
 * @param {number} options.numerator Positive finite part numerator (< denominator)
 * @param {number} options.denominator Positive finite whole denominator
 * @param {string} [options.mode="part-to-whole"] Ratio mode (only PART_TO_WHOLE supported)
 * @param {number} [options.tolerance=0.015] Normalized ratio tolerance in [0, 1)
 */
export function createRatioTarget({
  id,
  numerator,
  denominator,
  mode = RATIO_MODES.PART_TO_WHOLE,
  tolerance = DEFAULT_RATIO_TOLERANCE
} = {}) {
  const targetId = assertNonEmptyString(id, "target.id");

  if (mode !== RATIO_MODES.PART_TO_WHOLE) {
    throw new RangeError(
      `Unsupported ratio mode: ${String(mode)}. Only "${RATIO_MODES.PART_TO_WHOLE}" is supported.`
    );
  }

  const num = assertPositiveFinite(numerator, "numerator");
  const den = assertPositiveFinite(denominator, "denominator");
  if (num >= den) {
    throw new RangeError("numerator must be strictly smaller than denominator.");
  }

  const validTolerance = validateTolerance(tolerance);
  const targetRatio = num / den;

  /**
   * Check whether a normalized string coordinate t matches this directional
   * target within tolerance + floating-point comparison guard.
   *
   * @param {number} t
   * @returns {boolean}
   */
  const isWithinTolerance = (t) => {
    if (typeof t !== "number" || !Number.isFinite(t)) {
      throw new TypeError("t must be a finite number.");
    }
    return Math.abs(t - targetRatio) <= validTolerance + FLOAT_EPSILON;
  };

  return Object.freeze({
    id: targetId,
    mode: RATIO_MODES.PART_TO_WHOLE,
    numerator: num,
    denominator: den,
    targetRatio,
    tolerance: validTolerance,
    isWithinTolerance
  });
}

/**
 * Create a DOM-free monochord string geometry object with exact normalized
 * dot-product projection and ratio interpolation in logical world space.
 *
 * @param {object} options
 * @param {string} options.id Unique string identifier
 * @param {{ x: number, y: number }} options.start String start endpoint A
 * @param {{ x: number, y: number }} options.end String end endpoint B
 * @param {Array<object>} [options.targets=[]] Optional directional ratio targets
 * @param {number} [options.tolerance=0.015] Default normalized tolerance for targets
 */
export function createMonochordString({
  id,
  start,
  end,
  targets = [],
  tolerance = DEFAULT_RATIO_TOLERANCE
} = {}) {
  const stringId = assertNonEmptyString(id, "string.id");
  const startPoint = cloneVector2(assertVector2(start, "start"));
  const endPoint = cloneVector2(assertVector2(end, "end"));
  const defaultTolerance = validateTolerance(tolerance);

  const span = subtractVector2(endPoint, startPoint);
  const lengthSq = dotVector2(span, span);
  if (lengthSq <= FLOAT_EPSILON * FLOAT_EPSILON) {
    throw new RangeError("start and end must be distinct points forming a non-zero length string.");
  }

  const length = Math.sqrt(lengthSq);
  const unitDirection = normalizeVector2(span);
  const unitNormal = createVector2(-unitDirection.y, unitDirection.x);

  if (!Array.isArray(targets)) {
    throw new TypeError("targets must be an array.");
  }

  const targetIds = new Set();
  const normalizedTargets = targets.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new TypeError(`targets[${index}] must be a ratio target object.`);
    }
    const target = createRatioTarget({
      id: entry.id,
      numerator: entry.numerator,
      denominator: entry.denominator,
      mode: entry.mode,
      tolerance: entry.tolerance === undefined ? defaultTolerance : entry.tolerance
    });
    if (targetIds.has(target.id)) {
      throw new Error(`Duplicate target id "${target.id}" on monochord string "${stringId}".`);
    }
    targetIds.add(target.id);
    return target;
  });

  /**
   * Project a logical world-space point onto the string using exact dot-product projection.
   *
   * @param {{ x: number, y: number }} worldPoint
   */
  const projectPoint = (worldPoint) => {
    const point = assertVector2(worldPoint, "worldPoint");
    const rel = subtractVector2(point, startPoint);

    const t = dotVector2(rel, span) / lengthSq;
    const clampedT = Math.max(0, Math.min(1, t));
    const distanceAlong = t * length;
    const perpendicularDistance = Math.abs(dotVector2(rel, unitNormal));

    const closestPoint =
      clampedT === 0
        ? cloneVector2(startPoint)
        : clampedT === 1
          ? cloneVector2(endPoint)
          : addVector2(startPoint, scaleVector2(span, clampedT));

    const isOnSegment = t >= -FLOAT_EPSILON && t <= 1 + FLOAT_EPSILON;

    return {
      t,
      clampedT,
      distanceAlong,
      perpendicularDistance,
      closestPoint,
      isOnSegment
    };
  };

  /**
   * Return the exact world-space point at normalized string coordinate t in [0, 1].
   *
   * @param {number} t Normalized ratio along string from start (0) to end (1)
   * @returns {{ x: number, y: number }}
   */
  const getPointAtRatio = (t) => {
    if (typeof t !== "number" || !Number.isFinite(t)) {
      throw new TypeError("t must be a finite number.");
    }
    if (t < 0 || t > 1) {
      throw new RangeError("t must be within [0, 1].");
    }
    if (t === 0) {
      return cloneVector2(startPoint);
    }
    if (t === 1) {
      return cloneVector2(endPoint);
    }
    return addVector2(startPoint, scaleVector2(span, t));
  };

  return {
    get id() {
      return stringId;
    },
    get start() {
      return cloneVector2(startPoint);
    },
    get end() {
      return cloneVector2(endPoint);
    },
    get length() {
      return length;
    },
    get direction() {
      return cloneVector2(unitDirection);
    },
    get normal() {
      return cloneVector2(unitNormal);
    },
    get tolerance() {
      return defaultTolerance;
    },
    get targets() {
      return normalizedTargets.slice();
    },
    projectPoint,
    getPointAtRatio
  };
}
