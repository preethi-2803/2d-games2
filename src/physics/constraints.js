import {
  addVector2,
  assertVector2,
  cloneVector2,
  dotVector2,
  magnitudeVector2,
  normalizeVector2,
  scaleVector2,
  subtractVector2
} from "./vector2.js";

export const CONSTRAINT_TYPES = Object.freeze({
  LINE: "line",
  BOX: "box"
});

const EPSILON = 1e-12;

/**
 * Validate a finite numeric value.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
function assertFiniteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
  return value;
}

/**
 * Validate a physicsBody-like object for constraint projection.
 *
 * @param {unknown} body
 */
function assertBody(body) {
  if (
    !body ||
    typeof body !== "object" ||
    typeof body.isStatic !== "boolean" ||
    typeof body.setPosition !== "function" ||
    typeof body.setVelocity !== "function"
  ) {
    throw new TypeError("Expected a valid physics body instance.");
  }
  assertVector2(body.position, "body.position");
  assertVector2(body.velocity, "body.velocity");
}

/**
 * Create a validated line/rail constraint anchored at `origin` along `axis`
 * with signed extents [minExtent, maxExtent].
 *
 * @param {object} options
 * @param {{ x: number, y: number }} options.origin
 * @param {{ x: number, y: number }} options.axis
 * @param {number} options.minExtent
 * @param {number} options.maxExtent
 */
export function createLineConstraint({ origin, axis, minExtent, maxExtent } = {}) {
  const validOrigin = cloneVector2(assertVector2(origin, "origin"));
  const rawAxis = assertVector2(axis, "axis");
  const axisMagnitude = magnitudeVector2(rawAxis);
  if (axisMagnitude === 0) {
    throw new RangeError("axis must be a non-zero 2D vector.");
  }
  const unitAxis = normalizeVector2(rawAxis);

  const min = assertFiniteNumber(minExtent, "minExtent");
  const max = assertFiniteNumber(maxExtent, "maxExtent");
  if (min > max) {
    throw new RangeError("minExtent must be <= maxExtent.");
  }

  return Object.freeze({
    type: CONSTRAINT_TYPES.LINE,
    origin: Object.freeze(validOrigin),
    axis: Object.freeze(unitAxis),
    minExtent: min,
    maxExtent: max
  });
}

/**
 * Create a horizontal line constraint at fixed `y` over X in [minX, maxX].
 *
 * @param {object} options
 * @param {number} options.y
 * @param {number} options.minX
 * @param {number} options.maxX
 */
export function createHorizontalConstraint({ y, minX, maxX } = {}) {
  const fixedY = assertFiniteNumber(y, "y");
  const min = assertFiniteNumber(minX, "minX");
  const max = assertFiniteNumber(maxX, "maxX");
  if (min > max) {
    throw new RangeError("minX must be <= maxX.");
  }

  return createLineConstraint({
    origin: { x: 0, y: fixedY },
    axis: { x: 1, y: 0 },
    minExtent: min,
    maxExtent: max
  });
}

/**
 * Create a vertical line constraint at fixed `x` over Y in [minY, maxY].
 *
 * @param {object} options
 * @param {number} options.x
 * @param {number} options.minY
 * @param {number} options.maxY
 */
export function createVerticalConstraint({ x, minY, maxY } = {}) {
  const fixedX = assertFiniteNumber(x, "x");
  const min = assertFiniteNumber(minY, "minY");
  const max = assertFiniteNumber(maxY, "maxY");
  if (min > max) {
    throw new RangeError("minY must be <= maxY.");
  }

  return createLineConstraint({
    origin: { x: fixedX, y: 0 },
    axis: { x: 0, y: 1 },
    minExtent: min,
    maxExtent: max
  });
}

/**
 * Create an axis-aligned bounding box constraint over [minX, maxX] x [minY, maxY].
 *
 * @param {object} options
 * @param {number} options.minX
 * @param {number} options.maxX
 * @param {number} options.minY
 * @param {number} options.maxY
 */
