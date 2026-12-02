import test from "node:test";
import assert from "node:assert/strict";

import { BODY_TYPES } from "./src/physics/physicsBody.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { DEFAULT_SHARD_VISUAL, createShard } from "./src/entities/shard.js";

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("valid shard creation applies stained-glass and physics defaults", () => {
  const shard = createShard({
    id: "shard-ruby-1",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 24 },
    position: { x: 200, y: 150 }
  });

  assert.equal(shard.id, "shard-ruby-1");
  assert.equal(shard.body.type, BODY_TYPES.DYNAMIC);
  assert.equal(shard.body.isStatic, false);
  assert.equal(shard.body.mass, 1);
  assert.equal(shard.body.linearDamping, 0);
  assert.deepEqual(shard.body.position, { x: 200, y: 150 });
  assert.deepEqual(shard.body.velocity, { x: 0, y: 0 });
  assert.deepEqual(shard.shape, { type: SHAPE_TYPES.CIRCLE, radius: 24 });
  assert.deepEqual(shard.offset, { x: 0, y: 0 });
  assert.equal(shard.restitution, null);
  assert.deepEqual(shard.visual, DEFAULT_SHARD_VISUAL);
  assert.deepEqual(shard.interaction, {
    isHovered: false,
    isSelected: false,
    isDragging: false,
    dragOffset: { x: 0, y: 0 }
  });
});

test("invalid IDs, shapes, dimensions, physical values, and visual values are rejected", () => {
  const validShape = { type: SHAPE_TYPES.CIRCLE, radius: 15 };

  // Invalid IDs
  assert.throws(() => createShard({ id: "", shape: validShape }), TypeError);
  assert.throws(() => createShard({ id: "   ", shape: validShape }), TypeError);
  assert.throws(() => createShard({ id: 42, shape: validShape }), TypeError);
  assert.throws(() => createShard(null), TypeError);

  // Invalid shapes & dimensions
  assert.throws(() => createShard({ id: "s1", shape: null }), TypeError);
  assert.throws(() => createShard({ id: "s1", shape: { type: "triangle" } }), RangeError);
  assert.throws(
    () => createShard({ id: "s1", shape: { type: SHAPE_TYPES.CIRCLE, radius: 0 } }),
    RangeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: { type: SHAPE_TYPES.CIRCLE, radius: -5 } }),
    RangeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: { type: SHAPE_TYPES.AABB, width: 20, height: 0 } }),
    RangeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: { type: SHAPE_TYPES.AABB, width: -10, height: 10 } }),
    RangeError
  );

  // Invalid physical properties
  assert.throws(() => createShard({ id: "s1", shape: validShape, mass: 0 }), RangeError);
  assert.throws(() => createShard({ id: "s1", shape: validShape, mass: -2 }), RangeError);
  assert.throws(() => createShard({ id: "s1", shape: validShape, linearDamping: -0.5 }), RangeError);
  assert.throws(() => createShard({ id: "s1", shape: validShape, restitution: 1.5 }), RangeError);
  assert.throws(() => createShard({ id: "s1", shape: validShape, restitution: -0.1 }), RangeError);
  assert.throws(
    () => createShard({ id: "s1", shape: validShape, offset: { x: Number.NaN, y: 0 } }),
    TypeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: validShape, position: { x: 0, y: Number.POSITIVE_INFINITY } }),
    TypeError
  );

  // Invalid visual properties
  assert.throws(() => createShard({ id: "s1", shape: validShape, visual: "red" }), TypeError);
  assert.throws(
    () => createShard({ id: "s1", shape: validShape, visual: { fillColor: "" } }),
    TypeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: validShape, visual: { facetCount: 2 } }),
    RangeError
  );
  assert.throws(
    () => createShard({ id: "s1", shape: validShape, visual: { opacity: 1.2 } }),
    RangeError
  );
});

