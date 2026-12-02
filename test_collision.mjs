import test from "node:test";
import assert from "node:assert/strict";

import {
  SHAPE_TYPES,
  createCircleShape,
  createAabbShape,
  createAabbFromCenter,
  detectCircleCollision,
  detectAabbCollision,
  detectCircleAabbCollision,
  detectCollision,
  resolveCollision
} from "./src/physics/collision.js";

import { BODY_TYPES, createPhysicsBody } from "./src/physics/physicsBody.js";

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("circle-circle collision detects overlap, separation, touching, and concentric edge case", () => {
  const a = createCircleShape({ x: 0, y: 0, radius: 10 });
  const overlapping = createCircleShape({ x: 15, y: 0, radius: 10 });
  const touching = createCircleShape({ x: 20, y: 0, radius: 10 });
  const separated = createCircleShape({ x: 25, y: 0, radius: 10 });
  const concentric = createCircleShape({ x: 0, y: 0, radius: 5 });

  // Overlap: dist = 15, radiusSum = 20 -> penetration = 5, normal = (1, 0)
  const hit = detectCircleCollision(a, overlapping);
  assert.equal(hit.collided, true);
  assertClose(hit.normal.x, 1);
  assertClose(hit.normal.y, 0);
  assertClose(hit.penetration, 5);
  assertClose(hit.contactPoint.x, 7.5);
  assertClose(hit.contactPoint.y, 0);

  // Diagonal overlap (3-4-5 triangle)
  const diag = createCircleShape({ x: 6, y: 8, radius: 5 }); // dist = 10, sum = 15
  const diagHit = detectCircleCollision(a, diag);
  assert.equal(diagHit.collided, true);
  assertClose(diagHit.normal.x, 0.6);
  assertClose(diagHit.normal.y, 0.8);
  assertClose(diagHit.penetration, 5);

  // Touching boundary (zero penetration) -> non-colliding
  const touchHit = detectCircleCollision(a, touching);
  assert.equal(touchHit.collided, false);
  assert.equal(touchHit.penetration, 0);
  assert.equal(touchHit.contactPoint, null);

  // Separated
  const sepHit = detectCircleCollision(a, separated);
  assert.equal(sepHit.collided, false);
  assert.equal(sepHit.penetration, 0);

  // Concentric fallback normal (1, 0)
  const concentricHit = detectCircleCollision(a, concentric);
  assert.equal(concentricHit.collided, true);
  assert.deepEqual(concentricHit.normal, { x: 1, y: 0 });
  assert.equal(concentricHit.penetration, 15);
});

test("AABB-AABB collision detects overlap, separation, touching, and minimum axis normals", () => {
  const boxA = createAabbShape({ x: 0, y: 0, width: 40, height: 40 });
  const overlapX = createAabbShape({ x: 32, y: 5, width: 40, height: 40 });
  const overlapY = createAabbShape({ x: 4, y: 35, width: 40, height: 40 });
  const touching = createAabbShape({ x: 40, y: 0, width: 40, height: 40 });
  const separated = createAabbShape({ x: 50, y: 0, width: 20, height: 20 });

  // Minimum penetration along X: overlapX = 8, overlapY = 35
  const hitX = detectAabbCollision(boxA, overlapX);
  assert.equal(hitX.collided, true);
  assert.deepEqual(hitX.normal, { x: 1, y: 0 });
  assertClose(hitX.penetration, 8);
  assert.deepEqual(hitX.contactPoint, { x: 36, y: 22.5 });

  // Minimum penetration along Y: overlapX = 36, overlapY = 5
  const hitY = detectAabbCollision(boxA, overlapY);
  assert.equal(hitY.collided, true);
  assert.deepEqual(hitY.normal, { x: 0, y: 1 });
  assertClose(hitY.penetration, 5);

  // Touching edge at x = 40 -> non-colliding
  assert.equal(detectAabbCollision(boxA, touching).collided, false);
  assert.equal(detectAabbCollision(boxA, separated).collided, false);

  // Center-created AABB compatibility
  const centered = createAabbFromCenter({ x: 20, y: 20, width: 40, height: 40 });
  assert.deepEqual(centered, boxA);
});

