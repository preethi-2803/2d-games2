import test from "node:test";
import assert from "node:assert/strict";

import { BODY_TYPES, createPhysicsBody } from "./src/physics/physicsBody.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("registration, removal, clearing, and duplicate prevention", () => {
  const world = createPhysicsWorld();
  const bodyA = createPhysicsBody({ position: { x: 10, y: 20 } });
  const bodyB = createPhysicsBody({ position: { x: 50, y: 20 }, type: BODY_TYPES.STATIC });

  assert.equal(world.getBodyCount(), 0);
  assert.deepEqual(world.getBodies(), []);
  assert.equal(world.hasBody(bodyA), false);

  world.addBody(bodyA, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
  world.addBody(bodyB, { shape: { type: SHAPE_TYPES.AABB, width: 40, height: 20 } });

  assert.equal(world.getBodyCount(), 2);
  assert.equal(world.hasBody(bodyA), true);
  assert.equal(world.hasBody(bodyB), true);

  const bodiesSnapshot = world.getBodies();
  assert.deepEqual(bodiesSnapshot, [bodyA, bodyB]);
  // Mutating returned array does not mutate world registry
  bodiesSnapshot.pop();
  assert.equal(world.getBodyCount(), 2);

  // Duplicate registration throws
  assert.throws(
    () => world.addBody(bodyA, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } }),
    Error
  );

  // Removal
  assert.equal(world.removeBody(bodyA), true);
  assert.equal(world.removeBody(bodyA), false);
  assert.equal(world.hasBody(bodyA), false);
  assert.equal(world.getBodyCount(), 1);

  // Clear
  world.clear();
  assert.equal(world.getBodyCount(), 0);
  assert.equal(world.hasBody(bodyB), false);

  // Can re-register after clear
  world.addBody(bodyA, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  assert.equal(world.getBodyCount(), 1);
});

test("invalid bodies, shapes, world configuration, and deltaTime validation", () => {
  assert.throws(() => createPhysicsWorld({ gravity: { x: Number.NaN, y: 0 } }), TypeError);
  assert.throws(() => createPhysicsWorld({ restitution: 1.2 }), RangeError);
  assert.throws(() => createPhysicsWorld({ restitution: -0.1 }), RangeError);
  assert.throws(() => createPhysicsWorld({ correctionPercent: -0.1 }), RangeError);
  assert.throws(() => createPhysicsWorld({ correctionPercent: 1.5 }), RangeError);
  assert.throws(() => createPhysicsWorld({ slop: -1 }), RangeError);
  assert.throws(() => createPhysicsWorld({ solverIterations: 0 }), RangeError);
  assert.throws(() => createPhysicsWorld({ solverIterations: 1.5 }), RangeError);
  assert.throws(() => createPhysicsWorld({ onCollision: "invalid" }), TypeError);

  const world = createPhysicsWorld();
  const validBody = createPhysicsBody();

  assert.throws(() => world.addBody(null, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 5 } }), TypeError);
  assert.throws(() => world.addBody(validBody, null), TypeError);
  assert.throws(() => world.addBody(validBody, { shape: null }), TypeError);
  assert.throws(() => world.addBody(validBody, { shape: { type: "polygon" } }), RangeError);
  assert.throws(() => world.addBody(validBody, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 0 } }), RangeError);
  assert.throws(() => world.addBody(validBody, { shape: { type: SHAPE_TYPES.AABB, width: 10, height: -2 } }), RangeError);
  assert.throws(
    () =>
      world.addBody(validBody, {
        shape: { type: SHAPE_TYPES.CIRCLE, radius: 5 },
        offset: { x: Number.POSITIVE_INFINITY, y: 0 }
      }),
    TypeError
  );
  assert.throws(
    () =>
      world.addBody(validBody, {
        shape: { type: SHAPE_TYPES.CIRCLE, radius: 5 },
        restitution: 2
      }),
    RangeError
  );

  assert.throws(() => world.step(0), RangeError);
  assert.throws(() => world.step(-1 / 60), RangeError);
  assert.throws(() => world.step(Number.NaN), RangeError);
  assert.throws(() => world.step(Number.POSITIVE_INFINITY), RangeError);
  assert.throws(() => world.step("0.016"), RangeError);
});

