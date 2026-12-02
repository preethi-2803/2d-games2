import {
  addVector2,
  assertVector2,
  dotVector2,
  magnitudeVector2,
  normalizeVector2,
  scaleVector2,
  subtractVector2,
  zeroVector2
} from "./vector2.js";

export const SHAPE_TYPES = Object.freeze({
  CIRCLE: "circle",
  AABB: "aabb"
});

const DEFAULT_RESTITUTION = 0;
const DEFAULT_CORRECTION_PERCENT = 0.8;
const DEFAULT_SLOP = 0;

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
 * Validate a strictly positive finite numeric value.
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
 * Validate a finite number within [min, max].
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {string} label
 * @returns {number}
 */
function assertFiniteInRange(value, min, max, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${label} must be a finite number in [${min}, ${max}].`);
  }
  return value;
}

/**
 * Create a validated circle collision shape centered at (x, y).
 *
 * @param {object} options
 * @param {number} [options.x=0]
 * @param {number} [options.y=0]
 * @param {number} options.radius
 * @returns {{ type: "circle", x: number, y: number, radius: number }}
 */
export function createCircleShape({ x = 0, y = 0, radius } = {}) {
  return {
    type: SHAPE_TYPES.CIRCLE,
    x: assertFiniteNumber(x, "circle.x"),
    y: assertFiniteNumber(y, "circle.y"),
    radius: assertPositiveFinite(radius, "circle.radius")
  };
}

/**
 * Create a validated axis-aligned bounding box (AABB) from top-left (x, y) and dimensions.
 *
 * @param {object} options
 * @param {number} [options.x=0]
 * @param {number} [options.y=0]
 * @param {number} options.width
 * @param {number} options.height
 * @returns {{ type: "aabb", x: number, y: number, width: number, height: number }}
 */
export function createAabbShape({ x = 0, y = 0, width, height } = {}) {
  return {
    type: SHAPE_TYPES.AABB,
    x: assertFiniteNumber(x, "aabb.x"),
    y: assertFiniteNumber(y, "aabb.y"),
    width: assertPositiveFinite(width, "aabb.width"),
    height: assertPositiveFinite(height, "aabb.height")
  };
}

/**
 * Create a validated AABB centered at (x, y) with total width and height.
 *
 * @param {object} options
 * @param {number} [options.x=0]
 * @param {number} [options.y=0]
 * @param {number} options.width
 * @param {number} options.height
 * @returns {{ type: "aabb", x: number, y: number, width: number, height: number }}
 */
export function createAabbFromCenter({ x = 0, y = 0, width, height } = {}) {
  const cx = assertFiniteNumber(x, "aabb.x");
  const cy = assertFiniteNumber(y, "aabb.y");
  const w = assertPositiveFinite(width, "aabb.width");
  const h = assertPositiveFinite(height, "aabb.height");
  return {
    type: SHAPE_TYPES.AABB,
    x: cx - w * 0.5,
    y: cy - h * 0.5,
    width: w,
    height: h
  };
}

/**
 * Validate a circle-like shape object.
 *
 * @param {unknown} shape
 * @param {string} [label="circle"]
 * @returns {{ type: "circle", x: number, y: number, radius: number }}
 */
function validateCircle(shape, label = "circle") {
  if (!shape || typeof shape !== "object") {
    throw new TypeError(`${label} must be a circle shape object.`);
  }
  if (shape.type !== undefined && shape.type !== SHAPE_TYPES.CIRCLE) {
    throw new TypeError(`${label}.type must be "${SHAPE_TYPES.CIRCLE}".`);
  }
  return createCircleShape(shape);
}

/**
 * Validate an AABB-like shape object.
 *
 * @param {unknown} shape
 * @param {string} [label="aabb"]
 * @returns {{ type: "aabb", x: number, y: number, width: number, height: number }}
 */
function validateAabb(shape, label = "aabb") {
  if (!shape || typeof shape !== "object") {
    throw new TypeError(`${label} must be an AABB shape object.`);
  }
  if (shape.type !== undefined && shape.type !== SHAPE_TYPES.AABB) {
    throw new TypeError(`${label}.type must be "${SHAPE_TYPES.AABB}".`);
  }
  return createAabbShape(shape);
}

function noCollision() {
  return {
    collided: false,
    normal: zeroVector2(),
    penetration: 0,
    contactPoint: null
  };
}

/**
 * Detect overlap between two circles. Normal points from circleA toward circleB.
 * Touching boundaries with zero overlap are treated as non-colliding.
 *
 * @param {{ x: number, y: number, radius: number }} circleA
 * @param {{ x: number, y: number, radius: number }} circleB
 */
export function detectCircleCollision(circleA, circleB) {
  const a = validateCircle(circleA, "circleA");
  const b = validateCircle(circleB, "circleB");

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const radiusSum = a.radius + b.radius;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radiusSum * radiusSum) {
    return noCollision();
  }

  if (distSq === 0) {
    return {
      collided: true,
      normal: { x: 1, y: 0 },
      penetration: radiusSum,
      contactPoint: { x: a.x, y: a.y }
    };
  }

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const penetration = radiusSum - dist;
  const contactOffset = a.radius - penetration * 0.5;

  return {
    collided: true,
    normal: { x: nx, y: ny },
    penetration,
    contactPoint: {
      x: a.x + nx * contactOffset,
      y: a.y + ny * contactOffset
    }
  };
}

/**
 * Detect overlap between two axis-aligned bounding boxes.
 * Normal points from aabbA toward aabbB along the axis of minimum penetration.
 *
 * @param {{ x: number, y: number, width: number, height: number }} aabbA
 * @param {{ x: number, y: number, width: number, height: number }} aabbB
 */
export function detectAabbCollision(aabbA, aabbB) {
  const a = validateAabb(aabbA, "aabbA");
  const b = validateAabb(aabbB, "aabbB");

  const aMaxX = a.x + a.width;
  const aMaxY = a.y + a.height;
  const bMaxX = b.x + b.width;
  const bMaxY = b.y + b.height;

  const aCx = a.x + a.width * 0.5;
  const aCy = a.y + a.height * 0.5;
  const bCx = b.x + b.width * 0.5;
  const bCy = b.y + b.height * 0.5;

  const dx = bCx - aCx;
  const dy = bCy - aCy;

  const overlapX = (a.width + b.width) * 0.5 - Math.abs(dx);
  const overlapY = (a.height + b.height) * 0.5 - Math.abs(dy);

  if (overlapX <= 0 || overlapY <= 0) {
    return noCollision();
  }

  if (overlapX <= overlapY) {
    const nx = dx < 0 ? -1 : 1;
    const overlapMinY = Math.max(a.y, b.y);
    const overlapMaxY = Math.min(aMaxY, bMaxY);
    const contactX = nx > 0 ? aMaxX - overlapX * 0.5 : a.x + overlapX * 0.5;
    return {
      collided: true,
      normal: { x: nx, y: 0 },
      penetration: overlapX,
      contactPoint: {
        x: contactX,
        y: (overlapMinY + overlapMaxY) * 0.5
      }
    };
  }

  const ny = dy < 0 ? -1 : 1;
  const overlapMinX = Math.max(a.x, b.x);
  const overlapMaxX = Math.min(aMaxX, bMaxX);
  const contactY = ny > 0 ? aMaxY - overlapY * 0.5 : a.y + overlapY * 0.5;

  return {
    collided: true,
    normal: { x: 0, y: ny },
    penetration: overlapY,
    contactPoint: {
      x: (overlapMinX + overlapMaxX) * 0.5,
      y: contactY
    }
  };
}

/**
 * Detect overlap between a circle (A) and an AABB (B).
 * Normal points from the circle toward the AABB.
 *
 * @param {{ x: number, y: number, radius: number }} circle
 * @param {{ x: number, y: number, width: number, height: number }} aabb
 */
export function detectCircleAabbCollision(circle, aabb) {
  const c = validateCircle(circle, "circle");
  const box = validateAabb(aabb, "aabb");

  const minX = box.x;
  const minY = box.y;
  const maxX = box.x + box.width;
  const maxY = box.y + box.height;

  const closestX = Math.max(minX, Math.min(c.x, maxX));
  const closestY = Math.max(minY, Math.min(c.y, maxY));

  const dx = closestX - c.x;
  const dy = closestY - c.y;
  const distSq = dx * dx + dy * dy;

  // Circle center is outside the AABB
  if (distSq > 0) {
    if (distSq >= c.radius * c.radius) {
      return noCollision();
    }
    const dist = Math.sqrt(distSq);
    return {
      collided: true,
      normal: { x: dx / dist, y: dy / dist },
      penetration: c.radius - dist,
      contactPoint: { x: closestX, y: closestY }
    };
  }

  // Circle center lies inside or on the boundary of the AABB: pick nearest face.
  const distLeft = c.x - minX;
  const distRight = maxX - c.x;
  const distTop = c.y - minY;
  const distBottom = maxY - c.y;

  const minDist = Math.min(distLeft, distRight, distTop, distBottom);

  if (minDist === distLeft) {
    return {
      collided: true,
      normal: { x: 1, y: 0 },
      penetration: c.radius + distLeft,
      contactPoint: { x: minX, y: c.y }
    };
  }
  if (minDist === distRight) {
    return {
      collided: true,
      normal: { x: -1, y: 0 },
      penetration: c.radius + distRight,
      contactPoint: { x: maxX, y: c.y }
    };
  }
  if (minDist === distTop) {
    return {
      collided: true,
      normal: { x: 0, y: 1 },
      penetration: c.radius + distTop,
      contactPoint: { x: c.x, y: minY }
    };
  }

  return {
    collided: true,
    normal: { x: 0, y: -1 },
    penetration: c.radius + distBottom,
    contactPoint: { x: c.x, y: maxY }
  };
}

/**
 * Dispatch collision detection based on typed shapes (circle or aabb).
 * Normal always points from shapeA toward shapeB.
 *
 * @param {{ type: "circle" | "aabb" }} shapeA
 * @param {{ type: "circle" | "aabb" }} shapeB
 */
export function detectCollision(shapeA, shapeB) {
  if (!shapeA || typeof shapeA !== "object" || !shapeB || typeof shapeB !== "object") {
    throw new TypeError("detectCollision requires two valid shape objects.");
  }

  if (shapeA.type === SHAPE_TYPES.CIRCLE && shapeB.type === SHAPE_TYPES.CIRCLE) {
    return detectCircleCollision(shapeA, shapeB);
  }
  if (shapeA.type === SHAPE_TYPES.AABB && shapeB.type === SHAPE_TYPES.AABB) {
    return detectAabbCollision(shapeA, shapeB);
  }
  if (shapeA.type === SHAPE_TYPES.CIRCLE && shapeB.type === SHAPE_TYPES.AABB) {
    return detectCircleAabbCollision(shapeA, shapeB);
  }
  if (shapeA.type === SHAPE_TYPES.AABB && shapeB.type === SHAPE_TYPES.CIRCLE) {
    const result = detectCircleAabbCollision(shapeB, shapeA);
    if (!result.collided) {
      return result;
    }
    return {
      collided: true,
      normal: {
        x: result.normal.x === 0 ? 0 : -result.normal.x,
        y: result.normal.y === 0 ? 0 : -result.normal.y
      },
      penetration: result.penetration,
      contactPoint: result.contactPoint
    };
  }

  throw new RangeError(
    `Unsupported collision shape pair: ${String(shapeA.type)} vs ${String(shapeB.type)}.`
  );
}

/**
 * Validate a physicsBody-compatible object for collision resolution.
 *
 * @param {unknown} body
 * @param {string} label
 */
function assertPhysicsBody(body, label) {
  if (
    !body ||
    typeof body !== "object" ||
    typeof body.isStatic !== "boolean" ||
    typeof body.inverseMass !== "number" ||
    !Number.isFinite(body.inverseMass) ||
    body.inverseMass < 0 ||
    typeof body.setPosition !== "function" ||
    typeof body.setVelocity !== "function"
  ) {
    throw new TypeError(`${label} must be a valid physics body instance.`);
  }
  assertVector2(body.position, `${label}.position`);
  assertVector2(body.velocity, `${label}.velocity`);
}

/**
 * Resolve a detected collision between two physics bodies using impulse-based
 * velocity response (with restitution) and positional overlap correction.
 * Expects manifold.normal to point from bodyA toward bodyB.
 *
 * @param {ReturnType<import("./physicsBody.js").createPhysicsBody>} bodyA
 * @param {ReturnType<import("./physicsBody.js").createPhysicsBody>} bodyB
 * @param {{ collided: boolean, normal: { x: number, y: number }, penetration: number }} manifold
 * @param {object} [options]
 * @param {number} [options.restitution=0] Restitution coefficient in [0, 1]
 * @param {number} [options.correctionPercent=0.8] Positional correction factor in [0, 1]
 * @param {number} [options.slop=0] Penetration allowance (>= 0)
 * @returns {{ resolved: boolean, impulseMagnitude: number, correction: { x: number, y: number } }}
 */
export function resolveCollision(
  bodyA,
  bodyB,
  manifold,
  {
    restitution = DEFAULT_RESTITUTION,
    correctionPercent = DEFAULT_CORRECTION_PERCENT,
    slop = DEFAULT_SLOP
  } = {}
) {
  assertPhysicsBody(bodyA, "bodyA");
  assertPhysicsBody(bodyB, "bodyB");

  if (!manifold || typeof manifold !== "object" || typeof manifold.collided !== "boolean") {
    throw new TypeError("resolveCollision requires a valid collision manifold.");
  }

  const e = assertFiniteInRange(restitution, 0, 1, "restitution");
  const percent = assertFiniteInRange(correctionPercent, 0, 1, "correctionPercent");
  const allowedSlop = assertFiniteNumber(slop, "slop");
  if (allowedSlop < 0) {
    throw new RangeError("slop must be a finite number >= 0.");
  }

  if (!manifold.collided) {
    return {
      resolved: false,
      impulseMagnitude: 0,
      correction: zeroVector2()
    };
  }

  const rawNormal = assertVector2(manifold.normal, "manifold.normal");
  const normalMag = magnitudeVector2(rawNormal);
  if (normalMag === 0) {
    throw new RangeError("manifold.normal must be a non-zero vector when collided is true.");
  }
  const normal = normalMag === 1 ? rawNormal : normalizeVector2(rawNormal);

  const penetration = assertFiniteNumber(manifold.penetration, "manifold.penetration");
  if (penetration < 0) {
    throw new RangeError("manifold.penetration must be >= 0.");
  }

  const invMassA = bodyA.isStatic ? 0 : bodyA.inverseMass;
  const invMassB = bodyB.isStatic ? 0 : bodyB.inverseMass;
  const totalInvMass = invMassA + invMassB;

  if (totalInvMass === 0) {
    return {
      resolved: false,
      impulseMagnitude: 0,
      correction: zeroVector2()
    };
  }

  // 1. Impulse-based velocity response
  const vA = bodyA.velocity;
  const vB = bodyB.velocity;
  const relativeVelocity = subtractVector2(vB, vA);
  const velAlongNormal = dotVector2(relativeVelocity, normal);

  let impulseMagnitude = 0;
  if (velAlongNormal < 0) {
    impulseMagnitude = (-(1 + e) * velAlongNormal) / totalInvMass;
    const impulse = scaleVector2(normal, impulseMagnitude);

    if (invMassA > 0) {
      bodyA.setVelocity(subtractVector2(vA, scaleVector2(impulse, invMassA)));
    }
    if (invMassB > 0) {
      bodyB.setVelocity(addVector2(vB, scaleVector2(impulse, invMassB)));
    }
  }

  // 2. Positional correction to eliminate overlap
  const penetrationToCorrect = Math.max(penetration - allowedSlop, 0);
  const correctionMag = (penetrationToCorrect / totalInvMass) * percent;
  const correction = scaleVector2(normal, correctionMag);

  if (correctionMag > 0) {
    if (invMassA > 0) {
      bodyA.setPosition(subtractVector2(bodyA.position, scaleVector2(correction, invMassA)));
    }
    if (invMassB > 0) {
      bodyB.setPosition(addVector2(bodyB.position, scaleVector2(correction, invMassB)));
    }
  }

  return {
    resolved: impulseMagnitude > 0 || correctionMag > 0,
    impulseMagnitude,
    correction
  };
}
