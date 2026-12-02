const STAINED_GLASS_PALETTE = Object.freeze([
  "rgba(196, 54, 88, 0.62)",
  "rgba(54, 118, 206, 0.62)",
  "rgba(222, 178, 86, 0.62)",
  "rgba(42, 152, 126, 0.62)",
  "rgba(142, 82, 194, 0.62)",
  "rgba(208, 104, 64, 0.62)"
]);

const DEFAULT_RING_FACTORS = Object.freeze([1.06, 1, 0.72, 0.42, 0.16]);

const LEAD_STROKE = "rgba(224, 190, 120, 0.72)";
const LEAD_OUTER_RIM = "rgba(224, 190, 120, 0.34)";
const LEAD_DARK = "#0c0e16";
const MEDALLION_BACKING = "rgba(10, 13, 22, 0.88)";
const CHANNEL_FILL = "rgba(7, 9, 16, 0.92)";
const CHANNEL_BORDER = "rgba(224, 190, 120, 0.56)";
const CHANNEL_GUIDE = "rgba(242, 236, 225, 0.24)";
const CHANNEL_ENDPOINT_FILL = "#e0be78";
const DEFAULT_CHANNEL_WIDTH = 28;
const DEFAULT_BOX_CORNER_RADIUS = 10;

export const DEFAULT_ROSE_WINDOW_LAYOUT = Object.freeze({
  center: Object.freeze({ x: 640, y: 360 }),
  outerRadius: 270,
  innerRadius: 112,
  sectorCount: 12,
  rotationOffset: -Math.PI / 2,
  ringFactors: DEFAULT_RING_FACTORS,
  palette: STAINED_GLASS_PALETTE,
  channels: Object.freeze([])
});

function assertFiniteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
  return value;
}

