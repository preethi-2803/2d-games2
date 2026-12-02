import { addVector2, assertVector2, cloneVector2, scaleVector2, zeroVector2 } from "./vector2.js";
import {
  SHAPE_TYPES,
  createAabbFromCenter,
  createCircleShape,
  detectCollision,
  resolveCollision
} from "./collision.js";

const DEFAULT_RESTITUTION = 0;
const DEFAULT_CORRECTION_PERCENT = 0.8;
const DEFAULT_SLOP = 0;
const DEFAULT_SOLVER_ITERATIONS = 1;

/**
 * Validate a finite numeric value within [min, max].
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
 * Validate a physicsBody-like object compatible with physicsBody.js and collision.js.
 *
 * @param {unknown} body
 */
function assertPhysicsBody(body) {
  if (
    !body ||
    typeof body !== "object" ||
    typeof body.isStatic !== "boolean" ||
    typeof body.mass !== "number" ||
    Number.isNaN(body.mass) ||
    typeof body.inverseMass !== "number" ||
    !Number.isFinite(body.inverseMass) ||
    body.inverseMass < 0 ||
    typeof body.applyForce !== "function" ||
    typeof body.integrate !== "function" ||
    typeof body.setPosition !== "function" ||
    typeof body.setVelocity !== "function"
  ) {
    throw new TypeError("addBody requires a valid physics body instance.");
  }
  assertVector2(body.position, "body.position");
  assertVector2(body.velocity, "body.velocity");
}

/**
 * Validate and normalize collision shape metadata for a registered body.
 * Shapes are anchored around (body.position + offset) as their center.
 *
 * @param {unknown} shape
 * @returns {{ type: "circle", radius: number } | { type: "aabb", width: number, height: number }}
 */
function normalizeShapeDescriptor(shape) {
  if (!shape || typeof shape !== "object") {
    throw new TypeError("addBody requires a shape descriptor object in options.shape.");
  }

  if (shape.type === SHAPE_TYPES.CIRCLE) {
    const validated = createCircleShape({ x: 0, y: 0, radius: shape.radius });
    return {
      type: SHAPE_TYPES.CIRCLE,
      radius: validated.radius
    };
  }

  if (shape.type === SHAPE_TYPES.AABB) {
    const validated = createAabbFromCenter({
      x: 0,
      y: 0,
      width: shape.width,
      height: shape.height
    });
    return {
      type: SHAPE_TYPES.AABB,
      width: validated.width,
      height: validated.height
    };
  }

  throw new RangeError(
    `Unsupported shape type: ${String(shape.type)}. Expected "${SHAPE_TYPES.CIRCLE}" or "${SHAPE_TYPES.AABB}".`
  );
}

/**
 * Construct a world-space collision shape centered at (body.position + offset).
 *
 * @param {{ body: object, shape: { type: string, radius?: number, width?: number, height?: number }, offset: { x: number, y: number } }} entry
 */
function buildWorldShape(entry) {
  const center = addVector2(entry.body.position, entry.offset);
  if (entry.shape.type === SHAPE_TYPES.CIRCLE) {
    return createCircleShape({
      x: center.x,
      y: center.y,
      radius: entry.shape.radius
    });
  }
  return createAabbFromCenter({
    x: center.x,
    y: center.y,
    width: entry.shape.width,
    height: entry.shape.height
  });
}

/**
 * Deterministic pair restitution rule:
 * - If neither body specifies a restitution override, use the world default.
 * - If only one body specifies an override, use that override.
 * - If both bodies specify overrides, use the maximum of the two.
 *
 * @param {{ restitution: number | null }} entryA
 * @param {{ restitution: number | null }} entryB
 * @param {number} worldRestitution
 * @returns {number}
 */
function resolvePairRestitution(entryA, entryB, worldRestitution) {
  const hasA = entryA.restitution !== null;
  const hasB = entryB.restitution !== null;
  if (hasA && hasB) {
    return Math.max(entryA.restitution, entryB.restitution);
  }
  if (hasA) {
    return entryA.restitution;
  }
  if (hasB) {
    return entryB.restitution;
  }
  return worldRestitution;
}

/**
 * Create a deterministic, DOM-free 2D physics world that manages body/shape
 * registration, fixed-timestep integration, and unique-pair collision resolution.
 *
 * @param {object} [options]
 * @param {{ x: number, y: number }} [options.gravity={ x: 0, y: 0 }] World gravity acceleration
 * @param {number} [options.restitution=0] Default restitution in [0, 1]
 * @param {number} [options.correctionPercent=0.8] Positional correction factor in [0, 1]
 * @param {number} [options.slop=0] Penetration allowance (>= 0)
 * @param {number} [options.solverIterations=1] Number of collision solver passes per step (>= 1)
 * @param {((event: object) => void) | null} [options.onCollision=null] Optional collision callback
 */
