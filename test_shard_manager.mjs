import test from "node:test";
import assert from "node:assert/strict";

import { BODY_TYPES, createPhysicsBody } from "./src/physics/physicsBody.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";

test("empty initialization and invalid constructor arguments", () => {
  const standalone = createShardManager();
  assert.equal(standalone.getShardCount(), 0);
  assert.deepEqual(standalone.getShards(), []);
  assert.deepEqual(standalone.getSnapshots(), []);
  assert.equal(standalone.getShard("missing"), null);
  assert.equal(standalone.hasShard("missing"), false);

  const world = createPhysicsWorld();
  const bound = createShardManager({ physicsWorld: world });
  assert.equal(bound.getShardCount(), 0);

  assert.throws(() => createShardManager(null), TypeError);
  assert.throws(() => createShardManager("bad"), TypeError);
  assert.throws(() => createShardManager({ physicsWorld: {} }), TypeError);
  assert.throws(() => createShardManager({ physicsWorld: 123 }), TypeError);
});

test("valid/invalid shard objects, add/get/has/count, and returned array independence", () => {
  const manager = createShardManager();
  const shardA = createShard({
    id: "shard-a",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
    position: { x: 100, y: 100 }
  });
  const shardB = createShard({
    id: "shard-b",
    shape: { type: SHAPE_TYPES.AABB, width: 30, height: 20 },
    position: { x: 200, y: 100 }
  });

  assert.throws(() => manager.addShard(null), TypeError);
  assert.throws(() => manager.addShard({ id: "fake" }), TypeError);
  assert.throws(() => manager.addShard({ id: "", body: {} }), TypeError);

  assert.equal(manager.addShard(shardA), shardA);
  assert.equal(manager.addShard(shardB), shardB);

  assert.equal(manager.getShardCount(), 2);
  assert.equal(manager.getShard("shard-a"), shardA);
  assert.equal(manager.getShard("shard-b"), shardB);
  assert.equal(manager.getShard("unknown"), null);
  assert.equal(manager.getShard(null), null);

  assert.equal(manager.hasShard("shard-a"), true);
  assert.equal(manager.hasShard(shardA), true);
  assert.equal(manager.hasShard("shard-z"), false);

  const list = manager.getShards();
  assert.deepEqual(list, [shardA, shardB]);
  // Mutating returned array does not mutate manager state
  list.pop();
  assert.equal(manager.getShardCount(), 2);
  assert.deepEqual(manager.getShards(), [shardA, shardB]);
});

test("duplicate ID, duplicate instance, and pre-registered PhysicsWorld body rejection", () => {
  const world = createPhysicsWorld();
  const manager = createShardManager({ physicsWorld: world });

  const shard1 = createShard({
    id: "dup-id",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }
  });
  const shardSameId = createShard({
    id: "dup-id",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 }
  });

  manager.addShard(shard1);

  // Duplicate instance
  assert.throws(() => manager.addShard(shard1), /already registered/);
  // Duplicate ID (different instance)
  assert.throws(() => manager.addShard(shardSameId), /already registered/);
  assert.equal(manager.hasShard(shardSameId), false);
  assert.equal(manager.getShardCount(), 1);
  assert.equal(world.getBodyCount(), 1);

  // Pre-registered body in PhysicsWorld before ShardManager ownership
  const preRegistered = createShard({
    id: "pre-reg",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }
  });
  preRegistered.registerWithWorld(world);
  assert.equal(world.getBodyCount(), 2);

  assert.throws(() => manager.addShard(preRegistered), /already registered in PhysicsWorld/);
  assert.equal(manager.hasShard("pre-reg"), false);
  assert.equal(manager.getShardCount(), 1);
});

