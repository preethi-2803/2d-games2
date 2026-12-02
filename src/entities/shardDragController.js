import {
  addVector2,
  magnitudeSquaredVector2,
  scaleVector2,
  subtractVector2
} from "../physics/vector2.js";

export const DEFAULT_DRAG_STIFFNESS = 180;
export const DEFAULT_DRAG_DAMPING = 2 * Math.sqrt(DEFAULT_DRAG_STIFFNESS);
export const DEFAULT_MAX_DRAG_FORCE_PER_MASS = 4500;

/**
 * Clamp a numeric value to [min, max].
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Clamp a 2D vector's Euclidean magnitude without mutating the input vector.
 *
 * @param {{ x: number, y: number }} vector
 * @param {number} maxMagnitude
 * @returns {{ x: number, y: number }}
 */
function clampVectorMagnitude(vector, maxMagnitude) {
  const magSq = magnitudeSquaredVector2(vector);
  if (magSq <= maxMagnitude * maxMagnitude) {
    return vector;
  }
  const mag = Math.sqrt(magSq);
  return scaleVector2(vector, maxMagnitude / mag);
}

/**
 * Validate required dependencies for createShardDragController.
 */
function assertDependencies(shardManager, inputManager, viewport) {
  if (
    !shardManager ||
    typeof shardManager !== "object" ||
    typeof shardManager.findShardAtPoint !== "function" ||
    typeof shardManager.hasShard !== "function"
  ) {
    throw new TypeError(
      "createShardDragController requires a shardManager with findShardAtPoint() and hasShard()."
    );
  }
  if (
    !inputManager ||
    typeof inputManager !== "object" ||
    typeof inputManager.getPointerPosition !== "function" ||
    typeof inputManager.isPointerDown !== "function"
  ) {
    throw new TypeError(
      "createShardDragController requires an inputManager with getPointerPosition() and isPointerDown()."
    );
  }
  if (
    !viewport ||
    typeof viewport !== "object" ||
    typeof viewport.pointerToWorld !== "function" ||
    typeof viewport.worldWidth !== "number" ||
    !Number.isFinite(viewport.worldWidth) ||
    viewport.worldWidth <= 0 ||
    typeof viewport.worldHeight !== "number" ||
    !Number.isFinite(viewport.worldHeight) ||
    viewport.worldHeight <= 0
  ) {
    throw new TypeError(
      "createShardDragController requires a viewport with pointerToWorld(), worldWidth, and worldHeight."
    );
  }
}

/**
 * Create a DOM-free controller that handles shard hover, selection, and
 * physical spring-damper dragging via inputManager, viewport, and shardManager.
 *
 * @param {object} options
 * @param {ReturnType<import("./shardManager.js").createShardManager>} options.shardManager
 * @param {ReturnType<import("../core/inputManager.js").createInputManager>} options.inputManager
 * @param {ReturnType<import("../render/viewport.js").createViewport>} options.viewport
 * @param {number} [options.stiffness=180] Spring stiffness per unit mass
 * @param {number} [options.damping] Critically damped velocity damping per unit mass
 * @param {number} [options.maxForcePerMass=4500] Maximum drag acceleration/force per unit mass
 * @param {boolean} [options.clampToWorldBounds=true] Clamp drag target to [0, worldWidth] x [0, worldHeight]
 */
