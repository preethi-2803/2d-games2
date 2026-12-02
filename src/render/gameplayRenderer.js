const STRING_HALO_UNALIGNED = "rgba(140, 198, 255, 0.16)";
const STRING_HALO_ALIGNED = "rgba(123, 224, 190, 0.28)";
const STRING_CORE_UNALIGNED = "rgba(226, 232, 244, 0.84)";
const STRING_CORE_ALIGNED = "#7be0be";
const STRING_START_PIN = "#e0be78";
const STRING_END_PIN = "rgba(224, 190, 120, 0.68)";

const TARGET_UNMATCHED_STROKE = "rgba(224, 190, 120, 0.82)";
const TARGET_UNMATCHED_FILL = "rgba(10, 13, 22, 0.9)";
const TARGET_UNMATCHED_LABEL = "rgba(242, 236, 225, 0.82)";

const TARGET_MATCHED_HALO = "rgba(123, 224, 190, 0.34)";
const TARGET_MATCHED_CORE = "#7be0be";
const TARGET_MATCHED_STROKE = "#e8fff7";
const TARGET_MATCHED_LABEL = "#7be0be";

const SHARD_HIGHLIGHT_STROKE = "#f2ece1";
const SHARD_INNER_FACET_STROKE = "rgba(242, 236, 225, 0.24)";

function assertRenderArguments(ctx, viewport) {
  if (
    !ctx ||
    typeof ctx !== "object" ||
    typeof ctx.save !== "function" ||
    typeof ctx.restore !== "function" ||
    typeof ctx.beginPath !== "function" ||
    typeof ctx.arc !== "function" ||
    typeof ctx.moveTo !== "function" ||
    typeof ctx.lineTo !== "function" ||
    typeof ctx.fill !== "function" ||
    typeof ctx.stroke !== "function"
  ) {
    throw new TypeError("render requires a valid CanvasRenderingContext2D-compatible context.");
  }

  if (
    !viewport ||
    typeof viewport !== "object" ||
    typeof viewport.applyWorldTransform !== "function" ||
    typeof viewport.applyScreenTransform !== "function"
  ) {
    throw new TypeError("render requires a valid viewport instance.");
  }
}

function buildCachedStringEntry(monochordString) {
  const start = monochordString.start;
  const end = monochordString.end;
  const normal = monochordString.normal;
  const rawTargets = monochordString.targets;

  const targets = new Array(rawTargets.length);
  for (let i = 0; i < rawTargets.length; i += 1) {
    const target = rawTargets[i];
    const point = monochordString.getPointAtRatio(target.targetRatio);
    targets[i] = {
      id: target.id,
      x: point.x,
      y: point.y,
      tickStartX: point.x - normal.x * 9,
      tickStartY: point.y - normal.y * 9,
      tickEndX: point.x + normal.x * 9,
      tickEndY: point.y + normal.y * 9,
      labelX: point.x + normal.x * 18,
      labelY: point.y + normal.y * 18,
      label: `${target.numerator}:${target.denominator}`
    };
  }

  return {
    stringRef: monochordString,
    id: monochordString.id,
    startX: start.x,
    startY: start.y,
    endX: end.x,
    endY: end.y,
    targets
  };
}

function traceBoxPath(ctx, x, y, width, height, cornerRadius = 4) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function" && cornerRadius > 0) {
    ctx.roundRect(x, y, width, height, cornerRadius);
  } else if (typeof ctx.rect === "function") {
    ctx.rect(x, y, width, height);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    if (typeof ctx.closePath === "function") {
      ctx.closePath();
    }
  }
}

/**
 * Create a DOM-free Canvas 2D gameplay renderer for monochord strings, ratio
 * targets, and stained-glass shards in logical world coordinates.
 */
