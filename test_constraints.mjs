import test from "node:test";
import assert from "node:assert/strict";

import { BODY_TYPES, createPhysicsBody } from "./src/physics/physicsBody.js";
import {
  CONSTRAINT_TYPES,
  applyConstraintToBody,
  createBoxConstraint,
  createConstraintRegistry,
  createHorizontalConstraint,
  createLineConstraint,
  createVerticalConstraint
} from "./src/physics/constraints.js";

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("horizontal line constraint projects position and velocity and preserves permitted X motion", () => {
  const constraint = createHorizontalConstraint({ y: 360, minX: 200, maxX: 800 });
  assert.equal(constraint.type, CONSTRAINT_TYPES.LINE);

  const body = createPhysicsBody({
    position: { x: 450, y: 395 },
    velocity: { x: 120, y: -85 },
    mass: 3,
    linearDamping: 0.4
  });
  body.applyForce({ x: 50, y: 25 });

  const result = applyConstraintToBody(body, constraint);
  assert.equal(result.constrained, true);
  assert.equal(result.skippedStatic, false);
  assert.equal(result.positionCorrected, true);
  assert.equal(result.velocityCorrected, true);
  assert.equal(result.clampedMin, false);
  assert.equal(result.clampedMax, false);

  assert.deepEqual(body.position, { x: 450, y: 360 });
  assert.deepEqual(body.velocity, { x: 120, y: 0 });
  // Unrelated physical properties remain untouched
  assert.equal(body.mass, 3);
  assert.equal(body.linearDamping, 0.4);
  assert.deepEqual(body.force, { x: 50, y: 25 });

  // Second pass when already aligned performs no further modification
  const cleanResult = applyConstraintToBody(body, constraint);
  assert.equal(cleanResult.constrained, false);
  assert.equal(cleanResult.positionCorrected, false);
  assert.equal(cleanResult.velocityCorrected, false);
});

test("vertical line constraint projects position and velocity and clamps extents", () => {
  const constraint = createVerticalConstraint({ x: 640, minY: 100, maxY: 600 });

  const body = createPhysicsBody({
    position: { x: 700, y: 50 },
    velocity: { x: 40, y: -60 }
  });

  const result = applyConstraintToBody(body, constraint);
  assert.equal(result.constrained, true);
  assert.equal(result.clampedMin, true);
  assert.equal(result.clampedMax, false);
  assert.deepEqual(body.position, { x: 640, y: 100 });
  // Outward upward velocity at minY is stopped
  assert.deepEqual(body.velocity, { x: 0, y: 0 });
});

test("arbitrary angled line constraint normalizes axis and projects position and velocity", () => {
  const originInput = { x: 100, y: 100 };
  const axisInput = { x: 3, y: 4 }; // non-unit -> normalized to (0.6, 0.8)
  const constraint = createLineConstraint({
    origin: originInput,
    axis: axisInput,
    minExtent: -50,
    maxExtent: 100
  });

  // Mutating caller inputs must not affect constraint
  originInput.x = 999;
  axisInput.x = 999;

  assertClose(constraint.axis.x, 0.6);
  assertClose(constraint.axis.y, 0.8);

  // Start at origin + (0.6, 0.8) * 50 + perpendicular (-0.8, 0.6) * 20 = (130 - 16, 140 + 12) = (114, 152)
  // Velocity = (0.6, 0.8) * 30 + (-0.8, 0.6) * 15 = (18 - 12, 24 + 9) = (6, 33)
  const body = createPhysicsBody({
    position: { x: 114, y: 152 },
    velocity: { x: 6, y: 33 }
  });

  const result = applyConstraintToBody(body, constraint);
  assert.equal(result.constrained, true);
  assert.equal(result.clampedMin, false);
  assert.equal(result.clampedMax, false);
  assertClose(body.position.x, 130);
  assertClose(body.position.y, 140);
  assertClose(body.velocity.x, 18);
  assertClose(body.velocity.y, 24);
});

