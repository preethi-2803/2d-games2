import { addVector2, assertVector2 } from "../physics/vector2.js";
import { SHAPE_TYPES } from "../physics/collision.js";
import { FLOAT_EPSILON } from "./monochord.js";

/**
 * Validate a monochord string instance created by createMonochordString().
 *
 * @param {unknown} str
 */
function assertMonochordString(str) {
  if (
    !str ||
    typeof str !== "object" ||
    typeof str.id !== "string" ||
    str.id.trim().length === 0 ||
    typeof str.length !== "number" ||
    !Number.isFinite(str.length) ||
    str.length <= 0 ||
    !Array.isArray(str.targets) ||
    typeof str.projectPoint !== "function" ||
    typeof str.getPointAtRatio !== "function"
  ) {
    throw new TypeError("Expected a valid monochord string created by createMonochordString().");
  }
  assertVector2(str.start, "string.start");
  assertVector2(str.end, "string.end");
  assertVector2(str.direction, "string.direction");
  assertVector2(str.normal, "string.normal");
}

/**
 * Validate a shard entry and return its validated shape geometry and world center.
 *
 * @param {unknown} shard
 * @param {number} index
 */
function validateShardForEvaluation(shard, index) {
  if (!shard || typeof shard !== "object") {
    throw new TypeError(`shards[${index}] must be a shard object.`);
  }
  if (typeof shard.id !== "string" || shard.id.trim().length === 0) {
    throw new TypeError(`shards[${index}].id must be a non-empty string.`);
  }
  if (!shard.body || typeof shard.body !== "object" || typeof shard.body.isStatic !== "boolean") {
    throw new TypeError(`shards[${index}].body must expose position and boolean isStatic.`);
  }

  const position = assertVector2(shard.body.position, `shards[${index}].body.position`);
  const offset = assertVector2(shard.offset, `shards[${index}].offset`);
  const shape = shard.shape;

  if (!shape || typeof shape !== "object") {
    throw new TypeError(`shards[${index}].shape must be a valid shape object.`);
  }

  if (shape.type === SHAPE_TYPES.CIRCLE) {
    if (typeof shape.radius !== "number" || !Number.isFinite(shape.radius) || shape.radius <= 0) {
      throw new RangeError(`shards[${index}].shape.radius must be a positive finite number.`);
    }
  } else if (shape.type === SHAPE_TYPES.AABB) {
    if (typeof shape.width !== "number" || !Number.isFinite(shape.width) || shape.width <= 0) {
      throw new RangeError(`shards[${index}].shape.width must be a positive finite number.`);
    }
    if (typeof shape.height !== "number" || !Number.isFinite(shape.height) || shape.height <= 0) {
      throw new RangeError(`shards[${index}].shape.height must be a positive finite number.`);
    }
  } else {
    throw new RangeError(`shards[${index}].shape.type "${String(shape.type)}" is not supported.`);
  }

  return {
    shard,
    id: shard.id,
    isStatic: shard.body.isStatic,
    center: addVector2(position, offset),
    shape
  };
}

/**
 * Compute the effective half-extent of a shard shape perpendicular to the string,
 * projected onto the string's unit normal.
 *
 * @param {{ type: string, radius?: number, width?: number, height?: number }} shape
 * @param {{ x: number, y: number }} normal Unit normal vector
 * @returns {number}
 */
function getEffectiveContactRadius(shape, normal) {
  if (shape.type === SHAPE_TYPES.CIRCLE) {
    return shape.radius;
  }
  return (shape.width * 0.5) * Math.abs(normal.x) + (shape.height * 0.5) * Math.abs(normal.y);
}

/**
 * Deterministic comparator ordering candidate (target, shard) edges by:
 * 1. ratioError ascending
 * 2. perpendicularDistance ascending
 * 3. targetIndex ascending
 * 4. shardIndex ascending
 */
function compareCandidateEdges(a, b) {
  if (Math.abs(a.ratioError - b.ratioError) > FLOAT_EPSILON) {
    return a.ratioError - b.ratioError;
  }
  if (Math.abs(a.perpendicularDistance - b.perpendicularDistance) > FLOAT_EPSILON) {
    return a.perpendicularDistance - b.perpendicularDistance;
  }
  if (a.targetIndex !== b.targetIndex) {
    return a.targetIndex - b.targetIndex;
  }
  return a.shardIndex - b.shardIndex;
}

