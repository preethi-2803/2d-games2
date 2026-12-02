import { assertVector2, cloneVector2, zeroVector2 } from "./vector2.js";

export const BODY_TYPES = Object.freeze({
  DYNAMIC: "dynamic",
  STATIC: "static"
});

/**
 * Resolve and validate body type from type / isStatic options.
 *
 * @param {unknown} type
 * @param {unknown} isStatic
 * @returns {"dynamic" | "static"}
 */
function resolveBodyType(type, isStatic) {
  if (type !== undefined && type !== BODY_TYPES.DYNAMIC && type !== BODY_TYPES.STATIC) {
    throw new RangeError(`Invalid body type: ${String(type)}. Expected "dynamic" or "static".`);
  }
  if (isStatic !== undefined && typeof isStatic !== "boolean") {
    throw new TypeError("isStatic must be a boolean when provided.");
  }
  if (type !== undefined && isStatic !== undefined) {
    const typeIsStatic = type === BODY_TYPES.STATIC;
    if (typeIsStatic !== isStatic) {
      throw new RangeError("Conflicting body type and isStatic options.");
    }
  }
  if (isStatic === true || type === BODY_TYPES.STATIC) {
    return BODY_TYPES.STATIC;
  }
  return BODY_TYPES.DYNAMIC;
}

/**
 * Validate mass for dynamic or static bodies.
 *
 * @param {unknown} mass
 * @param {boolean} isStaticBody
 * @returns {number}
 */
function validateMass(mass, isStaticBody) {
  if (isStaticBody) {
    if (mass === undefined) {
      return Number.POSITIVE_INFINITY;
    }
    if (typeof mass !== "number" || Number.isNaN(mass) || mass <= 0) {
      throw new RangeError("Static body mass must be a positive number or Infinity when provided.");
    }
    return mass;
  }

  const resolvedMass = mass === undefined ? 1 : mass;
  if (typeof resolvedMass !== "number" || !Number.isFinite(resolvedMass) || resolvedMass <= 0) {
    throw new RangeError("Dynamic body mass must be a positive finite number.");
  }
  return resolvedMass;
}

/**
 * Validate linear damping coefficient (>= 0 and finite).
 *
 * @param {unknown} damping
 * @returns {number}
 */
function validateLinearDamping(damping) {
  const resolved = damping === undefined ? 0 : damping;
  if (typeof resolved !== "number" || !Number.isFinite(resolved) || resolved < 0) {
    throw new RangeError("linearDamping must be a finite number >= 0.");
  }
  return resolved;
}

/**
 * Create a deterministic 2D rigid-point physics body supporting static and
 * dynamic modes, force accumulation, linear damping, and fixed-dt integration.
 *
 * @param {object} [options]
 * @param {{ x: number, y: number }} [options.position]
 * @param {{ x: number, y: number }} [options.velocity]
 * @param {{ x: number, y: number }} [options.acceleration]
 * @param {number} [options.mass]
 * @param {"dynamic" | "static"} [options.type="dynamic"]
 * @param {boolean} [options.isStatic]
 * @param {number} [options.linearDamping=0]
 */