test("line constraint endpoint outward velocity is stopped while inward velocity is preserved", () => {
  const rail = createHorizontalConstraint({ y: 200, minX: 100, maxX: 500 });

  // Beyond maxX moving outward (+X) -> clamped to maxX and velocity zeroed
  const movingOut = createPhysicsBody({ position: { x: 520, y: 200 }, velocity: { x: 30, y: 0 } });
  const outRes = applyConstraintToBody(movingOut, rail);
  assert.equal(outRes.clampedMax, true);
  assert.deepEqual(movingOut.position, { x: 500, y: 200 });
  assert.deepEqual(movingOut.velocity, { x: 0, y: 0 });

  // At minX moving inward (+X) -> preserved
  const movingIn = createPhysicsBody({ position: { x: 100, y: 200 }, velocity: { x: 25, y: 10 } });
  const inRes = applyConstraintToBody(movingIn, rail);
  assert.equal(inRes.positionCorrected, false);
  assert.equal(inRes.velocityCorrected, true);
  assert.deepEqual(movingIn.position, { x: 100, y: 200 });
  assert.deepEqual(movingIn.velocity, { x: 25, y: 0 });

  // Zero-length pin (minExtent === maxExtent) stops motion in both directions
  const pin = createLineConstraint({
    origin: { x: 300, y: 300 },
    axis: { x: 1, y: 0 },
    minExtent: 0,
    maxExtent: 0
  });
  const pinned = createPhysicsBody({ position: { x: 305, y: 310 }, velocity: { x: -40, y: 20 } });
  applyConstraintToBody(pinned, pin);
  assert.deepEqual(pinned.position, { x: 300, y: 300 });
  assert.deepEqual(pinned.velocity, { x: 0, y: 0 });
});

test("box constraint allows free interior motion and clamps all four boundaries safely", () => {
  const box = createBoxConstraint({ minX: 100, maxX: 300, minY: 50, maxY: 250 });
  assert.equal(box.type, CONSTRAINT_TYPES.BOX);

  // Interior movement untouched
  const inside = createPhysicsBody({ position: { x: 200, y: 150 }, velocity: { x: 45, y: -30 } });
  const insideRes = applyConstraintToBody(inside, box);
  assert.equal(insideRes.constrained, false);
  assert.deepEqual(inside.position, { x: 200, y: 150 });
  assert.deepEqual(inside.velocity, { x: 45, y: -30 });

  // Left wall (minX): outward vx < 0 zeroed, tangential vy preserved
  const left = createPhysicsBody({ position: { x: 90, y: 150 }, velocity: { x: -20, y: 35 } });
  const leftRes = applyConstraintToBody(left, box);
  assert.equal(leftRes.clampedMinX, true);
  assert.deepEqual(left.position, { x: 100, y: 150 });
  assert.deepEqual(left.velocity, { x: 0, y: 35 });

  // Right wall (maxX): outward vx > 0 zeroed, tangential vy preserved
  const right = createPhysicsBody({ position: { x: 315, y: 150 }, velocity: { x: 25, y: -15 } });
  const rightRes = applyConstraintToBody(right, box);
  assert.equal(rightRes.clampedMaxX, true);
  assert.deepEqual(right.position, { x: 300, y: 150 });
  assert.deepEqual(right.velocity, { x: 0, y: -15 });

  // Top wall (minY): outward vy < 0 zeroed, tangential vx preserved
  const top = createPhysicsBody({ position: { x: 200, y: 40 }, velocity: { x: 18, y: -50 } });
  const topRes = applyConstraintToBody(top, box);
  assert.equal(topRes.clampedMinY, true);
  assert.deepEqual(top.position, { x: 200, y: 50 });
  assert.deepEqual(top.velocity, { x: 18, y: 0 });

  // Bottom wall (maxY): outward vy > 0 zeroed, inward vx preserved
  const bottom = createPhysicsBody({ position: { x: 200, y: 270 }, velocity: { x: -12, y: 60 } });
  const bottomRes = applyConstraintToBody(bottom, box);
  assert.equal(bottomRes.clampedMaxY, true);
  assert.deepEqual(bottom.position, { x: 200, y: 250 });
  assert.deepEqual(bottom.velocity, { x: -12, y: 0 });

  // Right wall with inward velocity (vx < 0) preserves inward velocity
  const rightInward = createPhysicsBody({ position: { x: 305, y: 150 }, velocity: { x: -10, y: 5 } });
  applyConstraintToBody(rightInward, box);
  assert.deepEqual(rightInward.position, { x: 300, y: 150 });
  assert.deepEqual(rightInward.velocity, { x: -10, y: 5 });
});

test("static bodies are skipped safely without mutation", () => {
  const staticBody = createPhysicsBody({
    type: BODY_TYPES.STATIC,
    position: { x: 999, y: 999 }
  });
  const constraint = createHorizontalConstraint({ y: 100, minX: 0, maxX: 200 });

  const result = applyConstraintToBody(staticBody, constraint);
  assert.equal(result.constrained, false);
  assert.equal(result.skippedStatic, true);
  assert.deepEqual(staticBody.position, { x: 999, y: 999 });
  assert.deepEqual(staticBody.velocity, { x: 0, y: 0 });
});