export function createBoxConstraint({ minX, maxX, minY, maxY } = {}) {
  const x0 = assertFiniteNumber(minX, "minX");
  const x1 = assertFiniteNumber(maxX, "maxX");
  const y0 = assertFiniteNumber(minY, "minY");
  const y1 = assertFiniteNumber(maxY, "maxY");

  if (x0 > x1) {
    throw new RangeError("minX must be <= maxX.");
  }
  if (y0 > y1) {
    throw new RangeError("minY must be <= maxY.");
  }

  return Object.freeze({
    type: CONSTRAINT_TYPES.BOX,
    minX: x0,
    maxX: x1,
    minY: y0,
    maxY: y1
  });
}

/**
 * Validate and normalize/clone an arbitrary constraint descriptor.
 *
 * @param {unknown} constraint
 */
function normalizeConstraint(constraint) {
  if (!constraint || typeof constraint !== "object") {
    throw new TypeError("Expected a valid constraint object.");
  }

  if (constraint.type === CONSTRAINT_TYPES.LINE) {
    return createLineConstraint(constraint);
  }
  if (constraint.type === CONSTRAINT_TYPES.BOX) {
    return createBoxConstraint(constraint);
  }

  throw new RangeError(
    `Unsupported constraint type: ${String(constraint.type)}. Expected "${CONSTRAINT_TYPES.LINE}" or "${CONSTRAINT_TYPES.BOX}".`
  );
}

/**
 * Return a fresh mutable clone of a validated constraint descriptor.
 *
 * @param {ReturnType<typeof normalizeConstraint>} constraint
 */
function cloneConstraint(constraint) {
  if (constraint.type === CONSTRAINT_TYPES.LINE) {
    return {
      type: CONSTRAINT_TYPES.LINE,
      origin: cloneVector2(constraint.origin),
      axis: cloneVector2(constraint.axis),
      minExtent: constraint.minExtent,
      maxExtent: constraint.maxExtent
    };
  }
  return {
    type: CONSTRAINT_TYPES.BOX,
    minX: constraint.minX,
    maxX: constraint.maxX,
    minY: constraint.minY,
    maxY: constraint.maxY
  };
}

function applyLineConstraint(body, constraint) {
  const pos = body.position;
  const vel = body.velocity;

  const rel = subtractVector2(pos, constraint.origin);
  const rawExtent = dotVector2(rel, constraint.axis);

  let clampedExtent = rawExtent;
  let clampedMin = false;
  let clampedMax = false;

  if (rawExtent < constraint.minExtent) {
    clampedExtent = constraint.minExtent;
    clampedMin = true;
  } else if (rawExtent > constraint.maxExtent) {
    clampedExtent = constraint.maxExtent;
    clampedMax = true;
  }

  const nextPos = addVector2(constraint.origin, scaleVector2(constraint.axis, clampedExtent));
  const positionCorrected =
    clampedMin ||
    clampedMax ||
    Math.abs(nextPos.x - pos.x) > EPSILON ||
    Math.abs(nextPos.y - pos.y) > EPSILON;

  if (positionCorrected) {
    body.setPosition(nextPos);
  }

  const atMin = clampedMin || clampedExtent <= constraint.minExtent;
  const atMax = clampedMax || clampedExtent >= constraint.maxExtent;

  let vAlong = dotVector2(vel, constraint.axis);
  if (atMin && vAlong < 0) {
    vAlong = 0;
  }
  if (atMax && vAlong > 0) {
    vAlong = 0;
  }

  const nextVel = scaleVector2(constraint.axis, vAlong);
  const velocityCorrected =
    Math.abs(nextVel.x - vel.x) > EPSILON || Math.abs(nextVel.y - vel.y) > EPSILON;

  if (velocityCorrected) {
    body.setVelocity(nextVel);
  }

  return {
    constrained: positionCorrected || velocityCorrected,
    skippedStatic: false,
    positionCorrected,
    velocityCorrected,
    clampedMin,
    clampedMax
  };
}

