const STRING_HALO_UNALIGNED = "rgba(140, 198, 255, 0.16)";
const STRING_HALO_ALIGNED = "rgba(123, 224, 190, 0.28)";
const STRING_HALO_DISSONANT = "rgba(240, 138, 157, 0.24)";
const STRING_CORE_UNALIGNED = "rgba(226, 232, 244, 0.84)";
const STRING_CORE_ALIGNED = "#7be0be";
const STRING_CORE_DISSONANT = "rgba(240, 152, 168, 0.88)";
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

function findResonanceString(resonanceStrings, id) {
  if (!Array.isArray(resonanceStrings)) {
    return null;
  }
  for (let i = 0; i < resonanceStrings.length; i += 1) {
    if (resonanceStrings[i] && resonanceStrings[i].id === id) {
      return resonanceStrings[i];
    }
  }
  return null;
}

function traceStringPath(ctx, entry, resString) {
  const samples = resString?.standingWave?.samples;
  const hasActiveWave =
    resString &&
    typeof resString.amplitude === "number" &&
    resString.amplitude > 1e-4 &&
    Array.isArray(samples) &&
    samples.length >= 2;

  ctx.beginPath();
  ctx.moveTo(entry.startX, entry.startY);
  if (hasActiveWave) {
    for (let k = 1; k < samples.length - 1; k += 1) {
      ctx.lineTo(samples[k].x, samples[k].y);
    }
  }
  ctx.lineTo(entry.endX, entry.endY);
}