test("circle and AABB hit testing respects world coordinates, offsets, and inclusive boundaries", () => {
  // Circle centered at (100 + 10, 200 - 20) = (110, 180), radius 25
  const circleShard = createShard({
    id: "circle-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 25 },
    position: { x: 100, y: 200 },
    offset: { x: 10, y: -20 }
  });

  assert.equal(circleShard.containsPoint({ x: 110, y: 180 }), true); // center
  assert.equal(circleShard.containsPoint({ x: 135, y: 180 }), true); // exact perimeter (dist = 25)
  assert.equal(circleShard.containsPoint({ x: 125, y: 200 }), true); // 3-4-5 triangle: dx=15, dy=20, dist=25
  assert.equal(circleShard.containsPoint({ x: 135.01, y: 180 }), false); // outside
  assert.equal(circleShard.containsPoint({ x: 100, y: 200 }), true); // body origin, dist=sqrt(500)~22.36 <= 25
  assert.equal(circleShard.containsPoint({ x: 80, y: 200 }), false); // dist=sqrt(30^2+20^2) > 25

  // AABB centered at (300 - 10, 400 + 5) = (290, 405), width 40, height 20 -> [270, 310] x [395, 415]
  const aabbShard = createShard({
    id: "aabb-shard",
    shape: { type: SHAPE_TYPES.AABB, width: 40, height: 20 },
    position: { x: 300, y: 400 },
    offset: { x: -10, y: 5 }
  });

  assert.equal(aabbShard.containsPoint({ x: 290, y: 405 }), true); // interior
  assert.equal(aabbShard.containsPoint({ x: 270, y: 395 }), true); // top-left corner (inclusive)
  assert.equal(aabbShard.containsPoint({ x: 310, y: 415 }), true); // bottom-right corner (inclusive)
  assert.equal(aabbShard.containsPoint({ x: 269.99, y: 405 }), false); // just left
  assert.equal(aabbShard.containsPoint({ x: 290, y: 415.01 }), false); // just below

  assert.throws(() => circleShard.containsPoint(null), TypeError);
  assert.throws(() => aabbShard.containsPoint({ x: Number.NaN, y: 0 }), TypeError);
});

test("interaction methods update safely and snapshot returns defensive copies", () => {
  const initPos = { x: 50, y: 60 };
  const initOffset = { x: 4, y: -4 };
  const initVisual = {
    fillColor: "rgba(54, 118, 206, 0.62)",
    strokeColor: "#e0be78",
    glowColor: "rgba(54, 118, 206, 0.4)",
    facetCount: 8,
    opacity: 0.9
  };

  const shard = createShard({
    id: "sapphire-1",
    shape: { type: SHAPE_TYPES.AABB, width: 30, height: 30 },
    position: initPos,
    offset: initOffset,
    visual: initVisual,
    restitution: 0.4,
    mass: 2.5,
    linearDamping: 0.3
  });

  // Mutating input objects does not leak into shard
  initPos.x = 999;
  initOffset.y = 999;
  initVisual.fillColor = "mutated";

  shard.setHovered(true);
  shard.setSelected(true);
  shard.setDragging(true, { x: -6, y: 8 });

  assert.equal(shard.isHovered, true);
  assert.equal(shard.isSelected, true);
  assert.equal(shard.isDragging, true);
  assert.deepEqual(shard.dragOffset, { x: -6, y: 8 });

  // Validate interaction method inputs
  assert.throws(() => shard.setHovered("true"), TypeError);
  assert.throws(() => shard.setSelected(1), TypeError);
  assert.throws(() => shard.setDragging("no"), TypeError);
  assert.throws(() => shard.setDragOffset({ x: Number.NaN, y: 0 }), TypeError);

  const snapshot = shard.getSnapshot();
  assert.equal(snapshot.id, "sapphire-1");
  assert.deepEqual(snapshot.position, { x: 50, y: 60 });
  assert.deepEqual(snapshot.offset, { x: 4, y: -4 });
  assert.equal(snapshot.visual.fillColor, "rgba(54, 118, 206, 0.62)");
  assert.deepEqual(snapshot.interaction, {
    isHovered: true,
    isSelected: true,
    isDragging: true,
    dragOffset: { x: -6, y: 8 }
  });

  // Mutating snapshot must not mutate shard internals
  snapshot.position.x = -999;
  snapshot.velocity.y = 500;
  snapshot.shape.width = 999;
  snapshot.offset.x = 999;
  snapshot.visual.opacity = 0;
  snapshot.interaction.isDragging = false;
  snapshot.interaction.dragOffset.x = 777;

  const fresh = shard.getSnapshot();
  assert.deepEqual(fresh.position, { x: 50, y: 60 });
  assert.deepEqual(fresh.velocity, { x: 0, y: 0 });
  assert.equal(fresh.shape.width, 30);
  assert.deepEqual(fresh.offset, { x: 4, y: -4 });
  assert.equal(fresh.visual.opacity, 0.9);
  assert.equal(fresh.interaction.isDragging, true);
  assert.deepEqual(fresh.interaction.dragOffset, { x: -6, y: 8 });

  // Stopping drag clears dragOffset
  shard.setDragging(false);
  assert.equal(shard.isDragging, false);
  assert.deepEqual(shard.dragOffset, { x: 0, y: 0 });
});