test("gravity applies only to dynamic bodies and static bodies remain stationary", () => {
  const world = createPhysicsWorld({
    gravity: { x: 0, y: 120 }
  });

  const dynamicBody = createPhysicsBody({ position: { x: 100, y: 100 }, mass: 3 });
  const staticBody = createPhysicsBody({ position: { x: 300, y: 100 }, isStatic: true });

  world.addBody(dynamicBody, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  world.addBody(staticBody, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });

  const dt = 1 / 60;
  const result = world.step(dt);

  assert.equal(result.deltaTime, dt);
  assert.equal(result.bodyCount, 2);
  assert.deepEqual(result.collisions, []);

  // F = m * g -> a = g = (0, 120) regardless of mass
  assertClose(dynamicBody.acceleration.y, 120);
  assertClose(dynamicBody.velocity.y, 120 * dt);
  assertClose(dynamicBody.position.y, 100 + 120 * dt * dt);

  // Static body stays put
  assert.deepEqual(staticBody.position, { x: 300, y: 100 });
  assert.deepEqual(staticBody.velocity, { x: 0, y: 0 });
  assert.deepEqual(staticBody.acceleration, { x: 0, y: 0 });
});

test("circle-circle collision resolution and shape offset handling", () => {
  const world = createPhysicsWorld({ restitution: 1, correctionPercent: 1, slop: 0 });

  // Offset shifts circle A center to (0 + 5, 0) = (5, 0)
  const bodyA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 }, mass: 1 });
  const bodyB = createPhysicsBody({ position: { x: 21, y: 0 }, velocity: { x: -4, y: 0 }, mass: 1 });

  world.addBody(bodyA, {
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    offset: { x: 5, y: 0 }
  });
  world.addBody(bodyB, {
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }
  });

  const dt = 0.1;
  // After integration: A center = (6, 0), B pos = (20.6, 0) -> dist = 14.6, overlap = 5.4
  const stepResult = world.step(dt);

  assert.equal(stepResult.collisions.length, 1);
  assert.equal(stepResult.collisions[0].bodyA, bodyA);
  assert.equal(stepResult.collisions[0].bodyB, bodyB);
  assertClose(stepResult.collisions[0].manifold.penetration, 5.4);

  // Elastic equal-mass swap
  assertClose(bodyA.velocity.x, -4);
  assertClose(bodyB.velocity.x, 10);

  // Separated so shape centers are >= 20 apart
  const centerDistance = (bodyB.position.x - (bodyA.position.x + 5));
  assertClose(centerDistance, 20);
});

test("AABB-AABB collisions use body.position + offset as center", () => {
  const world = createPhysicsWorld({ restitution: 0, correctionPercent: 1, slop: 0 });

  // Center at (0, 0), 20x20 -> [-10, 10] x [-10, 10]
  const boxA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 }, mass: 1 });
  // Center at (17, 0), 20x20 -> [7, 27] x [-10, 10]
  const boxB = createPhysicsBody({ position: { x: 17, y: 0 }, velocity: { x: 0, y: 0 }, mass: 1 });

  world.addBody(boxA, { shape: { type: SHAPE_TYPES.AABB, width: 20, height: 20 } });
  world.addBody(boxB, { shape: { type: SHAPE_TYPES.AABB, width: 20, height: 20 } });

  const dt = 0.1; // boxA moves to x = 1 -> overlap = 4
  const stepResult = world.step(dt);

  assert.equal(stepResult.collisions.length, 1);
  assert.deepEqual(stepResult.collisions[0].manifold.normal, { x: 1, y: 0 });
  assertClose(stepResult.collisions[0].manifold.penetration, 4);
  assertClose(boxA.velocity.x, 5);
  assertClose(boxB.velocity.x, 5);
  assertClose(boxB.position.x - boxA.position.x, 20);
});