function drawTideFeedback(ctx, viewport, tideState) {
  if (!tideState || typeof tideState !== "object" || !tideState.enabled) {
    return;
  }

  const worldWidth = typeof viewport.worldWidth === "number" ? viewport.worldWidth : 1280;
  const worldHeight = typeof viewport.worldHeight === "number" ? viewport.worldHeight : 720;
  const cx = worldWidth * 0.5;
  const cy = worldHeight * 0.5;
  const outerRadius = Math.min(worldWidth, worldHeight) * 0.455;
  const intensity =
    typeof tideState.normalizedIntensity === "number"
      ? Math.min(1, Math.max(0, tideState.normalizedIntensity))
      : 0;
  const isWarning = Boolean(tideState.isWarning);
  const warningProgress =
    typeof tideState.warningProgress === "number"
      ? Math.min(1, Math.max(0, tideState.warningProgress))
      : 0;

  ctx.save();

  // Outer perimeter ring: calm blue in slack, brighter cyan in current, amber pulse in warning
  const ringColor = isWarning
    ? `rgba(240, 176, 96, ${(0.38 + warningProgress * 0.34).toFixed(3)})`
    : tideState.phase === "slack"
      ? "rgba(140, 198, 255, 0.22)"
      : `rgba(110, 196, 245, ${(0.18 + intensity * 0.26).toFixed(3)})`;
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = isWarning ? 2.5 : 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Directional chevrons on the outer rim along the active current vector
  const dir = tideState.direction;
  if (dir && typeof dir.x === "number" && typeof dir.y === "number" && intensity > 0.02) {
    const mag = Math.hypot(dir.x, dir.y);
    if (mag > 1e-6) {
      const ux = dir.x / mag;
      const uy = dir.y / mag;
      const px = -uy;
      const py = ux;
      const chevronSize = 10 + intensity * 5;
      const chevronColor = isWarning
        ? `rgba(240, 176, 96, ${(0.55 + warningProgress * 0.35).toFixed(3)})`
        : `rgba(140, 212, 255, ${(0.35 + intensity * 0.45).toFixed(3)})`;

      ctx.strokeStyle = chevronColor;
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";

      const anchors = [1, -1];
      for (let i = 0; i < anchors.length; i += 1) {
        const s = anchors[i];
        const tipX = cx + ux * (outerRadius * s + chevronSize * 0.5);
        const tipY = cy + uy * (outerRadius * s + chevronSize * 0.5);
        const baseX = tipX - ux * chevronSize;
        const baseY = tipY - uy * chevronSize;
        ctx.beginPath();
        ctx.moveTo(baseX + px * chevronSize * 0.65, baseY + py * chevronSize * 0.65);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(baseX - px * chevronSize * 0.65, baseY - py * chevronSize * 0.65);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

function drawSoundboardGlow(ctx, viewport, soundboard) {
  if (!soundboard || typeof soundboard !== "object") {
    return;
  }
  const resonance = typeof soundboard.resonance === "number" ? soundboard.resonance : 0;
  const totalEnergy = typeof soundboard.totalEnergy === "number" ? soundboard.totalEnergy : 0;
  const energy = Math.min(1, Math.max(0, Math.max(resonance, totalEnergy * 0.7)));
  if (energy <= 0.02) {
    return;
  }

  const worldWidth = typeof viewport.worldWidth === "number" ? viewport.worldWidth : 1280;
  const worldHeight = typeof viewport.worldHeight === "number" ? viewport.worldHeight : 720;
  const cx = worldWidth * 0.5;
  const cy = worldHeight * 0.5;
  const radius = Math.min(worldWidth, worldHeight) * 0.38;
  const isResonant = Boolean(soundboard.isResonant);
  const alpha = isResonant ? 0.14 + energy * 0.12 : 0.04 + energy * 0.1;

  ctx.save();
  if (typeof ctx.createRadialGradient === "function") {
    const gradient = ctx.createRadialGradient(cx, cy, radius * 0.12, cx, cy, radius);
    if (isResonant) {
      gradient.addColorStop(0, `rgba(123, 224, 190, ${alpha.toFixed(3)})`);
      gradient.addColorStop(0.65, `rgba(224, 190, 120, ${(alpha * 0.45).toFixed(3)})`);
      gradient.addColorStop(1, "rgba(123, 224, 190, 0)");
    } else {
      gradient.addColorStop(0, `rgba(224, 190, 120, ${alpha.toFixed(3)})`);
      gradient.addColorStop(1, "rgba(224, 190, 120, 0)");
    }
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = isResonant
      ? `rgba(123, 224, 190, ${(alpha * 0.65).toFixed(3)})`
      : `rgba(224, 190, 120, ${(alpha * 0.65).toFixed(3)})`;
    ctx.fill();
  }

  if (isResonant) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
    ctx.lineWidth = 1.75;
    ctx.strokeStyle = `rgba(123, 224, 190, ${(0.28 + energy * 0.22).toFixed(3)})`;
    ctx.stroke();
  }
  ctx.restore();
}

  const drawStringsAndTargets = (ctx, strings, matchedTargetIds, resonanceStrings) => {
    for (let i = 0; i < strings.length; i += 1) {
      const entry = strings[i];
      const targets = entry.targets;
      const resString = findResonanceString(resonanceStrings, entry.id);

      let matchedCount = 0;
      if (matchedTargetIds) {
        for (let t = 0; t < targets.length; t += 1) {
          if (matchedTargetIds.has(targets[t].id)) {
            matchedCount += 1;
          }
        }
      }
      const isAligned = targets.length > 0 && matchedCount === targets.length;
      const isMatched = isAligned || resString?.regime === "matched";
      const isDissonant =
        !isMatched &&
        (resString?.regime === "unmatched" || (resString?.dissonance ?? 0) > 0.2);
      const ampBoost =
        resString && typeof resString.amplitude === "number"
          ? Math.min(1, Math.max(0, resString.amplitude)) * 2.5
          : 0;

      // Outer harmonic aura along string (displaced along standing wave when active)
      ctx.lineCap = "round";
      traceStringPath(ctx, entry, resString);
      ctx.lineWidth = (isMatched ? 6 : isDissonant ? 4.5 : 4) + ampBoost;
      ctx.strokeStyle = isMatched
        ? STRING_HALO_ALIGNED
        : isDissonant
          ? STRING_HALO_DISSONANT
          : STRING_HALO_UNALIGNED;
      ctx.stroke();

      // Core vibrating chord line
      traceStringPath(ctx, entry, resString);
      ctx.lineWidth = isMatched ? 2.4 : isDissonant ? 2.0 : 1.8;
      ctx.strokeStyle = isMatched
        ? STRING_CORE_ALIGNED
        : isDissonant
          ? STRING_CORE_DISSONANT
          : STRING_CORE_UNALIGNED;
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
   * @param {object | null} [state.resonanceState]
   */
  const render = (
    ctx,
    viewport,
    {
      shardManager = null,
      monochordSystem = null,
      evaluationState = null,
      resonanceState = null,
      tideState = null
    } = {}
  ) => {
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
    const resonanceStrings =
      resonanceState && Array.isArray(resonanceState.strings)
        ? resonanceState.strings
        : null;
    const soundboard =
      resonanceState && resonanceState.soundboard
        ? resonanceState.soundboard
        : null;

    viewport.applyWorldTransform(ctx);
    ctx.save();
    drawSoundboardGlow(ctx, viewport, soundboard);
    drawTideFeedback(ctx, viewport, tideState);
    drawStringsAndTargets(ctx, strings, matchedTargetIds, resonanceStrings);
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