test("removal by ID/instance, unknown removal, interaction cleanup, and PhysicsWorld sync", () => {
  const world = createPhysicsWorld();
  const boundManager = createShardManager({ physicsWorld: world });

  const shard1 = createShard({
    id: "s1",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 20, y: 20 }
  });
  const shard2 = createShard({
    id: "s2",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 60, y: 20 }
  });
  const impostorS2 = createShard({
    id: "s2",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }
  });

  boundManager.addShard(shard1);
  boundManager.addShard(shard2);
  assert.equal(world.getBodyCount(), 2);
  assert.equal(world.hasBody(shard1.body), true);
  assert.equal(world.hasBody(shard2.body), true);

  shard1.setHovered(true);
  shard1.setSelected(true);
  shard1.setDragging(true, { x: 3, y: -2 });

  // Different shard instance sharing ID must not remove managed shard2
  assert.equal(boundManager.removeShard(impostorS2), false);
  assert.equal(boundManager.hasShard(shard2), true);

  // Remove by ID
  assert.equal(boundManager.removeShard("s1"), true);
  assert.equal(boundManager.hasShard("s1"), false);
  assert.equal(world.hasBody(shard1.body), false);
  assert.equal(world.getBodyCount(), 1);
  assert.deepEqual(shard1.interaction, {
    isHovered: false,
    isSelected: false,
    isDragging: false,
    dragOffset: { x: 0, y: 0 }
  });

  // Remove by instance
  assert.equal(boundManager.removeShard(shard2), true);
  assert.equal(boundManager.getShardCount(), 0);
  assert.equal(world.getBodyCount(), 0);

  // Unknown removals return false
  assert.equal(boundManager.removeShard("s1"), false);
  assert.equal(boundManager.removeShard(shard2), false);
  assert.equal(boundManager.removeShard(null), false);

  // Standalone (no PhysicsWorld bound) still clears interaction state on remove & clear
  const standalone = createShardManager();
  const s3 = createShard({ id: "s3", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const s4 = createShard({ id: "s4", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  standalone.addShard(s3);
  standalone.addShard(s4);
  s3.setDragging(true, { x: 1, y: 1 });
  s4.setSelected(true);

  assert.equal(standalone.removeShard("s3"), true);
  assert.equal(s3.isDragging, false);
  standalone.clear();
  assert.equal(s4.isSelected, false);
  assert.equal(standalone.getShardCount(), 0);
});

test("clear removes only managed shard bodies and succeeds even after PhysicsWorld was cleared", () => {
  const world = createPhysicsWorld();
  const staticWall = createPhysicsBody({ type: BODY_TYPES.STATIC, position: { x: 400, y: 300 } });
  world.addBody(staticWall, { shape: { type: SHAPE_TYPES.AABB, width: 200, height: 20 } });

  const manager = createShardManager({ physicsWorld: world });
  const s1 = createShard({ id: "clear-1", shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
  const s2 = createShard({ id: "clear-2", shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
  manager.addShard(s1);
  manager.addShard(s2);

  s1.setSelected(true);
  s2.setDragging(true, { x: 5, y: 5 });

  assert.equal(world.getBodyCount(), 3);

  manager.clear();
  assert.equal(manager.getShardCount(), 0);
  // Only shard bodies removed; unrelated staticWall remains in PhysicsWorld
  assert.equal(world.getBodyCount(), 1);
  assert.equal(world.hasBody(staticWall), true);
  assert.equal(world.hasBody(s1.body), false);
  assert.equal(world.hasBody(s2.body), false);
  assert.equal(s1.isSelected, false);
  assert.equal(s2.isDragging, false);

  // Simulating reset handler order where PhysicsWorld.clear() runs before ShardManager.clear()
  const s3 = createShard({ id: "clear-3", shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
  manager.addShard(s3);
  s3.setHovered(true);

  world.clear();
  assert.equal(world.getBodyCount(), 0);

  manager.clear();
  assert.equal(manager.getShardCount(), 0);
  assert.equal(s3.isHovered, false);
});

test("clear continues cleaning remaining shards when one or more fail and throws collected errors", () => {
  const world = createPhysicsWorld();
  const manager = createShardManager({ physicsWorld: world });

  const s1 = createShard({ id: "ok-1", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const s2 = createShard({ id: "fail-1", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const s3 = createShard({ id: "ok-2", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });

  manager.addShard(s1);
  manager.addShard(s2);
  manager.addShard(s3);
  s1.setSelected(true);
  s3.setHovered(true);

  const wrappedFailShard = {
    id: s2.id,
    body: s2.body,
    registerWithWorld: (w) => s2.registerWithWorld(w),
    unregisterFromWorld: () => {
      throw new Error("Simulated cleanup failure for fail-1");
    },
    clearInteraction: () => s2.clearInteraction(),
    containsPoint: (pt) => s2.containsPoint(pt),
    getSnapshot: () => s2.getSnapshot()
  };

  // Replace s2 in a fresh manager to test single failure propagation
  const singleFailWorld = createPhysicsWorld();
  const singleFailMgr = createShardManager({ physicsWorld: singleFailWorld });
  const okA = createShard({ id: "ok-a", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const okB = createShard({ id: "ok-b", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const bad = createShard({ id: "bad", shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  let okBCleaned = false;
  const wrappedOkB = {
    id: okB.id,
    body: okB.body,
    registerWithWorld: (w) => okB.registerWithWorld(w),
    unregisterFromWorld: (w) => {
      okBCleaned = true;
      return okB.unregisterFromWorld(w);
    },
    clearInteraction: () => okB.clearInteraction(),
    containsPoint: (pt) => okB.containsPoint(pt),
    getSnapshot: () => okB.getSnapshot()
  };
  const wrappedBad = {
    id: bad.id,
    body: bad.body,
    registerWithWorld: (w) => bad.registerWithWorld(w),
    unregisterFromWorld: () => {
      throw new Error("boom-1");
    },
    clearInteraction: () => bad.clearInteraction(),
    containsPoint: (pt) => bad.containsPoint(pt),
    getSnapshot: () => bad.getSnapshot()
  };

  singleFailMgr.addShard(okA);
  singleFailMgr.addShard(wrappedBad);
  singleFailMgr.addShard(wrappedOkB);

  assert.throws(() => singleFailMgr.clear(), /boom-1/);
  assert.equal(singleFailMgr.getShardCount(), 0);
  assert.equal(singleFailWorld.hasBody(okA.body), false);
  assert.equal(okBCleaned, true);
  assert.equal(singleFailWorld.hasBody(okB.body), false);

  // Multiple failures throw AggregateError while still cleaning healthy shards
  const multiMgr = createShardManager();
  const f1 = {
    ...wrappedFailShard,
    id: "f1",
    body: createPhysicsBody(),
    clearInteraction: () => {
      throw new Error("fail-a");
    }
  };
  const healthy = createShard({ id: "healthy", shape: { type: SHAPE_TYPES.CIRCLE, radius: 8 } });
  healthy.setSelected(true);
  const f2 = {
    ...wrappedFailShard,
    id: "f2",
    body: createPhysicsBody(),
    clearInteraction: () => {
      throw new Error("fail-b");
    }
  };

  multiMgr.addShard(f1);
  multiMgr.addShard(healthy);
  multiMgr.addShard(f2);

  assert.throws(
    () => multiMgr.clear(),
    (err) => err instanceof AggregateError && err.errors.length === 2
  );
  assert.equal(healthy.isSelected, false);
  assert.equal(multiMgr.getShardCount(), 0);
});

test("getSnapshots independence and reverse-order findShardAtPoint behavior", () => {
  const manager = createShardManager();

  const bottomShard = createShard({
    id: "bottom",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 30 },
    position: { x: 100, y: 100 }
  });
  const topShard = createShard({
    id: "top",
    shape: { type: SHAPE_TYPES.AABB, width: 40, height: 40 },
    position: { x: 110, y: 100 }
  });

  manager.addShard(bottomShard);
  manager.addShard(topShard);

  // Snapshots are independent copies
  const snaps = manager.getSnapshots();
  assert.equal(snaps.length, 2);
  snaps[0].position.x = -999;
  snaps[1].visual.opacity = 0;
  assert.deepEqual(bottomShard.body.position, { x: 100, y: 100 });
  assert.equal(topShard.visual.opacity, 1);

  // Overlap point (100, 100): contained in both, reverse insertion order picks topShard
  assert.equal(manager.findShardAtPoint({ x: 100, y: 100 }), topShard);
  // Point (75, 100): only inside bottomShard (topShard X range is [90, 130])
  assert.equal(manager.findShardAtPoint({ x: 75, y: 100 }), bottomShard);
  // Outside both
  assert.equal(manager.findShardAtPoint({ x: 500, y: 500 }), null);

  assert.throws(() => manager.findShardAtPoint(null), TypeError);
  assert.throws(() => manager.findShardAtPoint({ x: Number.NaN, y: 0 }), TypeError);
});