test("PhysicsWorld registration, duplicate prevention, unregistration, and interaction cleanup", () => {
  const world = createPhysicsWorld();
  const shard = createShard({
    id: "gold-1",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
    position: { x: 120, y: 80 }
  });

  assert.equal(shard.registerWithWorld(world), true);
  assert.equal(world.getBodyCount(), 1);
  assert.equal(world.hasBody(shard.body), true);

  // Duplicate registration is safely prevented
  assert.equal(shard.registerWithWorld(world), false);
  assert.equal(world.getBodyCount(), 1);

  shard.setHovered(true);
  shard.setSelected(true);
  shard.setDragging(true, { x: 2, y: 3 });

  // Unregistering removes body and clears interaction state
  assert.equal(shard.unregisterFromWorld(world), true);
  assert.equal(world.getBodyCount(), 0);
  assert.equal(world.hasBody(shard.body), false);
  assert.deepEqual(shard.interaction, {
    isHovered: false,
    isSelected: false,
    isDragging: false,
    dragOffset: { x: 0, y: 0 }
  });

  // Safe second unregistration when not in world
  assert.equal(shard.unregisterFromWorld(world), false);

  assert.throws(() => shard.registerWithWorld({}), TypeError);
  assert.throws(() => shard.unregisterFromWorld(null), TypeError);
});

test("shards step and collide deterministically inside PhysicsWorld", () => {
  const world = createPhysicsWorld({
    gravity: { x: 0, y: 100 },
    correctionPercent: 1,
    slop: 0
  });

  const dynamicShard = createShard({
    id: "dyn-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 100, y: 82 },
    velocity: { x: 0, y: 25 },
    restitution: 0.8
  });

  const staticBarrier = createShard({
    id: "channel-wall",
    type: BODY_TYPES.STATIC,
    shape: { type: SHAPE_TYPES.AABB, width: 120, height: 20 },
    position: { x: 100, y: 110 } // top surface at y = 100
  });

  dynamicShard.registerWithWorld(world);
  staticBarrier.registerWithWorld(world);

  const dt = 0.2;
  // Step 1: velocity = 25 + 100*0.2 = 45; y = 82 + 45*0.2 = 91 -> overlap with y=100 is 1px!
  const step1 = world.step(dt);
  assert.equal(step1.collisions.length, 1);
  assertClose(dynamicShard.body.position.y, 90);
  assertClose(dynamicShard.body.velocity.y, -45 * 0.8);
  assert.deepEqual(staticBarrier.body.position, { x: 100, y: 110 });
});