test("circle-AABB collision handles corner, edge, inside-box, touching, and reversed dispatch", () => {
  const box = createAabbShape({ x: 100, y: 100, width: 80, height: 40 }); // [100,180] x [100,140]

  // Circle above top edge: center (140, 92), radius 10 -> closest (140, 100), dist = 8, pen = 2, normal = (0, 1)
  const topCircle = createCircleShape({ x: 140, y: 92, radius: 10 });
  const topHit = detectCircleAabbCollision(topCircle, box);
  assert.equal(topHit.collided, true);
  assert.deepEqual(topHit.normal, { x: 0, y: 1 });
  assertClose(topHit.penetration, 2);
  assert.deepEqual(topHit.contactPoint, { x: 140, y: 100 });

  // Reversed dispatch via detectCollision(box, topCircle) flips normal to point box -> circle
  const reversedHit = detectCollision(box, topCircle);
  assert.equal(reversedHit.collided, true);
  assert.deepEqual(reversedHit.normal, { x: 0, y: -1 });
  assertClose(reversedHit.penetration, 2);

  // Corner hit: center (94, 92), radius 10 -> dx = 6, dy = 8, dist = 10 -> touching (non-colliding)
  const cornerTouch = createCircleShape({ x: 94, y: 92, radius: 10 });
  assert.equal(detectCircleAabbCollision(cornerTouch, box).collided, false);

  // Corner overlap: center (97, 96), radius 10 -> dx = 3, dy = 4, dist = 5 -> pen = 5, normal = (0.6, 0.8)
  const cornerHit = detectCircleAabbCollision(createCircleShape({ x: 97, y: 96, radius: 10 }), box);
  assert.equal(cornerHit.collided, true);
  assertClose(cornerHit.normal.x, 0.6);
  assertClose(cornerHit.normal.y, 0.8);
  assertClose(cornerHit.penetration, 5);
  assert.deepEqual(cornerHit.contactPoint, { x: 100, y: 100 });

  // Separated
  assert.equal(
    detectCircleAabbCollision(createCircleShape({ x: 50, y: 50, radius: 10 }), box).collided,
    false
  );

  // Deep penetration (circle center inside box near top edge at y = 103)
  const insideCircle = createCircleShape({ x: 140, y: 103, radius: 10 });
  const insideHit = detectCircleAabbCollision(insideCircle, box);
  assert.equal(insideHit.collided, true);
  assert.deepEqual(insideHit.normal, { x: 0, y: 1 });
  assertClose(insideHit.penetration, 13); // radius 10 + distTop 3
});

test("dynamic body collision resolution, restitution, and positional correction", () => {
  // Equal-mass elastic head-on collision (restitution = 1)
  const bodyA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 }, mass: 2 });
  const bodyB = createPhysicsBody({ position: { x: 16, y: 0 }, velocity: { x: -4, y: 0 }, mass: 2 });

  const manifold = detectCircleCollision(
    createCircleShape({ x: bodyA.position.x, y: bodyA.position.y, radius: 10 }),
    createCircleShape({ x: bodyB.position.x, y: bodyB.position.y, radius: 10 })
  );
  assert.equal(manifold.collided, true);
  assertClose(manifold.penetration, 4);

  const result = resolveCollision(bodyA, bodyB, manifold, {
    restitution: 1,
    correctionPercent: 1,
    slop: 0
  });

  assert.equal(result.resolved, true);
  // Equal mass, elastic: velocities swap!
  assertClose(bodyA.velocity.x, -4);
  assertClose(bodyB.velocity.x, 10);
  // Positional correction splits 4px overlap equally: A at -2, B at +18 -> distance = 20
  assertClose(bodyA.position.x, -2);
  assertClose(bodyB.position.x, 18);

  // Inelastic collision (restitution = 0)
  const inA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 10, y: 0 }, mass: 1 });
  const inB = createPhysicsBody({ position: { x: 18, y: 0 }, velocity: { x: 0, y: 0 }, mass: 1 });
  const inManifold = detectCircleCollision(
    { x: 0, y: 0, radius: 10 },
    { x: 18, y: 0, radius: 10 }
  );
  resolveCollision(inA, inB, inManifold, { restitution: 0, correctionPercent: 0.5, slop: 0 });
  assertClose(inA.velocity.x, 5);
  assertClose(inB.velocity.x, 5);
  assertClose(inA.position.x, -0.5);
  assertClose(inB.position.x, 18.5);
});