function assertPositiveFinite(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite number.`);
  }
  return value;
}

function assertPoint(point, label) {
  if (!point || typeof point !== "object") {
    throw new TypeError(`${label} must be an object with finite x and y properties.`);
  }
  return {
    x: assertFiniteNumber(point.x, `${label}.x`),
    y: assertFiniteNumber(point.y, `${label}.y`)
  };
}

function validateChannelDescriptor(channel, index) {
  if (!channel || typeof channel !== "object") {
    throw new TypeError(`channels[${index}] must be a channel descriptor object.`);
  }

  if (channel.kind === "line") {
    const start = assertPoint(channel.start, `channels[${index}].start`);
    const end = assertPoint(channel.end, `channels[${index}].end`);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (dx * dx + dy * dy === 0) {
      throw new RangeError(`channels[${index}] line channel must have distinct start and end points.`);
    }
    const width =
      channel.width === undefined
        ? DEFAULT_CHANNEL_WIDTH
        : assertPositiveFinite(channel.width, `channels[${index}].width`);

    return {
      kind: "line",
      start,
      end,
      width
    };
  }

  if (channel.kind === "box") {
    const minX = assertFiniteNumber(channel.minX, `channels[${index}].minX`);
    const maxX = assertFiniteNumber(channel.maxX, `channels[${index}].maxX`);
    const minY = assertFiniteNumber(channel.minY, `channels[${index}].minY`);
    const maxY = assertFiniteNumber(channel.maxY, `channels[${index}].maxY`);
    if (minX >= maxX) {
      throw new RangeError(`channels[${index}].minX must be strictly less than maxX.`);
    }
    if (minY >= maxY) {
      throw new RangeError(`channels[${index}].minY must be strictly less than maxY.`);
    }
    const cornerRadius =
      channel.cornerRadius === undefined
        ? DEFAULT_BOX_CORNER_RADIUS
        : assertFiniteNumber(channel.cornerRadius, `channels[${index}].cornerRadius`);
    if (cornerRadius < 0) {
      throw new RangeError(`channels[${index}].cornerRadius must be >= 0.`);
    }

    return {
      kind: "box",
      minX,
      maxX,
      minY,
      maxY,
      cornerRadius
    };
  }

  throw new RangeError(
    `channels[${index}].kind "${String(channel.kind)}" is unsupported. Expected "line" or "box".`
  );
}

function normalizeAndCloneLayout(rawLayout) {
  if (rawLayout !== undefined && (!rawLayout || typeof rawLayout !== "object" || Array.isArray(rawLayout))) {
    throw new TypeError("layout must be a plain configuration object when provided.");
  }

  const input = rawLayout ?? DEFAULT_ROSE_WINDOW_LAYOUT;

  const center =
    input.center === undefined
      ? { x: DEFAULT_ROSE_WINDOW_LAYOUT.center.x, y: DEFAULT_ROSE_WINDOW_LAYOUT.center.y }
      : assertPoint(input.center, "layout.center");

  const outerRadius =
    input.outerRadius === undefined
      ? DEFAULT_ROSE_WINDOW_LAYOUT.outerRadius
      : assertPositiveFinite(input.outerRadius, "layout.outerRadius");

  const innerRadius =
    input.innerRadius === undefined
      ? DEFAULT_ROSE_WINDOW_LAYOUT.innerRadius
      : assertFiniteNumber(input.innerRadius, "layout.innerRadius");
  if (innerRadius < 0 || innerRadius >= outerRadius) {
    throw new RangeError("layout.innerRadius must be >= 0 and < layout.outerRadius.");
  }

  const sectorCount =
    input.sectorCount === undefined ? DEFAULT_ROSE_WINDOW_LAYOUT.sectorCount : input.sectorCount;
  if (!Number.isInteger(sectorCount) || sectorCount < 3) {
    throw new RangeError("layout.sectorCount must be an integer >= 3.");
  }

  const rotationOffset =
    input.rotationOffset === undefined
      ? DEFAULT_ROSE_WINDOW_LAYOUT.rotationOffset
      : assertFiniteNumber(input.rotationOffset, "layout.rotationOffset");

  const rawRingFactors =
    input.ringFactors === undefined ? DEFAULT_ROSE_WINDOW_LAYOUT.ringFactors : input.ringFactors;
  if (!Array.isArray(rawRingFactors) || rawRingFactors.length === 0) {
    throw new TypeError("layout.ringFactors must be a non-empty array of positive finite numbers.");
  }
  const ringFactors = rawRingFactors.map((factor, index) =>
    assertPositiveFinite(factor, `layout.ringFactors[${index}]`)
  );

  const rawPalette =
    input.palette === undefined ? DEFAULT_ROSE_WINDOW_LAYOUT.palette : input.palette;
  if (!Array.isArray(rawPalette) || rawPalette.length === 0) {
    throw new TypeError("layout.palette must be a non-empty array of color strings.");
  }
  const palette = rawPalette.map((color, index) => {
    if (typeof color !== "string" || color.trim().length === 0) {
      throw new TypeError(`layout.palette[${index}] must be a non-empty color string.`);
    }
    return color;
  });

  const rawChannels =
    input.channels === undefined ? DEFAULT_ROSE_WINDOW_LAYOUT.channels : input.channels;
  if (!Array.isArray(rawChannels)) {
    throw new TypeError("layout.channels must be an array.");
  }
  const channels = rawChannels.map((channel, index) => validateChannelDescriptor(channel, index));

  return {
    center,
    outerRadius,
    innerRadius,
    sectorCount,
    rotationOffset,
    ringFactors,
    palette,
    channels
  };
}

function cloneLayout(layout) {
  return {
    center: { x: layout.center.x, y: layout.center.y },
    outerRadius: layout.outerRadius,
    innerRadius: layout.innerRadius,
    sectorCount: layout.sectorCount,
    rotationOffset: layout.rotationOffset,
    ringFactors: layout.ringFactors.slice(),
    palette: layout.palette.slice(),
    channels: layout.channels.map((ch) =>
      ch.kind === "line"
        ? {
            kind: "line",
            start: { x: ch.start.x, y: ch.start.y },
            end: { x: ch.end.x, y: ch.end.y },
            width: ch.width
          }
        : {
            kind: "box",
            minX: ch.minX,
            maxX: ch.maxX,
            minY: ch.minY,
            maxY: ch.maxY,
            cornerRadius: ch.cornerRadius
          }
    )
  };
}

/**
 * Precompute static sector, ring, spoke, and channel geometry whenever a layout
 * is initialized or updated so render() creates zero geometry arrays per frame.
 */
function buildStaticGeometry(layout) {
  const cx = layout.center.x;
  const cy = layout.center.y;
  const outerRadius = layout.outerRadius;
  const innerRadius = layout.innerRadius;
  const sectorCount = layout.sectorCount;
  const step = (Math.PI * 2) / sectorCount;

  let minRingRadius = innerRadius;
  const rings = new Array(layout.ringFactors.length);
  for (let i = 0; i < layout.ringFactors.length; i += 1) {
    const factor = layout.ringFactors[i];
    const radius = outerRadius * factor;
    if (radius < minRingRadius) {
      minRingRadius = radius;
    }
    rings[i] = {
      radius,
      lineWidth: factor === 1 ? 2.5 : 1.25,
      strokeStyle: factor > 1 ? LEAD_OUTER_RIM : LEAD_STROKE
    };
  }

  const sectors = new Array(sectorCount);
  const spokeInnerRadius = Math.max(0, minRingRadius);
  for (let i = 0; i < sectorCount; i += 1) {
    const startAngle = i * step + layout.rotationOffset;
    const endAngle = startAngle + step;
    const cos = Math.cos(startAngle);
    const sin = Math.sin(startAngle);
    sectors[i] = {
      startAngle,
      endAngle,
      fillStyle: layout.palette[i % layout.palette.length],
      spokeStartX: cx + cos * spokeInnerRadius,
      spokeStartY: cy + sin * spokeInnerRadius,
      spokeEndX: cx + cos * outerRadius,
      spokeEndY: cy + sin * outerRadius
    };
  }

  const channels = layout.channels.map((ch) => {
    if (ch.kind === "line") {
      return {
        kind: "line",
        startX: ch.start.x,
        startY: ch.start.y,
        endX: ch.end.x,
        endY: ch.end.y,
        width: ch.width,
        borderWidth: ch.width + 3
      };
    }
    return {
      kind: "box",
      x: ch.minX,
      y: ch.minY,
      width: ch.maxX - ch.minX,
      height: ch.maxY - ch.minY,
      cornerRadius: ch.cornerRadius
    };
  });

  return {
    cx,
    cy,
    outerRadius,
    innerRadius,
    medallionRadius: outerRadius * 1.09,
    sectors,
    rings,
    channels
  };
}

function assertRenderArguments(ctx, viewport) {
  if (
    !ctx ||
    typeof ctx !== "object" ||
    typeof ctx.save !== "function" ||
    typeof ctx.restore !== "function" ||
    typeof ctx.clearRect !== "function" ||
    typeof ctx.fillRect !== "function" ||
    typeof ctx.beginPath !== "function" ||
    typeof ctx.arc !== "function" ||
    typeof ctx.moveTo !== "function" ||
    typeof ctx.lineTo !== "function" ||
    typeof ctx.closePath !== "function" ||
    typeof ctx.fill !== "function" ||
    typeof ctx.stroke !== "function" ||
    typeof ctx.createRadialGradient !== "function"
  ) {
    throw new TypeError("render requires a valid CanvasRenderingContext2D-compatible context.");
  }

  if (
    !viewport ||
    typeof viewport !== "object" ||
    typeof viewport.applyScreenTransform !== "function" ||
    typeof viewport.applyWorldTransform !== "function" ||
    typeof viewport.cssWidth !== "number" ||
    !Number.isFinite(viewport.cssWidth) ||
    viewport.cssWidth <= 0 ||
    typeof viewport.cssHeight !== "number" ||
    !Number.isFinite(viewport.cssHeight) ||
    viewport.cssHeight <= 0
  ) {
    throw new TypeError("render requires a valid viewport instance.");
  }
}

/**
 * Create a read-only, DOM-free Canvas 2D renderer for the cathedral rose-window
 * environment and puzzle channels in logical 1280x720 world coordinates.
 *
 * @param {object} [options]
 * @param {object} [options.layout] Optional custom rose-window layout descriptor
 */
export function createRoseWindowRenderer({ layout } = {}) {
  let currentLayout = normalizeAndCloneLayout(layout);
  let geometry = buildStaticGeometry(currentLayout);

  const setLayout = (nextLayout) => {
    currentLayout = normalizeAndCloneLayout(nextLayout);
    geometry = buildStaticGeometry(currentLayout);
    return cloneLayout(currentLayout);
  };

  const getLayout = () => cloneLayout(currentLayout);

  const drawBackdropPass = (ctx, cssWidth, cssHeight) => {
    const cx = cssWidth * 0.5;
    const cy = cssHeight * 0.5;
    const minDim = Math.min(cssWidth, cssHeight);
    const maxDim = Math.max(cssWidth, cssHeight);

    ctx.save();
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const backdrop = ctx.createRadialGradient(
      cx,
      cy,
      Math.max(12, minDim * 0.04),
      cx,
      cy,
      Math.max(24, maxDim * 0.7)
    );
    backdrop.addColorStop(0, "rgba(38, 52, 88, 0.34)");
    backdrop.addColorStop(0.55, "rgba(15, 20, 34, 0.84)");
    backdrop.addColorStop(1, "rgba(7, 9, 15, 1)");
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.restore();
  };

  const drawChannels = (ctx) => {
    const channels = geometry.channels;
    for (let i = 0; i < channels.length; i += 1) {
      const ch = channels[i];
      if (ch.kind === "line") {
        ctx.lineCap = "round";

        // Outer gold/leadwork channel rim
        ctx.beginPath();
        ctx.moveTo(ch.startX, ch.startY);
        ctx.lineTo(ch.endX, ch.endY);
        ctx.lineWidth = ch.borderWidth;
        ctx.strokeStyle = CHANNEL_BORDER;
        ctx.stroke();

        // Recessed obsidian track interior
        ctx.beginPath();
        ctx.moveTo(ch.startX, ch.startY);
        ctx.lineTo(ch.endX, ch.endY);
        ctx.lineWidth = ch.width;
        ctx.strokeStyle = CHANNEL_FILL;
        ctx.stroke();

        // Subtle centerline guide
        ctx.beginPath();
        ctx.moveTo(ch.startX, ch.startY);
        ctx.lineTo(ch.endX, ch.endY);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = CHANNEL_GUIDE;
        ctx.stroke();

        // Endpoint registration nodes
        ctx.fillStyle = CHANNEL_ENDPOINT_FILL;
        ctx.beginPath();
        ctx.arc(ch.startX, ch.startY, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(ch.endX, ch.endY, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        if (typeof ctx.roundRect === "function" && ch.cornerRadius > 0) {
          ctx.roundRect(ch.x, ch.y, ch.width, ch.height, ch.cornerRadius);
        } else if (typeof ctx.rect === "function") {
          ctx.rect(ch.x, ch.y, ch.width, ch.height);
        } else {
          ctx.moveTo(ch.x, ch.y);
          ctx.lineTo(ch.x + ch.width, ch.y);
          ctx.lineTo(ch.x + ch.width, ch.y + ch.height);
          ctx.lineTo(ch.x, ch.y + ch.height);
          ctx.closePath();
        }
        ctx.fillStyle = CHANNEL_FILL;
        ctx.fill();
        ctx.lineWidth = 1.75;
        ctx.strokeStyle = CHANNEL_BORDER;
        ctx.stroke();
      }
    }
  };

  const drawWorldPass = (ctx) => {
    const { cx, cy, outerRadius, innerRadius, medallionRadius, sectors, rings } = geometry;

    ctx.save();

    // Stone / leadwork outer medallion backing
    ctx.beginPath();
    ctx.arc(cx, cy, medallionRadius, 0, Math.PI * 2);
    ctx.fillStyle = MEDALLION_BACKING;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = LEAD_DARK;
    ctx.stroke();

    // Stained-glass petal sectors
    for (let i = 0; i < sectors.length; i += 1) {
      const sector = sectors[i];
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, sector.startAngle, sector.endAngle);
      if (innerRadius > 0) {
        ctx.arc(cx, cy, innerRadius, sector.endAngle, sector.startAngle, true);
      } else {
        ctx.lineTo(cx, cy);
      }
      ctx.closePath();

      ctx.fillStyle = sector.fillStyle;
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = LEAD_DARK;
      ctx.stroke();
    }

    // Concentric leadwork rings
    for (let i = 0; i < rings.length; i += 1) {
      const ring = rings[i];
      ctx.beginPath();
      ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
      ctx.lineWidth = ring.lineWidth;
      ctx.strokeStyle = ring.strokeStyle;
      ctx.stroke();
    }

    // Radial symmetry spokes
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = LEAD_STROKE;
    for (let i = 0; i < sectors.length; i += 1) {
      const sector = sectors[i];
      ctx.beginPath();
      ctx.moveTo(sector.spokeStartX, sector.spokeStartY);
      ctx.lineTo(sector.spokeEndX, sector.spokeEndY);
      ctx.stroke();
    }

    // Recessed puzzle channels
    drawChannels(ctx);

    ctx.restore();
  };

  /**
   * Render the rose-window environment in screen-space backdrop and world-space
   * rose-window passes, restoring screen-space transform before returning.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {ReturnType<import("./viewport.js").createViewport>} viewport
   */
  const render = (ctx, viewport) => {
    assertRenderArguments(ctx, viewport);

    // 1. Screen-space pass: clear and cathedral backdrop across full canvas
    viewport.applyScreenTransform(ctx);
    drawBackdropPass(ctx, viewport.cssWidth, viewport.cssHeight);

    // 2. World-space pass: logical 1280x720 rose window and puzzle channels
    viewport.applyWorldTransform(ctx);
    drawWorldPass(ctx);

    // 3. Restore screen-space transform for downstream HUD/overlays
    viewport.applyScreenTransform(ctx);
  };

  return {
    setLayout,
    getLayout,
    render
  };
}