function applyBoxConstraint(body, constraint) {
  const pos = body.position;
  const vel = body.velocity;

  let nextX = pos.x;
  let nextY = pos.y;
  let nextVx = vel.x;
  let nextVy = vel.y;

  let clampedMinX = false;
  let clampedMaxX = false;
  let clampedMinY = false;
  let clampedMaxY = false;

  if (pos.x < constraint.minX) {
    nextX = constraint.minX;
    clampedMinX = true;
  } else if (pos.x > constraint.maxX) {
    nextX = constraint.maxX;
    clampedMaxX = true;
  }

  if (nextX <= constraint.minX && nextVx < 0) {
    nextVx = 0;
  }
  if (nextX >= constraint.maxX && nextVx > 0) {
    nextVx = 0;
  }

  if (pos.y < constraint.minY) {
    nextY = constraint.minY;
    clampedMinY = true;
  } else if (pos.y > constraint.maxY) {
    nextY = constraint.maxY;
    clampedMaxY = true;
  }

  if (nextY <= constraint.minY && nextVy < 0) {
    nextVy = 0;
  }
  if (nextY >= constraint.maxY && nextVy > 0) {
    nextVy = 0;
  }

  const positionCorrected = nextX !== pos.x || nextY !== pos.y;
  const velocityCorrected = nextVx !== vel.x || nextVy !== vel.y;

  if (positionCorrected) {
    body.setPosition({ x: nextX, y: nextY });
  }
  if (velocityCorrected) {
    body.setVelocity({ x: nextVx, y: nextVy });
  }

  return {
    constrained: positionCorrected || velocityCorrected,
    skippedStatic: false,
    positionCorrected,
    velocityCorrected,
    clampedMin: clampedMinX || clampedMinY,
    clampedMax: clampedMaxX || clampedMaxY,
    clampedMinX,
    clampedMaxX,
    clampedMinY,
    clampedMaxY
  };
}

/**
 * Apply a movement constraint to a physics body's center position and velocity.
 * Static bodies are skipped safely.
 *
 * @param {ReturnType<import("./physicsBody.js").createPhysicsBody>} body
 * @param {ReturnType<typeof createLineConstraint> | ReturnType<typeof createBoxConstraint>} constraint
 */
export function applyConstraintToBody(body, constraint) {
  assertBody(body);
  const validConstraint = normalizeConstraint(constraint);

  if (body.isStatic) {
    return {
      constrained: false,
      skippedStatic: true,
      positionCorrected: false,
      velocityCorrected: false,
      clampedMin: false,
      clampedMax: false
    };
  }

  if (validConstraint.type === CONSTRAINT_TYPES.LINE) {
    return applyLineConstraint(body, validConstraint);
  }
  return applyBoxConstraint(body, validConstraint);
}

/**
 * Create a deterministic registry mapping physics bodies to movement constraints.
 */
export function createConstraintRegistry() {
  /** @type {Map<object, ReturnType<typeof normalizeConstraint>>} */
  const bindings = new Map();

  const bindBody = (body, constraint) => {
    assertBody(body);
    if (bindings.has(body)) {
      throw new Error("Physics body already has a registered constraint.");
    }
    const validated = normalizeConstraint(constraint);
    bindings.set(body, validated);
    return body;
  };

  const unbindBody = (body) => bindings.delete(body);

  const hasBody = (body) => bindings.has(body);

  const getConstraint = (body) => {
    const stored = bindings.get(body);
    return stored ? cloneConstraint(stored) : null;
  };

  const clear = () => {
    bindings.clear();
  };

  const applyAll = () => {
    const results = [];
    let constrainedCount = 0;

    for (const [body, constraint] of bindings.entries()) {
      const result = applyConstraintToBody(body, constraint);
      if (result.constrained) {
        constrainedCount += 1;
      }
      results.push({ body, result });
    }

    return {
      bodyCount: bindings.size,
      constrainedCount,
      results
    };
  };

  return {
    bindBody,
    unbindBody,
    hasBody,
    getConstraint,
    clear,
    applyAll
  };
}