test("static bodies remain completely stationary during collision resolution", () => {
  const dynamicBall = createPhysicsBody({
    position: { x: 50, y: 94 },
    velocity: { x: 0, y: 20 },
    mass: 1
  });
  const staticFloor = createPhysicsBody({
    type: BODY_TYPES.STATIC,
    position: { x: 0, y: 100 }
  });

  const manifold = detectCollision(
    createCircleShape({ x: dynamicBall.position.x, y: dynamicBall.position.y, radius: 10 }),
    createAabbShape({ x: staticFloor.position.x, y: staticFloor.position.y, width: 100, height: 20 })
  );
  assert.equal(manifold.collided, true);
  assert.deepEqual(manifold.normal, { x: 0, y: 1 });
  assertClose(manifold.penetration, 4);

  resolveCollision(dynamicBall, staticFloor, manifold, {
    restitution: 0.5,
    correctionPercent: 1,
    slop: 0
  });

  // Dynamic ball bounces upward and is pushed completely out of floor (y = 90)
  assertClose(dynamicBall.velocity.y, -10);
  assertClose(dynamicBall.position.y, 90);

  // Static floor remains untouched
  assert.deepEqual(staticFloor.position, { x: 0, y: 100 });
  assert.deepEqual(staticFloor.velocity, { x: 0, y: 0 });

  // Two static bodies colliding produce no resolution
  const staticB = createPhysicsBody({ isStatic: true, position: { x: 10, y: 100 } });
  const twoStaticRes = resolveCollision(staticFloor, staticB, manifold);
  assert.equal(twoStaticRes.resolved, false);
  assert.equal(twoStaticRes.impulseMagnitude, 0);
});

test("already-separating bodies receive positional correction without extra velocity impulse", () => {
  const bodyA = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: -5, y: 0 }, mass: 1 });
  const bodyB = createPhysicsBody({ position: { x: 16, y: 0 }, velocity: { x: 5, y: 0 }, mass: 1 });

  const manifold = detectCircleCollision({ x: 0, y: 0, radius: 10 }, { x: 16, y: 0, radius: 10 });
  const res = resolveCollision(bodyA, bodyB, manifold, {
    restitution: 1,
    correctionPercent: 1
  });

  assert.equal(res.resolved, true);
  assert.equal(res.impulseMagnitude, 0);
  assertClose(bodyA.velocity.x, -5);
  assertClose(bodyB.velocity.x, 5);
  assertClose(bodyA.position.x, -2);
  assertClose(bodyB.position.x, 18);
});

test("invalid shapes, parameters, and deterministic repeated collision resolution", () => {
  assert.throws(() => createCircleShape({ x: 0, y: 0, radius: 0 }), RangeError);
  assert.throws(() => createCircleShape({ x: 0, y: 0, radius: -5 }), RangeError);
  assert.throws(() => createAabbShape({ x: 0, y: 0, width: 10, height: -1 }), RangeError);
  assert.throws(() => createAabbShape({ x: Number.NaN, y: 0, width: 10, height: 10 }), TypeError);
  assert.throws(() => detectCircleCollision({ x: 0, y: 0, radius: -1 }, { x: 0, y: 0, radius: 1 }), RangeError);
  assert.throws(() => detectCollision({ type: "polygon" }, { type: SHAPE_TYPES.CIRCLE, x: 0, y: 0, radius: 5 }), RangeError);

  const b1 = createPhysicsBody({ position: { x: 0, y: 0 }, velocity: { x: 5, y: 0 } });
  const b2 = createPhysicsBody({ position: { x: 15, y: 0 }, velocity: { x: -5, y: 0 } });
  const manifold = detectCircleCollision({ x: 0, y: 0, radius: 10 }, { x: 15, y: 0, radius: 10 });

  assert.throws(() => resolveCollision(b1, b2, manifold, { restitution: 1.5 }), RangeError);
  assert.throws(() => resolveCollision(b1, b2, manifold, { restitution: -0.1 }), RangeError);
  assert.throws(() => resolveCollision(b1, b2, manifold, { correctionPercent: 2 }), RangeError);
  assert.throws(() => resolveCollision(b1, b2, manifold, { slop: -0.5 }), RangeError);
  assert.throws(() => resolveCollision(null, b2, manifold), TypeError);
  assert.throws(
    () => resolveCollision(b1, b2, { collided: true, normal: { x: 0, y: 0 }, penetration: 1 }),
    RangeError
  );

  // Deterministic repeated collision resolution
  const runScenario = () => {
    const a = createPhysicsBody({ position: { x: 10, y: 20 }, velocity: { x: 8, y: -3 }, mass: 1.5 });
    const b = createPhysicsBody({ position: { x: 22, y: 24 }, velocity: { x: -2, y: 4 }, mass: 2.5 });
    const m = detectCircleCollision(
      createCircleShape({ x: a.position.x, y: a.position.y, radius: 10 }),
      createCircleShape({ x: b.position.x, y: b.position.y, radius: 10 })
    );
    const out = resolveCollision(a, b, m, { restitution: 0.7, correctionPercent: 0.8, slop: 0.01 });
    return { a: a.getSnapshot(), b: b.getSnapshot(), out };
  };

  assert.deepEqual(runScenario(), runScenario());
});