export function createShardDragController({
  shardManager,
  inputManager,
  viewport,
  stiffness = DEFAULT_DRAG_STIFFNESS,
  damping = DEFAULT_DRAG_DAMPING,
  maxForcePerMass = DEFAULT_MAX_DRAG_FORCE_PER_MASS,
  clampToWorldBounds = true
} = {}) {
  assertDependencies(shardManager, inputManager, viewport);

  if (typeof stiffness !== "number" || !Number.isFinite(stiffness) || stiffness <= 0) {
    throw new RangeError("stiffness must be a positive finite number.");
  }
  if (typeof damping !== "number" || !Number.isFinite(damping) || damping < 0) {
    throw new RangeError("damping must be a finite number >= 0.");
  }
  if (
    typeof maxForcePerMass !== "number" ||
    !Number.isFinite(maxForcePerMass) ||
    maxForcePerMass <= 0
  ) {
    throw new RangeError("maxForcePerMass must be a positive finite number.");
  }
  if (typeof clampToWorldBounds !== "boolean") {
    throw new TypeError("clampToWorldBounds must be a boolean.");
  }

  let hoveredShard = null;
  let selectedShard = null;
  let draggedShard = null;
  let wasPrimaryDown = Boolean(inputManager.isPointerDown(0));

  const clearHover = () => {
    if (hoveredShard) {
      hoveredShard.setHovered(false);
      hoveredShard = null;
    }
  };

  const setHoveredShard = (nextShard) => {
    if (hoveredShard === nextShard) {
      return;
    }
    if (hoveredShard) {
      hoveredShard.setHovered(false);
    }
    hoveredShard = nextShard;
    if (hoveredShard) {
      hoveredShard.setHovered(true);
    }
  };

  const clearSelection = () => {
    if (selectedShard) {
      selectedShard.setSelected(false);
      selectedShard = null;
    }
  };

  const releaseDrag = () => {
    if (draggedShard) {
      draggedShard.setDragging(false);
      draggedShard = null;
    }
  };

  const reconcileRemovedShards = () => {
    if (hoveredShard && !shardManager.hasShard(hoveredShard)) {
      hoveredShard.setHovered(false);
      hoveredShard = null;
    }
    if (selectedShard && !shardManager.hasShard(selectedShard)) {
      selectedShard.setSelected(false);
      selectedShard = null;
    }
    if (draggedShard && !shardManager.hasShard(draggedShard)) {
      draggedShard.setDragging(false);
      draggedShard = null;
    }
  };

  /**
   * Clear hover, selection, and active drag state and sync the primary pointer
   * state so a pointer already held before entering PLAYING cannot auto-grab.
   */
  const reset = () => {
    releaseDrag();
    clearSelection();
    clearHover();
    wasPrimaryDown = Boolean(inputManager.isPointerDown(0));
  };

  /**
   * Poll inputManager/viewport and apply spring-damper drag forces before
   * PhysicsWorld.step(deltaTime).
   *
   * @param {number} [deltaTime] Fixed simulation step in seconds
   */
  const update = (deltaTime) => {
    if (
      deltaTime !== undefined &&
      (typeof deltaTime !== "number" || !Number.isFinite(deltaTime) || deltaTime <= 0)
    ) {
      throw new RangeError("update requires a positive finite deltaTime when provided.");
    }

    reconcileRemovedShards();

    const pointerPos = inputManager.getPointerPosition();
    const worldPoint = viewport.pointerToWorld(pointerPos);
    const isDownNow = Boolean(inputManager.isPointerDown(0));
    const justPressed = !wasPrimaryDown && isDownNow;
    const justReleased = wasPrimaryDown && !isDownNow;
    wasPrimaryDown = isDownNow;

    const isInsideCanvas = Boolean(
      pointerPos && pointerPos.hasPosition && pointerPos.isInside && worldPoint
    );

    // Update hover state: clear hover whenever pointer is outside canvas.
    if (!isInsideCanvas) {
      clearHover();
    } else if (draggedShard) {
      setHoveredShard(draggedShard.containsPoint(worldPoint) ? draggedShard : null);
    } else {
      const candidate = shardManager.findShardAtPoint(worldPoint);
      setHoveredShard(candidate && !candidate.body.isStatic ? candidate : null);
    }

    // Release active drag on pointer-up, pointer-cancel, blur, or lost pointer state.
    if (draggedShard && (!isDownNow || justReleased || !worldPoint)) {
      releaseDrag();
    }

    // Handle fresh primary-pointer press inside PLAYING.
    if (justPressed && worldPoint) {
      const hitShard = shardManager.findShardAtPoint(worldPoint);
      if (hitShard && !hitShard.body.isStatic) {
        if (selectedShard && selectedShard !== hitShard) {
          selectedShard.setSelected(false);
        }
        selectedShard = hitShard;
        selectedShard.setSelected(true);

        const grabOffset = subtractVector2(hitShard.body.position, worldPoint);
        draggedShard = hitShard;
        draggedShard.setDragging(true, grabOffset);
      } else {
        clearSelection();
      }
    }

    // Apply mass-normalized spring-damper force while dragging (even outside canvas).
    if (draggedShard && isDownNow && worldPoint) {
      const rawTarget = addVector2(worldPoint, draggedShard.dragOffset);
      const targetPos = clampToWorldBounds
        ? {
            x: clamp(rawTarget.x, 0, viewport.worldWidth),
            y: clamp(rawTarget.y, 0, viewport.worldHeight)
          }
        : rawTarget;

      const mass = draggedShard.body.mass;
      const displacement = subtractVector2(targetPos, draggedShard.body.position);
      const springForce = scaleVector2(displacement, stiffness * mass);
      const dampingForce = scaleVector2(draggedShard.body.velocity, -damping * mass);
      const desiredForce = addVector2(springForce, dampingForce);
      const clampedForce = clampVectorMagnitude(desiredForce, maxForcePerMass * mass);

      draggedShard.body.applyForce(clampedForce);
    }
  };

  const getSnapshot = () => ({
    hoveredShardId: hoveredShard ? hoveredShard.id : null,
    selectedShardId: selectedShard ? selectedShard.id : null,
    draggedShardId: draggedShard ? draggedShard.id : null,
    isDragging: draggedShard !== null
  });

  return {
    get hoveredShard() {
      return hoveredShard;
    },
    get selectedShard() {
      return selectedShard;
    },
    get draggedShard() {
      return draggedShard;
    },
    get stiffness() {
      return stiffness;
    },
    get damping() {
      return damping;
    },
    get maxForcePerMass() {
      return maxForcePerMass;
    },
    update,
    reset,
    getSnapshot
  };
}