export function createPhysicsWorld({
  gravity = zeroVector2(),
  restitution = DEFAULT_RESTITUTION,
  correctionPercent = DEFAULT_CORRECTION_PERCENT,
  slop = DEFAULT_SLOP,
  solverIterations = DEFAULT_SOLVER_ITERATIONS,
  onCollision = null
} = {}) {
  const worldGravity = cloneVector2(assertVector2(gravity, "gravity"));
  const defaultRestitution = assertFiniteInRange(restitution, 0, 1, "restitution");
  const defaultCorrectionPercent = assertFiniteInRange(
    correctionPercent,
    0,
    1,
    "correctionPercent"
  );

  if (typeof slop !== "number" || !Number.isFinite(slop) || slop < 0) {
    throw new RangeError("slop must be a finite number >= 0.");
  }
  if (!Number.isInteger(solverIterations) || solverIterations < 1) {
    throw new RangeError("solverIterations must be an integer >= 1.");
  }
  if (onCollision !== null && typeof onCollision !== "function") {
    throw new TypeError("onCollision must be a function or null.");
  }

  /** @type {Map<object, { body: object, shape: object, offset: { x: number, y: number }, restitution: number | null }>} */
  const entries = new Map();

  /**
   * Register a physics body along with its collision shape metadata and optional offset/restitution.
   *
   * @param {ReturnType<import("./physicsBody.js").createPhysicsBody>} body
   * @param {object} options
   * @param {{ type: "circle", radius: number } | { type: "aabb", width: number, height: number }} options.shape
   * @param {{ x: number, y: number }} [options.offset={ x: 0, y: 0 }]
   * @param {number | null} [options.restitution=null]
   */
  const addBody = (body, options = {}) => {
    assertPhysicsBody(body);

    if (entries.has(body)) {
      throw new Error("Physics body is already registered in this PhysicsWorld.");
    }
    if (!options || typeof options !== "object") {
      throw new TypeError("addBody requires an options object with shape metadata.");
    }

    const shape = normalizeShapeDescriptor(options.shape);
    const offset =
      options.offset === undefined
        ? zeroVector2()
        : cloneVector2(assertVector2(options.offset, "offset"));

    let bodyRestitution = null;
    if (options.restitution !== undefined && options.restitution !== null) {
      bodyRestitution = assertFiniteInRange(options.restitution, 0, 1, "body restitution");
    }

    entries.set(body, {
      body,
      shape,
      offset,
      restitution: bodyRestitution
    });

    return body;
  };

  /**
   * Unregister a physics body from the world.
   *
   * @param {object} body
   * @returns {boolean} True if the body was present and removed
   */
  const removeBody = (body) => entries.delete(body);

  /**
   * Check whether a physics body is currently registered in the world.
   *
   * @param {object} body
   * @returns {boolean}
   */
  const hasBody = (body) => entries.has(body);

  /**
   * Remove all registered bodies from the world.
   */
  const clear = () => {
    entries.clear();
  };

  /**
   * Return a shallow array copy of all registered bodies in registration order.
   *
   * @returns {object[]}
   */
  const getBodies = () => Array.from(entries.keys());

  /**
   * Return the number of registered bodies.
   *
   * @returns {number}
   */
  const getBodyCount = () => entries.size;

  /**
   * Advance all registered bodies by fixed deltaTime and detect/resolve unique-pair collisions.
   *
   * @param {number} deltaTime Fixed timestep in seconds (> 0)
   * @returns {{ deltaTime: number, bodyCount: number, collisions: object[] }}
   */
  const step = (deltaTime) => {
    if (typeof deltaTime !== "number" || !Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new RangeError("step requires a positive finite deltaTime in seconds.");
    }

    const activeEntries = Array.from(entries.values());
    const bodyCount = activeEntries.length;
    const hasGravity = worldGravity.x !== 0 || worldGravity.y !== 0;

    for (let i = 0; i < bodyCount; i += 1) {
      const { body } = activeEntries[i];
      if (hasGravity && !body.isStatic) {
        body.applyForce(scaleVector2(worldGravity, body.mass));
      }
      body.integrate(deltaTime);
    }

    /** @type {Map<string, object>} */
    const uniqueCollisions = new Map();

    for (let iteration = 0; iteration < solverIterations; iteration += 1) {
      for (let i = 0; i < bodyCount; i += 1) {
        const entryA = activeEntries[i];
        for (let j = i + 1; j < bodyCount; j += 1) {
          const entryB = activeEntries[j];

          if (entryA.body.isStatic && entryB.body.isStatic) {
            continue;
          }

          const shapeA = buildWorldShape(entryA);
          const shapeB = buildWorldShape(entryB);
          const manifold = detectCollision(shapeA, shapeB);

          if (!manifold.collided) {
            continue;
          }

          const pairRestitution = resolvePairRestitution(entryA, entryB, defaultRestitution);
          const resolution = resolveCollision(entryA.body, entryB.body, manifold, {
            restitution: pairRestitution,
            correctionPercent: defaultCorrectionPercent,
            slop
          });

          const pairKey = `${i}:${j}`;
          if (!uniqueCollisions.has(pairKey)) {
            uniqueCollisions.set(pairKey, {
              bodyA: entryA.body,
              bodyB: entryB.body,
              manifold,
              resolution,
              restitution: pairRestitution
            });
          }
        }
      }
    }

    const collisions = Array.from(uniqueCollisions.values());
    if (onCollision) {
      for (let i = 0; i < collisions.length; i += 1) {
        onCollision(collisions[i]);
      }
    }

    return {
      deltaTime,
      bodyCount,
      collisions
    };
  };

  return {
    get gravity() {
      return cloneVector2(worldGravity);
    },
    get restitution() {
      return defaultRestitution;
    },
    get correctionPercent() {
      return defaultCorrectionPercent;
    },
    get slop() {
      return slop;
    },
    get solverIterations() {
      return solverIterations;
    },
    addBody,
    removeBody,
    hasBody,
    clear,
    getBodies,
    getBodyCount,
    step
  };
}