export function createGameplayRenderer() {
  /** @type {Array<ReturnType<typeof buildCachedStringEntry>>} */
  let cachedStrings = [];

  const syncCachedStrings = (rawStrings) => {
    let matchesCache = rawStrings.length === cachedStrings.length;
    if (matchesCache) {
      for (let i = 0; i < rawStrings.length; i += 1) {
        if (rawStrings[i] !== cachedStrings[i].stringRef) {
          matchesCache = false;
          break;
        }
      }
    }
    if (matchesCache) {
      return cachedStrings;
    }

    const nextCache = new Array(rawStrings.length);
    for (let i = 0; i < rawStrings.length; i += 1) {
      nextCache[i] = buildCachedStringEntry(rawStrings[i]);
    }
    cachedStrings = nextCache;
    return cachedStrings;
  };

  const drawStringsAndTargets = (ctx, strings, matchedTargetIds) => {
    for (let i = 0; i < strings.length; i += 1) {
      const entry = strings[i];
      const targets = entry.targets;

      let matchedCount = 0;
      if (matchedTargetIds) {
        for (let t = 0; t < targets.length; t += 1) {
          if (matchedTargetIds.has(targets[t].id)) {
            matchedCount += 1;
          }
        }
      }
      const isAligned = targets.length > 0 && matchedCount === targets.length;

      // Outer harmonic aura along string
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(entry.startX, entry.startY);
      ctx.lineTo(entry.endX, entry.endY);
      ctx.lineWidth = isAligned ? 6 : 4;
      ctx.strokeStyle = isAligned ? STRING_HALO_ALIGNED : STRING_HALO_UNALIGNED;
      ctx.stroke();

      // Core vibrating chord line
      ctx.beginPath();
      ctx.moveTo(entry.startX, entry.startY);
      ctx.lineTo(entry.endX, entry.endY);
      ctx.lineWidth = isAligned ? 2.4 : 1.8;
      ctx.strokeStyle = isAligned ? STRING_CORE_ALIGNED : STRING_CORE_UNALIGNED;
      ctx.stroke();

      // Directional anchor pins (larger brighter peg at start t=0, smaller peg at end t=1)
      ctx.beginPath();
      ctx.arc(entry.startX, entry.startY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = STRING_START_PIN;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(entry.endX, entry.endY, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = STRING_END_PIN;
      ctx.fill();

      // Ratio targets along the string
      for (let t = 0; t < targets.length; t += 1) {
        const target = targets[t];
        const isMatched = matchedTargetIds ? matchedTargetIds.has(target.id) : false;

        // Perpendicular bridge fret mark
        ctx.beginPath();
        ctx.moveTo(target.tickStartX, target.tickStartY);
        ctx.lineTo(target.tickEndX, target.tickEndY);
        ctx.lineWidth = isMatched ? 2.2 : 1.4;
        ctx.strokeStyle = isMatched ? TARGET_MATCHED_CORE : TARGET_UNMATCHED_STROKE;
        ctx.stroke();

        if (isMatched) {
          ctx.beginPath();
          ctx.arc(target.x, target.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = TARGET_MATCHED_HALO;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(target.x, target.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = TARGET_MATCHED_CORE;
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = TARGET_MATCHED_STROKE;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(target.x, target.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = TARGET_UNMATCHED_FILL;
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = TARGET_UNMATCHED_STROKE;
          ctx.stroke();
        }

        if (typeof ctx.fillText === "function") {
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = isMatched
            ? '600 11px "Segoe UI", system-ui, sans-serif'
            : '500 11px "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = isMatched ? TARGET_MATCHED_LABEL : TARGET_UNMATCHED_LABEL;
          ctx.fillText(target.label, target.labelX, target.labelY);
        }
      }
    }
  };

  const drawSingleShard = (ctx, shard) => {
    const pos = shard.body.position;
    const offset = shard.offset;
    const cx = pos.x + offset.x;
    const cy = pos.y + offset.y;
    const shape = shard.shape;
    const visual = shard.visual;
    const isStatic = shard.body.isStatic;
    const isActive = !isStatic && (shard.isDragging || shard.isSelected || shard.isHovered);

    ctx.save();
    if (typeof visual.opacity === "number" && visual.opacity < 1) {
      ctx.globalAlpha = visual.opacity;
    }

    if (shape.type === "circle") {
      const r = shape.radius;

      if (isActive) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + (shard.isDragging ? 5 : 3.5), 0, Math.PI * 2);
        ctx.fillStyle = visual.glowColor;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = visual.fillColor;
      ctx.fill();
      ctx.lineWidth = isActive ? 2.4 : isStatic ? 2.2 : 1.75;
      ctx.strokeStyle = shard.isDragging ? SHARD_HIGHLIGHT_STROKE : visual.strokeColor;
      ctx.stroke();

      // Inner stained-glass facet lines without array allocations
      const facets = Math.max(3, visual.facetCount || 6);
      const innerR = r * 0.56;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      if (!isStatic) {
        const step = (Math.PI * 2) / facets;
        for (let k = 0; k < facets; k += 1) {
          const angle = k * step - Math.PI * 0.5;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          ctx.moveTo(cx + cos * (innerR * 0.45), cy + sin * (innerR * 0.45));
          ctx.lineTo(cx + cos * r, cy + sin * r);
        }
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = SHARD_INNER_FACET_STROKE;
      ctx.stroke();
    } else {
      const w = shape.width;
      const h = shape.height;
      const x = cx - w * 0.5;
      const y = cy - h * 0.5;

      if (isActive) {
        const pad = shard.isDragging ? 4.5 : 3;
        traceBoxPath(ctx, x - pad, y - pad, w + pad * 2, h + pad * 2, 7);
        ctx.fillStyle = visual.glowColor;
        ctx.fill();
      }

      traceBoxPath(ctx, x, y, w, h, isStatic ? 3 : 5);
      ctx.fillStyle = visual.fillColor;
      ctx.fill();
      ctx.lineWidth = isActive ? 2.4 : isStatic ? 2.2 : 1.75;
      ctx.strokeStyle = shard.isDragging ? SHARD_HIGHLIGHT_STROKE : visual.strokeColor;
      ctx.stroke();

      // Inner beveled lead facet inset
      const inset = Math.min(w, h) * 0.22;
      if (w > inset * 2 && h > inset * 2) {
        traceBoxPath(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, 2);
        ctx.lineWidth = 1;
        ctx.strokeStyle = SHARD_INNER_FACET_STROKE;
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  const drawShards = (ctx, shards) => {
    for (let i = 0; i < shards.length; i += 1) {
      if (shards[i].body.isStatic) {
        drawSingleShard(ctx, shards[i]);
      }
    }
    for (let i = 0; i < shards.length; i += 1) {
      if (!shards[i].body.isStatic) {
        drawSingleShard(ctx, shards[i]);
      }
    }
  };

  /**
   * Render gameplay strings, ratio targets, and shards in logical world space,
   * restoring screen-space transform afterward.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {ReturnType<import("./viewport.js").createViewport>} viewport
   * @param {object} [state]
   * @param {ReturnType<import("../entities/shardManager.js").createShardManager> | null} [state.shardManager]
   * @param {ReturnType<import("../entities/monochordSystem.js").createMonochordSystem> | null} [state.monochordSystem]
   * @param {{ matchedTargetIds?: Set<string> } | null} [state.evaluationState]
   */
  const render = (ctx, viewport, { shardManager = null, monochordSystem = null, evaluationState = null } = {}) => {
    assertRenderArguments(ctx, viewport);

    const rawStrings =
      monochordSystem && typeof monochordSystem.getStrings === "function"
        ? monochordSystem.getStrings()
        : [];
    const shards =
      shardManager && typeof shardManager.getShards === "function"
        ? shardManager.getShards()
        : [];

    const strings = syncCachedStrings(rawStrings);
    if (strings.length === 0 && shards.length === 0) {
      return;
    }

    const matchedTargetIds =
      evaluationState && evaluationState.matchedTargetIds instanceof Set
        ? evaluationState.matchedTargetIds
        : null;

    viewport.applyWorldTransform(ctx);
    ctx.save();
    drawStringsAndTargets(ctx, strings, matchedTargetIds);
    drawShards(ctx, shards);
    ctx.restore();
    viewport.applyScreenTransform(ctx);
  };

  const clearCache = () => {
    cachedStrings = [];
  };

  return {
    render,
    clearCache
  };
}