test("invalid inputs and degenerate constraints are rejected", () => {
  assert.throws(
    () => createLineConstraint({ origin: { x: 0, y: 0 }, axis: { x: 0, y: 0 }, minExtent: 0, maxExtent: 10 }),
    RangeError
  );
  assert.throws(
    () => createLineConstraint({ origin: { x: 0, y: 0 }, axis: { x: 1, y: 0 }, minExtent: 50, maxExtent: 10 }),
    RangeError
  );
  assert.throws(
    () => createLineConstraint({ origin: { x: Number.NaN, y: 0 }, axis: { x: 1, y: 0 }, minExtent: 0, maxExtent: 10 }),
    TypeError
  );
  assert.throws(() => createHorizontalConstraint({ y: 0, minX: 100, maxX: 50 }), RangeError);
  assert.throws(() => createVerticalConstraint({ x: Number.POSITIVE_INFINITY, minY: 0, maxY: 10 }), TypeError);
  assert.throws(() => createBoxConstraint({ minX: 20, maxX: 10, minY: 0, maxY: 10 }), RangeError);
  assert.throws(() => createBoxConstraint({ minX: 0, maxX: 10, minY: 30, maxY: 10 }), RangeError);

  const body = createPhysicsBody();
  assert.throws(() => applyConstraintToBody(null, createBoxConstraint({ minX: 0, maxX: 10, minY: 0, maxY: 10 })), TypeError);
  assert.throws(() => applyConstraintToBody(body, { type: "circle" }), RangeError);
  assert.throws(() => applyConstraintToBody(body, null), TypeError);
});

test("constraint registry binding, defensive lookup, duplicate rejection, unbinding, clear, and applyAll", () => {
  const registry = createConstraintRegistry();
  const bodyA = createPhysicsBody({ position: { x: 150, y: 500 }, velocity: { x: 20, y: 40 } });
  const bodyB = createPhysicsBody({ position: { x: 900, y: 300 }, velocity: { x: 30, y: 50 } });
  const bodyStatic = createPhysicsBody({ isStatic: true, position: { x: 0, y: 0 } });

  const horiz = createHorizontalConstraint({ y: 200, minX: 100, maxX: 500 });
  const box = createBoxConstraint({ minX: 0, maxX: 800, minY: 0, maxY: 600 });

  assert.throws(() => registry.bindBody(null, horiz), TypeError);
  assert.throws(() => registry.bindBody(bodyA, { type: "bad" }), RangeError);

  registry.bindBody(bodyA, horiz);
  registry.bindBody(bodyB, box);
  registry.bindBody(bodyStatic, horiz);

  assert.equal(registry.hasBody(bodyA), true);
  assert.equal(registry.hasBody(bodyB), true);
  assert.throws(() => registry.bindBody(bodyA, box), /already has a registered constraint/);

  // Defensive lookup copy cannot alter stored constraint
  const fetched = registry.getConstraint(bodyA);
  assert.deepEqual(fetched.origin, { x: 0, y: 200 });
  fetched.origin.y = -999;
  assert.deepEqual(registry.getConstraint(bodyA).origin, { x: 0, y: 200 });
  assert.equal(registry.getConstraint(createPhysicsBody()), null);

  // Deterministic applyAll()
  const pass = registry.applyAll();
  assert.equal(pass.bodyCount, 3);
  assert.equal(pass.constrainedCount, 2);
  assert.equal(pass.results[0].body, bodyA);
  assert.equal(pass.results[1].body, bodyB);
  assert.equal(pass.results[2].body, bodyStatic);
  assert.equal(pass.results[2].result.skippedStatic, true);

  assert.deepEqual(bodyA.position, { x: 150, y: 200 });
  assert.deepEqual(bodyA.velocity, { x: 20, y: 0 });
  assert.deepEqual(bodyB.position, { x: 800, y: 300 });
  assert.deepEqual(bodyB.velocity, { x: 0, y: 50 });

  // Unbind and clear
  assert.equal(registry.unbindBody(bodyA), true);
  assert.equal(registry.unbindBody(bodyA), false);
  assert.equal(registry.hasBody(bodyA), false);
  assert.equal(registry.getConstraint(bodyA), null);

  registry.clear();
  assert.equal(registry.hasBody(bodyB), false);
  assert.equal(registry.applyAll().bodyCount, 0);
});