test("circle-AABB collisions, per-body restitution overrides, and pair-combination rule", () => {
  const events = [];
  const world = createPhysicsWorld({
    restitution: 0.2,
    correctionPercent: 1,
    slop: 0,
    onCollision: (event) => events.push(event)
  });

  // Dynamic ball falling onto static floor
  const ball = createPhysicsBody({ position: { x: 100, y: 86 }, velocity: { x: 0, y: 20 }, mass: 1 });
  const floor = createPhysicsBody({ position: { x: 100, y: 110 }, isStatic: true }); // top at y = 100

  world.addBody(ball, {
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    restitution: 0.75
  });
  world.addBody(floor, {
    shape: { type: SHAPE_TYPES.AABB, width: 200, height: 20 }
  });

  const dt = 0.2; // ball integrates to y = 90 -> bottom at 100? Let's make sure it penetrates:
  // Actually 86 + 20 * 0.2 = 90 (touching). Step once more at v=20 -> y = 94 (pen = 4).
  const step1 = world.step(dt);
  assert.equal(step1.collisions.length, 0);

  const step2 = world.step(dt);
  assert.equal(step2.collisions.length, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].restitution, 0.75); // only ball had override, so 0.75 is used
  assertClose(ball.velocity.y, -15);
  assertClose(ball.position.y, 90);
  assert.deepEqual(floor.position, { x: 100, y: 110 });

  // Both overrides -> Math.max(0.3, 0.8) = 0.8
  const b1 = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 } });
  const b2 = createPhysicsBody({ position: { x: 16, y: 0 }, velocity: { x: -10, y: 0 } });
  const pairWorld = createPhysicsWorld({ restitution: 0.1 });
  pairWorld.addBody(b1, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }, restitution: 0.3 });
  pairWorld.addBody(b2, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 }, restitution: 0.8 });
  const pairStep = pairWorld.step(0.01);
  assert.equal(pairStep.collisions[0].restitution, 0.8);

  // Neither override -> world default 0.1
  const d1 = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 } });
  const d2 = createPhysicsBody({ position: { x: 16, y: 0 }, velocity: { x: -10, y: 0 } });
  const defaultWorld = createPhysicsWorld({ restitution: 0.1 });
  defaultWorld.addBody(d1, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  defaultWorld.addBody(d2, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  const defaultStep = defaultWorld.step(0.01);
  assert.equal(defaultStep.collisions[0].restitution, 0.1);
});

test("unique pair processing, solverIterations deduplication, and static-static skipping", () => {
  const callbackEvents = [];
  const world = createPhysicsWorld({
    solverIterations: 4,
    correctionPercent: 0.25, // intentionally partial so multiple iterations still detect overlap
    onCollision: (ev) => callbackEvents.push(ev)
  });

  const dynA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 2, y: 0 } });
  const dynB = createPhysicsBody({ position: { x: 10, y: 0 }, velocity: { x: -2, y: 0 } });
  const staticA = createPhysicsBody({ position: { x: 200, y: 200 }, isStatic: true });
  const staticB = createPhysicsBody({ position: { x: 205, y: 200 }, isStatic: true });

  world.addBody(dynA, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  world.addBody(dynB, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  world.addBody(staticA, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  world.addBody(staticB, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });

  const result = world.step(1 / 60);

  // Only (dynA, dynB) should be reported once, despite 4 solver iterations and overlapping staticA/staticB
  assert.equal(result.collisions.length, 1);
  assert.equal(callbackEvents.length, 1);
  assert.equal(result.collisions[0].bodyA, dynA);
  assert.equal(result.collisions[0].bodyB, dynB);
  assert.deepEqual(staticA.position, { x: 200, y: 200 });
  assert.deepEqual(staticB.position, { x: 205, y: 200 });
});

test("removed bodies no longer integrate or collide and multi-step simulation is deterministic", () => {
  const runWorld = () => {
    const world = createPhysicsWorld({
      gravity: { x: 0, y: 50 },
      restitution: 0.6,
      correctionPercent: 0.8,
      slop: 0
    });

    const b1 = createPhysicsBody({
      position: { x: 100, y: 20 },
      velocity: { x: 15, y: 0 },
      mass: 2,
      linearDamping: 0.1
    });
    const b2 = createPhysicsBody({
      position: { x: 130, y: 20 },
      velocity: { x: -10, y: 0 },
      mass: 1.5
    });
    const floor = createPhysicsBody({
      position: { x: 120, y: 100 },
      isStatic: true
    });

    world.addBody(b1, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
    world.addBody(b2, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 12 } });
    world.addBody(floor, { shape: { type: SHAPE_TYPES.AABB, width: 300, height: 20 } });

    const dt = 1 / 60;
    for (let i = 0; i < 90; i += 1) {
      world.step(dt);
    }

    return {
      b1: b1.getSnapshot(),
      b2: b2.getSnapshot(),
      floor: floor.getSnapshot()
    };
  };

  assert.deepEqual(runWorld(), runWorld());

  // Verify removal stops integration & collisions
  const world = createPhysicsWorld({ gravity: { x: 0, y: 100 } });
  const a = createPhysicsBody({ position: { x: 0, y: 0 } });
  const b = createPhysicsBody({ position: { x: 5, y: 0 } });
  world.addBody(a, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });
  world.addBody(b, { shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 } });

  world.removeBody(b);
  const res = world.step(1 / 60);
  assert.equal(res.bodyCount, 1);
  assert.equal(res.collisions.length, 0);
  assert.deepEqual(b.position, { x: 5, y: 0 });
});