export function createPhysicsBody({
  position = zeroVector2(),
  velocity = zeroVector2(),
  acceleration = zeroVector2(),
  mass,
  type,
  isStatic,
  linearDamping = 0
} = {}) {
  const bodyType = resolveBodyType(type, isStatic);
  const staticBody = bodyType === BODY_TYPES.STATIC;

  let bodyMass = validateMass(mass, staticBody);
  let inverseMass = staticBody ? 0 : 1 / bodyMass;
  let damping = validateLinearDamping(linearDamping);

  const pos = cloneVector2(assertVector2(position, "position"));
  const vel = staticBody ? zeroVector2() : cloneVector2(assertVector2(velocity, "velocity"));
  const acc = staticBody
    ? zeroVector2()
    : cloneVector2(assertVector2(acceleration, "acceleration"));
  const force = zeroVector2();

  const getSnapshot = () => ({
    type: bodyType,
    isStatic: staticBody,
    mass: bodyMass,
    inverseMass,
    linearDamping: damping,
    position: cloneVector2(pos),
    velocity: cloneVector2(vel),
    acceleration: cloneVector2(acc),
    force: cloneVector2(force)
  });

  /**
   * Accumulate an external force vector onto the body for the next integration step.
   * Ignored for static bodies.
   *
   * @param {{ x: number, y: number }} forceVector
   */
  const applyForce = (forceVector) => {
    const f = assertVector2(forceVector, "force");
    if (staticBody) {
      return;
    }
    force.x += f.x;
    force.y += f.y;
  };

  /**
   * Clear accumulated forces (and reset force-derived state before integration).
   */
  const clearForces = () => {
    force.x = 0;
    force.y = 0;
  };

  /**
   * Set the body's world position.
   *
   * @param {{ x: number, y: number }} nextPosition
   */
  const setPosition = (nextPosition) => {
    const p = assertVector2(nextPosition, "position");
    pos.x = p.x;
    pos.y = p.y;
  };

  /**
   * Set the body's linear velocity. Ignored for static bodies.
   *
   * @param {{ x: number, y: number }} nextVelocity
   */
  const setVelocity = (nextVelocity) => {
    const v = assertVector2(nextVelocity, "velocity");
    if (staticBody) {
      return;
    }
    vel.x = v.x;
    vel.y = v.y;
  };

  /**
   * Update the mass of a dynamic body.
   *
   * @param {number} nextMass
   */
  const setMass = (nextMass) => {
    if (staticBody) {
      throw new RangeError("Cannot assign dynamic mass to a static physics body.");
    }
    bodyMass = validateMass(nextMass, false);
    inverseMass = 1 / bodyMass;
  };

  /**
   * Update linear damping coefficient (>= 0).
   *
   * @param {number} nextDamping
   */
  const setLinearDamping = (nextDamping) => {
    damping = validateLinearDamping(nextDamping);
  };

  /**
   * Advance the body deterministically by a fixed timestep using semi-implicit Euler.
   * Clears accumulated forces at the end of the step.
   *
   * @param {number} deltaTime Fixed timestep in seconds (> 0)
   * @returns {ReturnType<typeof getSnapshot>}
   */
  const integrate = (deltaTime) => {
    if (typeof deltaTime !== "number" || !Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new RangeError("integrate requires a positive finite deltaTime in seconds.");
    }

    if (staticBody) {
      clearForces();
      acc.x = 0;
      acc.y = 0;
      vel.x = 0;
      vel.y = 0;
      return getSnapshot();
    }

    acc.x = force.x * inverseMass;
    acc.y = force.y * inverseMass;

    vel.x += acc.x * deltaTime;
    vel.y += acc.y * deltaTime;

    if (damping > 0) {
      const dampingFactor = Math.exp(-damping * deltaTime);
      vel.x *= dampingFactor;
      vel.y *= dampingFactor;
    }

    pos.x += vel.x * deltaTime;
    pos.y += vel.y * deltaTime;

    clearForces();
    return getSnapshot();
  };

  return {
    get type() {
      return bodyType;
    },
    get isStatic() {
      return staticBody;
    },
    get mass() {
      return bodyMass;
    },
    get inverseMass() {
      return inverseMass;
    },
    get linearDamping() {
      return damping;
    },
    get position() {
      return cloneVector2(pos);
    },
    get velocity() {
      return cloneVector2(vel);
    },
    get acceleration() {
      return cloneVector2(acc);
    },
    get force() {
      return cloneVector2(force);
    },
    applyForce,
    clearForces,
    setPosition,
    setVelocity,
    setMass,
    setLinearDamping,
    integrate,
    getSnapshot
  };
}
