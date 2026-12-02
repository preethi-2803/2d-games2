/**
 * Normalize -0 to +0 to keep vector comparisons deterministic.
 *
 * @param {number} value
 * @returns {number}
 */
function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

/**
 * Validate that a value is a finite number.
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
 * Check whether an object is a valid 2D vector ({ x, y } with finite numbers).
 *
 * @param {unknown} vector
 * @returns {boolean}
 */
export function isValidVector2(vector) {
  return (
    Boolean(vector) &&
    typeof vector === "object" &&
    typeof vector.x === "number" &&
    Number.isFinite(vector.x) &&
    typeof vector.y === "number" &&
    Number.isFinite(vector.y)
  );
}

/**
 * Assert that a value is a valid 2D vector, throwing TypeError otherwise.
 *
 * @param {unknown} vector
 * @param {string} [label="vector"]
 * @returns {{ x: number, y: number }}
 */
export function assertVector2(vector, label = "vector") {
  if (!isValidVector2(vector)) {
    throw new TypeError(`${label} must be an object with finite numeric x and y properties.`);
  }
  return /** @type {{ x: number, y: number }} */ (vector);
}

/**
 * Create a new 2D vector with validated finite coordinates.
 *
 * @param {number} [x=0]
 * @param {number} [y=0]
 * @returns {{ x: number, y: number }}
 */
export function createVector2(x = 0, y = 0) {
  assertFiniteNumber(x, "x");
  assertFiniteNumber(y, "y");
  return {
    x: normalizeZero(x),
    y: normalizeZero(y)
  };
}

/**
 * Create a new zero vector { x: 0, y: 0 }.
 *
 * @returns {{ x: number, y: number }}
 */
export function zeroVector2() {
  return { x: 0, y: 0 };
}

/**
 * Clone a 2D vector without mutating the source vector.
 *
 * @param {{ x: number, y: number }} vector
 * @returns {{ x: number, y: number }}
 */
export function cloneVector2(vector) {
  const v = assertVector2(vector, "vector");
  return createVector2(v.x, v.y);
}

/**
 * Return a + b without mutating either input vector.
 *
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {{ x: number, y: number }}
 */
export function addVector2(a, b) {
  const va = assertVector2(a, "a");
  const vb = assertVector2(b, "b");
  return createVector2(va.x + vb.x, va.y + vb.y);
}

/**
 * Return a - b without mutating either input vector.
 *
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {{ x: number, y: number }}
 */
export function subtractVector2(a, b) {
  const va = assertVector2(a, "a");
  const vb = assertVector2(b, "b");
  return createVector2(va.x - vb.x, va.y - vb.y);
}

/**
 * Return vector * scalar without mutating the input vector.
 *
 * @param {{ x: number, y: number }} vector
 * @param {number} scalar
 * @returns {{ x: number, y: number }}
 */
export function scaleVector2(vector, scalar) {
  const v = assertVector2(vector, "vector");
  assertFiniteNumber(scalar, "scalar");
  return createVector2(v.x * scalar, v.y * scalar);
}

/**
 * Return the squared Euclidean magnitude of a vector.
 *
 * @param {{ x: number, y: number }} vector
 * @returns {number}
 */
export function magnitudeSquaredVector2(vector) {
  const v = assertVector2(vector, "vector");
  return v.x * v.x + v.y * v.y;
}

/**
 * Return the Euclidean magnitude of a vector.
 *
 * @param {{ x: number, y: number }} vector
 * @returns {number}
 */
export function magnitudeVector2(vector) {
  const v = assertVector2(vector, "vector");
  return Math.hypot(v.x, v.y);
}

/**
 * Return a unit-length copy of the vector, or { x: 0, y: 0 } if magnitude is 0.
 *
 * @param {{ x: number, y: number }} vector
 * @returns {{ x: number, y: number }}
 */
export function normalizeVector2(vector) {
  const v = assertVector2(vector, "vector");
  const mag = Math.hypot(v.x, v.y);
  if (mag === 0) {
    return zeroVector2();
  }
  return createVector2(v.x / mag, v.y / mag);
}

/**
 * Return the dot product of vectors a and b.
 *
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {number}
 */
export function dotVector2(a, b) {
  const va = assertVector2(a, "a");
  const vb = assertVector2(b, "b");
  return va.x * vb.x + va.y * vb.y;
}

/**
 * Return the squared Euclidean distance between vectors a and b.
 *
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {number}
 */
export function distanceSquaredVector2(a, b) {
  const va = assertVector2(a, "a");
  const vb = assertVector2(b, "b");
  const dx = vb.x - va.x;
  const dy = vb.y - va.y;
  return dx * dx + dy * dy;
}

/**
 * Return the Euclidean distance between vectors a and b.
 *
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {number}
 */
export function distanceVector2(a, b) {
  const va = assertVector2(a, "a");
  const vb = assertVector2(b, "b");
  return Math.hypot(vb.x - va.x, vb.y - va.y);
}

export const Vector2 = Object.freeze({
  create: createVector2,
  zero: zeroVector2,
  isValid: isValidVector2,
  assert: assertVector2,
  clone: cloneVector2,
  add: addVector2,
  subtract: subtractVector2,
  scale: scaleVector2,
  magnitudeSquared: magnitudeSquaredVector2,
  magnitude: magnitudeVector2,
  normalize: normalizeVector2,
  dot: dotVector2,
  distanceSquared: distanceSquaredVector2,
  distance: distanceVector2
});
