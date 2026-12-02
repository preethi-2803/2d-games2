export const DEFAULT_WORLD_WIDTH = 1280;
export const DEFAULT_WORLD_HEIGHT = 720;

/**
 * Validate that a numeric value is finite and strictly positive.
 *
 * @param {unknown} value
 * @param {string} label
 */
function assertPositiveFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
}

/**
 * Create a coordinate and viewport manager that keeps logical game-world
 * dimensions decoupled from CSS display size and backing-store pixels.
 *
 * @param {object} [options]
 * @param {number} [options.worldWidth=1280] Logical game-world width
 * @param {number} [options.worldHeight=720] Logical game-world height
 */
export function createViewport({
  worldWidth = DEFAULT_WORLD_WIDTH,
  worldHeight = DEFAULT_WORLD_HEIGHT
} = {}) {
  assertPositiveFinite(worldWidth, "worldWidth");
  assertPositiveFinite(worldHeight, "worldHeight");

  let cssWidth = worldWidth;
  let cssHeight = worldHeight;
  let dpr = 1;
  let backingWidth = Math.round(cssWidth * dpr);
  let backingHeight = Math.round(cssHeight * dpr);

  // Baseline static camera state for future camera integration.
  const camera = {
    x: worldWidth * 0.5,
    y: worldHeight * 0.5,
    zoom: 1
  };

  let scale = 1;
  let viewWidth = worldWidth;
  let viewHeight = worldHeight;
  let offsetX = 0;
  let offsetY = 0;

  const recomputeProjection = () => {
    const fitScale = Math.min(cssWidth / worldWidth, cssHeight / worldHeight);
    scale = fitScale * camera.zoom;
    viewWidth = worldWidth * scale;
    viewHeight = worldHeight * scale;
    offsetX = (cssWidth - viewWidth) * 0.5;
    offsetY = (cssHeight - viewHeight) * 0.5;
  };

  recomputeProjection();

  const getCamera = () => ({
    x: camera.x,
    y: camera.y,
    zoom: camera.zoom
  });

  const getMetrics = () => ({
    worldWidth,
    worldHeight,
    cssWidth,
    cssHeight,
    backingWidth,
    backingHeight,
    dpr,
    scale,
    viewWidth,
    viewHeight,
    offsetX,
    offsetY,
    camera: getCamera()
  });

  /**
   * Update CSS display dimensions and device pixel ratio without altering
   * logical game-world dimensions or aspect ratio.
   *
   * @param {number} nextCssWidth Canvas CSS display width
   * @param {number} nextCssHeight Canvas CSS display height
   * @param {number} [nextDpr=dpr] Current device pixel ratio
   */
  const resize = (nextCssWidth, nextCssHeight, nextDpr = dpr) => {
    assertPositiveFinite(nextCssWidth, "cssWidth");
    assertPositiveFinite(nextCssHeight, "cssHeight");
    assertPositiveFinite(nextDpr, "dpr");

    cssWidth = nextCssWidth;
    cssHeight = nextCssHeight;
    dpr = nextDpr;
    backingWidth = Math.round(cssWidth * dpr);
    backingHeight = Math.round(cssHeight * dpr);
    recomputeProjection();

    return getMetrics();
  };

  /**
   * Convert canvas-relative CSS pixel coordinates (compatible with inputManager
   * pointer positions) into logical game-world coordinates.
   *
   * @param {number} x CSS pixel X relative to canvas top-left
   * @param {number} y CSS pixel Y relative to canvas top-left
   * @returns {{ x: number, y: number }}
   */
  const screenToWorld = (x, y) => {
    if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) {
      throw new TypeError("screenToWorld requires finite numeric coordinates (x, y).");
    }

    return {
      x: (x - cssWidth * 0.5) / scale + camera.x,
      y: (y - cssHeight * 0.5) / scale + camera.y
    };
  };

  /**
   * Convert logical game-world coordinates into canvas-relative CSS pixel coordinates.
   *
   * @param {number} x Logical world X
   * @param {number} y Logical world Y
   * @returns {{ x: number, y: number }}
   */
  const worldToScreen = (x, y) => {
    if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) {
      throw new TypeError("worldToScreen requires finite numeric coordinates (x, y).");
    }

    return {
      x: cssWidth * 0.5 + (x - camera.x) * scale,
      y: cssHeight * 0.5 + (y - camera.y) * scale
    };
  };

  /**
   * Check whether a logical world point falls within [0, worldWidth] x [0, worldHeight].
   *
   * @param {number} x Logical world X
   * @param {number} y Logical world Y
   * @returns {boolean}
   */
  const isPointInWorld = (x, y) =>
    typeof x === "number" &&
    Number.isFinite(x) &&
    typeof y === "number" &&
    Number.isFinite(y) &&
    x >= 0 &&
    x <= worldWidth &&
    y >= 0 &&
    y <= worldHeight;

  /**
   * Safely convert an inputManager pointer snapshot/position into world space.
   * Returns null when no pointer position is available.
   *
   * @param {{ x: number | null, y: number | null, hasPosition?: boolean } | null | undefined} pointer
   * @returns {{ x: number, y: number, inWorldBounds: boolean } | null}
   */
  const pointerToWorld = (pointer) => {
    if (
      !pointer ||
      pointer.hasPosition === false ||
      typeof pointer.x !== "number" ||
      !Number.isFinite(pointer.x) ||
      typeof pointer.y !== "number" ||
      !Number.isFinite(pointer.y)
    ) {
      return null;
    }

    const worldPoint = screenToWorld(pointer.x, pointer.y);
    return {
      x: worldPoint.x,
      y: worldPoint.y,
      inWorldBounds: isPointInWorld(worldPoint.x, worldPoint.y)
    };
  };

  /**
   * Return the logical world-space bounds currently visible across the full canvas.
   *
   * @returns {{ left: number, top: number, right: number, bottom: number, width: number, height: number }}
   */
  const getVisibleWorldBounds = () => {
    const topLeft = screenToWorld(0, 0);
    const bottomRight = screenToWorld(cssWidth, cssHeight);
    return {
      left: topLeft.x,
      top: topLeft.y,
      right: bottomRight.x,
      bottom: bottomRight.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y
    };
  };

  /**
   * Apply a DPR-aware CSS-pixel transform to a 2D canvas context.
   *
   * @param {CanvasRenderingContext2D} ctx
   */
  const applyScreenTransform = (ctx) => {
    if (!ctx || typeof ctx.setTransform !== "function") {
      throw new TypeError("applyScreenTransform requires a 2D rendering context with setTransform.");
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  /**
   * Apply a DPR-aware logical-world transform to a 2D canvas context.
   *
   * @param {CanvasRenderingContext2D} ctx
   */
  const applyWorldTransform = (ctx) => {
    if (!ctx || typeof ctx.setTransform !== "function") {
      throw new TypeError("applyWorldTransform requires a 2D rendering context with setTransform.");
    }
    const worldScale = dpr * scale;
    const translateX = dpr * (cssWidth * 0.5 - camera.x * scale);
    const translateY = dpr * (cssHeight * 0.5 - camera.y * scale);
    ctx.setTransform(worldScale, 0, 0, worldScale, translateX, translateY);
  };

  return {
    get worldWidth() {
      return worldWidth;
    },
    get worldHeight() {
      return worldHeight;
    },
    get cssWidth() {
      return cssWidth;
    },
    get cssHeight() {
      return cssHeight;
    },
    get backingWidth() {
      return backingWidth;
    },
    get backingHeight() {
      return backingHeight;
    },
    get dpr() {
      return dpr;
    },
    get scale() {
      return scale;
    },
    get viewWidth() {
      return viewWidth;
    },
    get viewHeight() {
      return viewHeight;
    },
    get offsetX() {
      return offsetX;
    },
    get offsetY() {
      return offsetY;
    },
    resize,
    screenToWorld,
    worldToScreen,
    pointerToWorld,
    isPointInWorld,
    getVisibleWorldBounds,
    applyScreenTransform,
    applyWorldTransform,
    getCamera,
    getMetrics
  };
}
