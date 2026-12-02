import { assertVector2 } from "../physics/vector2.js";

/**
 * Validate a PhysicsWorld-compatible instance.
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
 * Validate a shard entity against the shard.js contract.
 *
 * @param {unknown} shard
 */
function assertShard(shard) {
  if (
    !shard ||
    typeof shard !== "object" ||
    typeof shard.id !== "string" ||
    shard.id.trim().length === 0 ||
    !shard.body ||
    typeof shard.body !== "object" ||
    typeof shard.registerWithWorld !== "function" ||
    typeof shard.unregisterFromWorld !== "function" ||
    typeof shard.clearInteraction !== "function" ||
    typeof shard.containsPoint !== "function" ||
    typeof shard.getSnapshot !== "function"
  ) {
    throw new TypeError("Expected a valid shard entity created by createShard().");
  }
}

/**
 * Create a reusable, DOM-free shard collection manager that tracks shard
 * entities by unique ID and coordinates PhysicsWorld lifecycle registration.
 *
 * @param {object} [options]
 * @param {ReturnType<import("../physics/physicsWorld.js").createPhysicsWorld> | null} [options.physicsWorld=null]
 */
export function createShardManager(options = {}) {
  if (options !== undefined && (!options || typeof options !== "object")) {
    throw new TypeError("createShardManager requires an options object.");
  }

  const { physicsWorld = null } = options ?? {};
  if (physicsWorld !== null) {
    assertPhysicsWorld(physicsWorld);
  }

  /** @type {Map<string, ReturnType<import("./shard.js").createShard>>} */
  const shardsById = new Map();

  const resolveManagedShard = (idOrShard) => {
    if (typeof idOrShard === "string") {
      return shardsById.get(idOrShard) ?? null;
    }
    if (idOrShard && typeof idOrShard === "object" && typeof idOrShard.id === "string") {
      const candidate = shardsById.get(idOrShard.id);
      return candidate === idOrShard ? candidate : null;
    }
    return null;
  };

  /**
   * Register a shard in the collection and bind its body to PhysicsWorld (if provided).
   *
   * @param {ReturnType<import("./shard.js").createShard>} shard
   */
  const addShard = (shard) => {
    assertShard(shard);

    if (shardsById.has(shard.id)) {
      const existing = shardsById.get(shard.id);
      if (existing === shard) {
        throw new Error(`Shard "${shard.id}" is already registered in this ShardManager.`);
      }
      throw new Error(`Shard id "${shard.id}" is already registered in this ShardManager.`);
    }

    for (const existing of shardsById.values()) {
      if (existing === shard) {
        throw new Error(`Shard "${shard.id}" is already registered in this ShardManager.`);
      }
    }

    if (physicsWorld && physicsWorld.hasBody(shard.body)) {
      throw new Error(
        `Shard "${shard.id}" body is already registered in PhysicsWorld before ShardManager ownership.`
      );
    }

    if (physicsWorld) {
      shard.registerWithWorld(physicsWorld);
    }

    shardsById.set(shard.id, shard);
    return shard;
  };

  /**
   * Remove a managed shard by ID or instance, cleaning up PhysicsWorld registration
   * and shard interaction state.
   *
   * @param {string | ReturnType<import("./shard.js").createShard>} idOrShard
   * @returns {boolean}
   */
  const removeShard = (idOrShard) => {
    const target = resolveManagedShard(idOrShard);
    if (!target) {
      return false;
    }

    shardsById.delete(target.id);

    if (physicsWorld) {
      target.unregisterFromWorld(physicsWorld);
    } else {
      target.clearInteraction();
    }

    return true;
  };

  /**
   * Look up a managed shard by its unique string ID.
   *
   * @param {string} id
   * @returns {ReturnType<import("./shard.js").createShard> | null}
   */
  const getShard = (id) => {
    if (typeof id !== "string") {
      return null;
    }
    return shardsById.get(id) ?? null;
  };

  /**
   * Check whether a shard ID or shard instance is currently managed.
   *
   * @param {string | ReturnType<import("./shard.js").createShard>} idOrShard
   * @returns {boolean}
   */
  const hasShard = (idOrShard) => resolveManagedShard(idOrShard) !== null;

  /**
   * Return a new array of managed shards in insertion order.
   */
  const getShards = () => Array.from(shardsById.values());

  /**
   * Return the number of managed shards.
   */
  const getShardCount = () => shardsById.size;

  /**
   * Remove all managed shards, unregistering only their bodies from PhysicsWorld
   * (or clearing interaction state if unbound). Continues cleanup across all shards
   * even if one fails, then throws the collected error(s).
   */
  const clear = () => {
    const managed = Array.from(shardsById.values());
    shardsById.clear();

    const errors = [];
    for (let i = 0; i < managed.length; i += 1) {
      const shard = managed[i];
      try {
        if (physicsWorld) {
          shard.unregisterFromWorld(physicsWorld);
        } else {
          shard.clearInteraction();
        }
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        `Failed to clean up ${errors.length} shards during clear().`
      );
    }
  };

  /**
   * Return independent defensive snapshots of all managed shards.
   */
  const getSnapshots = () =>
    Array.from(shardsById.values(), (shard) => shard.getSnapshot());

  /**
   * Find the topmost (last-inserted) managed shard containing worldPoint.
   *
   * @param {{ x: number, y: number }} worldPoint
   */
  const findShardAtPoint = (worldPoint) => {
    const point = assertVector2(worldPoint, "worldPoint");
    const shards = Array.from(shardsById.values());
    for (let i = shards.length - 1; i >= 0; i -= 1) {
      if (shards[i].containsPoint(point)) {
        return shards[i];
      }
    }
    return null;
  };

  return {
    addShard,
    removeShard,
    getShard,
    hasShard,
    getShards,
    getShardCount,
    clear,
    getSnapshots,
    findShardAtPoint
  };
}