/**
 * Compute deterministic maximum-cardinality bipartite matching between a string's
 * targets and eligible shards using sorted greedy seeding followed by BFS
 * augmenting paths.
 *
 * @param {number} targetCount
 * @param {number} shardCount
 * @param {Array<{ targetIndex: number, shardIndex: number, ratioError: number, perpendicularDistance: number, actualRatio: number }>} edges
 * @returns {Map<number, { targetIndex: number, shardIndex: number, ratioError: number, perpendicularDistance: number, actualRatio: number }>}
 */
function computeMaxCardinalityMatching(targetCount, shardCount, edges) {
  if (targetCount === 0 || shardCount === 0 || edges.length === 0) {
    return new Map();
  }

  const sortedEdges = edges.slice().sort(compareCandidateEdges);

  /** @type {Array<Array<typeof sortedEdges[number]>>} */
  const adjByTarget = Array.from({ length: targetCount }, () => []);
  /** @type {Map<string, typeof sortedEdges[number]>} */
  const edgeByPairKey = new Map();

  for (let i = 0; i < sortedEdges.length; i += 1) {
    const edge = sortedEdges[i];
    adjByTarget[edge.targetIndex].push(edge);
    edgeByPairKey.set(`${edge.targetIndex}:${edge.shardIndex}`, edge);
  }

  const matchTargetToShard = new Array(targetCount).fill(-1);
  const matchShardToTarget = new Array(shardCount).fill(-1);

  // 1. Greedy seed along sorted best-quality edges.
  for (let i = 0; i < sortedEdges.length; i += 1) {
    const { targetIndex, shardIndex } = sortedEdges[i];
    if (matchTargetToShard[targetIndex] === -1 && matchShardToTarget[shardIndex] === -1) {
      matchTargetToShard[targetIndex] = shardIndex;
      matchShardToTarget[shardIndex] = targetIndex;
    }
  }

  // 2. Augment any remaining unmatched targets via BFS over alternating paths.
  for (let startTarget = 0; startTarget < targetCount; startTarget += 1) {
    if (matchTargetToShard[startTarget] !== -1) {
      continue;
    }

    const parentTargetForShard = new Array(shardCount).fill(-1);
    const parentShardForTarget = new Array(targetCount).fill(-1);
    const visitedTargets = new Uint8Array(targetCount);
    const queue = [startTarget];
    visitedTargets[startTarget] = 1;

    let augmentingEndShard = -1;

    for (let head = 0; head < queue.length && augmentingEndShard === -1; head += 1) {
      const currentTarget = queue[head];
      const neighbors = adjByTarget[currentTarget];

      for (let k = 0; k < neighbors.length; k += 1) {
        const candidateShard = neighbors[k].shardIndex;
        if (parentTargetForShard[candidateShard] !== -1) {
          continue;
        }

        parentTargetForShard[candidateShard] = currentTarget;
        const ownerTarget = matchShardToTarget[candidateShard];

        if (ownerTarget === -1) {
          augmentingEndShard = candidateShard;
          break;
        }

        if (!visitedTargets[ownerTarget]) {
          visitedTargets[ownerTarget] = 1;
          parentShardForTarget[ownerTarget] = candidateShard;
          queue.push(ownerTarget);
        }
      }
    }

    if (augmentingEndShard !== -1) {
      let shard = augmentingEndShard;
      while (shard !== -1) {
        const target = parentTargetForShard[shard];
        const prevShard = parentShardForTarget[target];
        matchTargetToShard[target] = shard;
        matchShardToTarget[shard] = target;
        shard = prevShard;
      }
    }
  }

  const matchedEdgeByTarget = new Map();
  for (let ti = 0; ti < targetCount; ti += 1) {
    const si = matchTargetToShard[ti];
    if (si !== -1) {
      matchedEdgeByTarget.set(ti, edgeByPairKey.get(`${ti}:${si}`));
    }
  }

  return matchedEdgeByTarget;
}

