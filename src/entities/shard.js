import {
  addVector2,
  assertVector2,
  cloneVector2,
  distanceSquaredVector2,
  zeroVector2
} from "../physics/vector2.js";
import { createPhysicsBody } from "../physics/physicsBody.js";
import { SHAPE_TYPES, createAabbFromCenter, createCircleShape } from "../physics/collision.js";

export const DEFAULT_SHARD_VISUAL = Object.freeze({
  fillColor: "rgba(196, 54, 88, 0.62)",
  strokeColor: "rgba(224, 190, 120, 0.72)",
  glowColor: "rgba(224, 190, 120, 0.35)",
  facetCount: 6,
  opacity: 1
});

/**
 * Validate a non-empty string value.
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
 * Validate and normalize a shard collision shape descriptor.
 *
 * @param {unknown} shape
 * @returns {{ type: "circle", radius: number } | { type: "aabb", width: number, height: number }}
 */
function normalizeShardShape(shape) {
  if (!shape || typeof shape !== "object") {
    throw new TypeError("createShard requires a shape object in options.shape.");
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
    `Unsupported shard shape type: ${String(shape.type)}. Expected "${SHAPE_TYPES.CIRCLE}" or "${SHAPE_TYPES.AABB}".`
  );
}

/**
 * Validate and normalize stained-glass visual metadata.
 *
 * @param {unknown} visual
 * @returns {{ fillColor: string, strokeColor: string, glowColor: string, facetCount: number, opacity: number }}
 */
function normalizeShardVisual(visual) {
  if (visual !== undefined && (!visual || typeof visual !== "object")) {
    throw new TypeError("visual must be an object when provided.");
  }

  const input = visual ?? {};
  const fillColor =
    input.fillColor === undefined
      ? DEFAULT_SHARD_VISUAL.fillColor
      : assertNonEmptyString(input.fillColor, "visual.fillColor");
  const strokeColor =
    input.strokeColor === undefined
      ? DEFAULT_SHARD_VISUAL.strokeColor
      : assertNonEmptyString(input.strokeColor, "visual.strokeColor");
  const glowColor =
    input.glowColor === undefined
      ? DEFAULT_SHARD_VISUAL.glowColor
      : assertNonEmptyString(input.glowColor, "visual.glowColor");

  const facetCount =
    input.facetCount === undefined ? DEFAULT_SHARD_VISUAL.facetCount : input.facetCount;
  if (!Number.isInteger(facetCount) || facetCount < 3) {
    throw new RangeError("visual.facetCount must be an integer >= 3.");
  }

  const opacity =
    input.opacity === undefined
      ? DEFAULT_SHARD_VISUAL.opacity
      : assertFiniteInRange(input.opacity, 0, 1, "visual.opacity");

  return {
    fillColor,
    strokeColor,
    glowColor,
    facetCount,
    opacity
  };
}

/**
 * Validate a PhysicsWorld-compatible object.
 *
 * @param {unknown} physicsWorld
 */
function assertPhysicsWorld(physicsWorld) {
  if (
    !physicsWorld ||
    typeof physicsWorld !== "object" ||
    typeof physicsWorld.hasBody !== "function" ||
    typeof physicsWorld.addBody !== "function" ||
    typeof physicsWorld.removeBody !== "function"
  ) {
    throw new TypeError(
      "physicsWorld must provide hasBody(body), addBody(body, options), and removeBody(body)."
    );
  }
}

/**
 * Create a reusable stained-glass shard entity composing physics, collision
 * metadata, visual data, and interaction state without DOM dependencies.
 *
 * @param {object} options
 * @param {string} options.id Unique non-empty shard identifier
 * @param {{ type: "circle", radius: number } | { type: "aabb", width: number, height: number }} options.shape
 * @param {{ x: number, y: number }} [options.position]
 * @param {{ x: number, y: number }} [options.velocity]
 * @param {{ x: number, y: number }} [options.acceleration]
 * @param {number} [options.mass]
 * @param {"dynamic" | "static"} [options.type]
 * @param {boolean} [options.isStatic]
 * @param {number} [options.linearDamping=0]
 * @param {{ x: number, y: number }} [options.offset]
 * @param {number | null} [options.restitution=null]
 * @param {object} [options.visual]
 */
export function createShard(options = {}) {
  if (!options || typeof options !== "object") {
    throw new TypeError("createShard requires an options object.");
  }

  const shardId = assertNonEmptyString(options.id, "id");
  const shape = normalizeShardShape(options.shape);
  const offset =
    options.offset === undefined
      ? zeroVector2()
      : cloneVector2(assertVector2(options.offset, "offset"));

  let restitution = null;
  if (options.restitution !== undefined && options.restitution !== null) {
    restitution = assertFiniteInRange(options.restitution, 0, 1, "restitution");
  }

  const body = createPhysicsBody({
    position: options.position,
    velocity: options.velocity,
    acceleration: options.acceleration,
    mass: options.mass,
    type: options.type,
    isStatic: options.isStatic,
    linearDamping: options.linearDamping
  });

  const visual = normalizeShardVisual(options.visual);

  const interaction = {
    isHovered: false,
    isSelected: false,
    isDragging: false,
    dragOffset: zeroVector2()
  };

  const setHovered = (hovered) => {
    if (typeof hovered !== "boolean") {
      throw new TypeError("setHovered requires a boolean.");
    }
    interaction.isHovered = hovered;
  };

  const setSelected = (selected) => {
    if (typeof selected !== "boolean") {
      throw new TypeError("setSelected requires a boolean.");
    }
    interaction.isSelected = selected;
  };

  const setDragOffset = (nextOffset) => {
    const validated = cloneVector2(assertVector2(nextOffset, "dragOffset"));
    interaction.dragOffset.x = validated.x;
    interaction.dragOffset.y = validated.y;
  };

  const setDragging = (dragging, nextOffset = null) => {
    if (typeof dragging !== "boolean") {
      throw new TypeError("setDragging requires a boolean.");
    }
    interaction.isDragging = dragging;
    if (dragging) {
      if (nextOffset !== null && nextOffset !== undefined) {
        setDragOffset(nextOffset);
      }
    } else {
      interaction.dragOffset.x = 0;
      interaction.dragOffset.y = 0;
    }
  };

  const clearInteraction = () => {
    interaction.isHovered = false;
    interaction.isSelected = false;
    interaction.isDragging = false;
    interaction.dragOffset.x = 0;
    interaction.dragOffset.y = 0;
  };

  /**
   * Test whether a logical world-space point lies inside or on the boundary
   * (inclusive) of this shard's collision shape, accounting for shape offset.
   *
   * @param {{ x: number, y: number }} worldPoint
   * @returns {boolean}
   */
  const containsPoint = (worldPoint) => {
    const point = assertVector2(worldPoint, "worldPoint");
    const center = addVector2(body.position, offset);

    if (shape.type === SHAPE_TYPES.CIRCLE) {
      return distanceSquaredVector2(point, center) <= shape.radius * shape.radius;
    }

    const box = createAabbFromCenter({
      x: center.x,
      y: center.y,
      width: shape.width,
      height: shape.height
    });

    return (
      point.x >= box.x &&
      point.x <= box.x + box.width &&
      point.y >= box.y &&
      point.y <= box.y + box.height
    );
  };

  /**
   * Register this shard's physics body and collision metadata with a PhysicsWorld.
   * Uses hasBody() to prevent duplicate registration; returns true if added,
   * or false if already registered.
   *
   * @param {ReturnType<import("../physics/physicsWorld.js").createPhysicsWorld>} physicsWorld
   * @returns {boolean}
   */
  const registerWithWorld = (physicsWorld) => {
    assertPhysicsWorld(physicsWorld);
    if (physicsWorld.hasBody(body)) {
      return false;
    }
    physicsWorld.addBody(body, {
      shape: { ...shape },
      offset: cloneVector2(offset),
      restitution
    });
    return true;
  };

  /**
   * Safely unregister this shard's physics body from a PhysicsWorld and clear
   * any active interaction state. Returns true if the body was present and removed.
   *
   * @param {ReturnType<import("../physics/physicsWorld.js").createPhysicsWorld>} physicsWorld
   * @returns {boolean}
   */
  const unregisterFromWorld = (physicsWorld) => {
    assertPhysicsWorld(physicsWorld);
    clearInteraction();
    if (!physicsWorld.hasBody(body)) {
      return false;
    }
    return physicsWorld.removeBody(body);
  };

  /**
   * Return a defensive snapshot of identity, physics, shape, visual, and interaction data.
   */
  const getSnapshot = () => ({
    id: shardId,
    bodyType: body.type,
    isStatic: body.isStatic,
    mass: body.mass,
    linearDamping: body.linearDamping,
    position: body.position,
    velocity: body.velocity,
    shape: { ...shape },
    offset: cloneVector2(offset),
    restitution,
    visual: { ...visual },
    interaction: {
      isHovered: interaction.isHovered,
      isSelected: interaction.isSelected,
      isDragging: interaction.isDragging,
      dragOffset: cloneVector2(interaction.dragOffset)
    }
  });

  return {
    get id() {
      return shardId;
    },
    get body() {
      return body;
    },
    get shape() {
      return { ...shape };
    },
    get offset() {
      return cloneVector2(offset);
    },
    get restitution() {
      return restitution;
    },
    get visual() {
      return { ...visual };
    },
    get isHovered() {
      return interaction.isHovered;
    },
    get isSelected() {
      return interaction.isSelected;
    },
    get isDragging() {
      return interaction.isDragging;
    },
    get dragOffset() {
      return cloneVector2(interaction.dragOffset);
    },
    get interaction() {
      return {
        isHovered: interaction.isHovered,
        isSelected: interaction.isSelected,
        isDragging: interaction.isDragging,
        dragOffset: cloneVector2(interaction.dragOffset)
      };
    },
    setHovered,
    setSelected,
    setDragging,
    setDragOffset,
    clearInteraction,
    containsPoint,
    registerWithWorld,
    unregisterFromWorld,
    getSnapshot
  };
}