/**
 * Create a standalone, read-only multi-string monochord evaluation manager.
 */
export function createMonochordSystem() {
  /** @type {Map<string, ReturnType<import("./monochord.js").createMonochordString>>} */
  const stringsById = new Map();

  const resolveManagedString = (idOrString) => {
    if (typeof idOrString === "string") {
      return stringsById.get(idOrString) ?? null;
    }
    if (idOrString && typeof idOrString === "object" && typeof idOrString.id === "string") {
      const candidate = stringsById.get(idOrString.id);
      return candidate === idOrString ? candidate : null;
    }
    return null;
  };

  /**
   * Register a monochord string in insertion order.
   *
   * @param {ReturnType<import("./monochord.js").createMonochordString>} monochordString
   */
  const addString = (monochordString) => {
    assertMonochordString(monochordString);

    if (stringsById.has(monochordString.id)) {
      const existing = stringsById.get(monochordString.id);
      if (existing === monochordString) {
        throw new Error(
          `Monochord string "${monochordString.id}" is already registered in this MonochordSystem.`
        );
      }
      throw new Error(
        `Monochord string id "${monochordString.id}" is already registered in this MonochordSystem.`
      );
    }

    for (const existing of stringsById.values()) {
      if (existing === monochordString) {
        throw new Error(
          `Monochord string "${monochordString.id}" is already registered in this MonochordSystem.`
        );
      }
    }

    stringsById.set(monochordString.id, monochordString);
    return monochordString;
  };

  /**
   * Remove a registered monochord string by ID or exact instance.
   *
   * @param {string | object} idOrString
   * @returns {boolean}
   */
  const removeString = (idOrString) => {
    const target = resolveManagedString(idOrString);
    if (!target) {
      return false;
    }
    return stringsById.delete(target.id);
  };

  /**
   * Retrieve a registered monochord string by ID.
   *
   * @param {string} id
   */
  const getString = (id) => {
    if (typeof id !== "string") {
      return null;
    }
    return stringsById.get(id) ?? null;
  };

  /**
   * Check whether a string ID or exact string instance is registered.
   *
   * @param {string | object} idOrString
   * @returns {boolean}
   */
  const hasString = (idOrString) => resolveManagedString(idOrString) !== null;

  /**
   * Return a new array of registered monochord strings in insertion order.
   */
  const getStrings = () => Array.from(stringsById.values());

  /**
   * Return the number of registered monochord strings.
   */
  const getStringCount = () => stringsById.size;

  /**
   * Remove all registered monochord strings.
   */
  const clear = () => {
    stringsById.clear();
  };

  /**
   * Evaluate all registered monochord strings against a shard array or ShardManager
   * without mutating shards, strings, or game state.
   *
   * @param {Array<object> | { getShards: () => Array<object> }} shardsOrManager
   * @param {object} [options]
   * @param {number} [options.contactPadding=0] Extra perpendicular contact allowance (>= 0)
   * @param {boolean} [options.includeStatic=true] Whether static shards are eligible
   */
  const evaluate = (shardsOrManager, options = {}) => {
    if (options !== undefined && (!options || typeof options !== "object")) {
      throw new TypeError("evaluate options must be an object when provided.");
    }

    const { contactPadding = 0, includeStatic = true } = options ?? {};
    if (typeof contactPadding !== "number" || !Number.isFinite(contactPadding) || contactPadding < 0) {
      throw new RangeError("contactPadding must be a finite number >= 0.");
    }
    if (typeof includeStatic !== "boolean") {
      throw new TypeError("includeStatic must be a boolean.");
    }

    let rawShards;
    if (Array.isArray(shardsOrManager)) {
      rawShards = shardsOrManager;
    } else if (
      shardsOrManager &&
      typeof shardsOrManager === "object" &&
      typeof shardsOrManager.getShards === "function"
    ) {
      rawShards = shardsOrManager.getShards();
      if (!Array.isArray(rawShards)) {
        throw new TypeError("shardsOrManager.getShards() must return an array.");
      }
    } else {
      throw new TypeError(
        "evaluate requires an array of shards or a ShardManager exposing getShards()."
      );
    }

    const seenShardIds = new Set();
    const seenShards = new Set();
    const validatedShards = [];

    for (let i = 0; i < rawShards.length; i += 1) {
      const entry = validateShardForEvaluation(rawShards[i], i);
      if (seenShards.has(entry.shard)) {
        throw new Error(`Duplicate shard instance "${entry.id}" supplied to evaluate().`);
      }
      if (seenShardIds.has(entry.id)) {
        throw new Error(`Duplicate shard id "${entry.id}" supplied to evaluate().`);
      }
      seenShards.add(entry.shard);
      seenShardIds.add(entry.id);
      validatedShards.push(entry);
    }

    const eligibleShards = includeStatic
      ? validatedShards
      : validatedShards.filter((entry) => !entry.isStatic);

    const stringResults = [];
    let totalTargetsAll = 0;
    let matchedTargetsAll = 0;

    for (const monochordString of stringsById.values()) {
      const targets = monochordString.targets;
      const targetCount = targets.length;
      const normal = monochordString.normal;

      const projections = eligibleShards.map((shardEntry) => {
        const projection = monochordString.projectPoint(shardEntry.center);
        const effectiveRadius = getEffectiveContactRadius(shardEntry.shape, normal);
        const inContact =
          projection.isOnSegment &&
          projection.perpendicularDistance <= effectiveRadius + contactPadding + FLOAT_EPSILON;
        return {
          shardEntry,
          projection,
          inContact
        };
      });

      const candidateEdges = [];
      for (let ti = 0; ti < targetCount; ti += 1) {
        const target = targets[ti];
        for (let si = 0; si < projections.length; si += 1) {
          const { projection, inContact } = projections[si];
          if (!inContact || !target.isWithinTolerance(projection.t)) {
            continue;
          }
          candidateEdges.push({
            targetIndex: ti,
            shardIndex: si,
            ratioError: Math.abs(projection.t - target.targetRatio),
            perpendicularDistance: projection.perpendicularDistance,
            actualRatio: projection.t
          });
        }
      }

      const matchedByTarget = computeMaxCardinalityMatching(
        targetCount,
        projections.length,
        candidateEdges
      );

      const targetResults = [];
      const unmatchedTargetIds = [];
      let matchedCount = 0;

      for (let ti = 0; ti < targetCount; ti += 1) {
        const target = targets[ti];
        const edge = matchedByTarget.get(ti);

        if (edge) {
          matchedCount += 1;
          const shardEntry = projections[edge.shardIndex].shardEntry;
          targetResults.push({
            targetId: target.id,
            numerator: target.numerator,
            denominator: target.denominator,
            targetRatio: target.targetRatio,
            tolerance: target.tolerance,
            matched: true,
            shardId: shardEntry.id,
            actualRatio: edge.actualRatio,
            ratioError: edge.ratioError,
            perpendicularDistance: edge.perpendicularDistance
          });
        } else {
          unmatchedTargetIds.push(target.id);
          targetResults.push({
            targetId: target.id,
            numerator: target.numerator,
            denominator: target.denominator,
            targetRatio: target.targetRatio,
            tolerance: target.tolerance,
            matched: false,
            shardId: null,
            actualRatio: null,
            ratioError: null,
            perpendicularDistance: null
          });
        }
      }

      const unmatchedCount = targetCount - matchedCount;
      totalTargetsAll += targetCount;
      matchedTargetsAll += matchedCount;

      stringResults.push({
        stringId: monochordString.id,
        totalTargets: targetCount,
        matchedCount,
        unmatchedCount,
        isAligned: targetCount > 0 && matchedCount === targetCount,
        targets: targetResults,
        unmatchedTargetIds
      });
    }

    const unmatchedTargetsAll = totalTargetsAll - matchedTargetsAll;

    return {
      stringCount: stringsById.size,
      totalTargets: totalTargetsAll,
      matchedTargets: matchedTargetsAll,
      unmatchedTargets: unmatchedTargetsAll,
      allMatched: totalTargetsAll > 0 && matchedTargetsAll === totalTargetsAll,
      strings: stringResults
    };
  };

  return {
    addString,
    removeString,
    getString,
    hasString,
    getStrings,
    getStringCount,
    clear,
    evaluate
  };
}
