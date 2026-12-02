import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_RATIO_TOLERANCE,
  FLOAT_EPSILON,
  RATIO_MODES,
  createMonochordString,
  createRatioTarget
} from "./src/entities/monochord.js";

function assertClose(actual, expected, epsilon = 1e-12) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("createRatioTarget validates inputs, computes exact part-to-whole ratios, and rejects mirrored values", () => {
  assert.equal(RATIO_MODES.PART_TO_WHOLE, "part-to-whole");
  assert.equal(DEFAULT_RATIO_TOLERANCE, 0.015);

  const half = createRatioTarget({ id: "octave", numerator: 1, denominator: 2 });
  const twoThirds = createRatioTarget({ id: "fifth", numerator: 2, denominator: 3 });
  const oneThird = createRatioTarget({ id: "twelfth", numerator: 1, denominator: 3 });

  assert.equal(half.mode, RATIO_MODES.PART_TO_WHOLE);
  assert.equal(half.targetRatio, 0.5);
  assert.equal(half.tolerance, DEFAULT_RATIO_TOLERANCE);
  assertClose(twoThirds.targetRatio, 2 / 3);
  assertClose(oneThird.targetRatio, 1 / 3);

  // Directional 2:3 accepts 2/3 and rejects mirrored 1/3
  assert.equal(twoThirds.isWithinTolerance(2 / 3), true);
  assert.equal(twoThirds.isWithinTolerance(2 / 3 + 0.01), true);
  assert.equal(twoThirds.isWithinTolerance(1 / 3), false);

  // Reject invalid IDs, modes, numerators, denominators, and tolerances
  assert.throws(() => createRatioTarget({ id: "", numerator: 1, denominator: 2 }), TypeError);
  assert.throws(() => createRatioTarget({ id: "  ", numerator: 1, denominator: 2 }), TypeError);
  assert.throws(
    () => createRatioTarget({ id: "bad-mode", numerator: 1, denominator: 2, mode: "segment-to-segment" }),
    RangeError
  );
  assert.throws(() => createRatioTarget({ id: "n0", numerator: 0, denominator: 2 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "nneg", numerator: -1, denominator: 2 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "eq", numerator: 2, denominator: 2 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "gt", numerator: 3, denominator: 2 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "nan", numerator: Number.NaN, denominator: 2 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "tneg", numerator: 1, denominator: 2, tolerance: -0.01 }), RangeError);
  assert.throws(() => createRatioTarget({ id: "t1", numerator: 1, denominator: 2, tolerance: 1 }), RangeError);
  assert.throws(() => half.isWithinTolerance(Number.NaN), TypeError);
});

test("horizontal, vertical, and diagonal string projection and getPointAtRatio", () => {
  // 1. Horizontal string [200, 800] at y = 360 (length 600)
  const horiz = createMonochordString({
    id: "horiz",
    start: { x: 200, y: 360 },
    end: { x: 800, y: 360 },
    targets: [{ id: "t-2-3", numerator: 2, denominator: 3 }]
  });
  assert.equal(horiz.length, 600);
  assert.deepEqual(horiz.direction, { x: 1, y: 0 });
  assert.deepEqual(horiz.normal, { x: 0, y: 1 });

  const hPoint = horiz.getPointAtRatio(2 / 3);
  assertClose(hPoint.x, 600);
  assertClose(hPoint.y, 360);

  const hProj = horiz.projectPoint({ x: 600, y: 385 });
  assertClose(hProj.t, 2 / 3);
  assertClose(hProj.clampedT, 2 / 3);
  assertClose(hProj.distanceAlong, 400);
  assertClose(hProj.perpendicularDistance, 25);
  assertClose(hProj.closestPoint.x, 600);
  assertClose(hProj.closestPoint.y, 360);
  assert.equal(hProj.isOnSegment, true);

  // 2. Vertical string (640, 600) -> (640, 100) going upward (length 500)
  const vert = createMonochordString({
    id: "vert",
    start: { x: 640, y: 600 },
    end: { x: 640, y: 100 }
  });
  assert.equal(vert.length, 500);
  assert.deepEqual(vert.direction, { x: 0, y: -1 });

  const vPoint = vert.getPointAtRatio(0.5);
  assert.deepEqual(vPoint, { x: 640, y: 350 });

  const vProj = vert.projectPoint({ x: 610, y: 475 });
  assertClose(vProj.t, 0.25);
  assertClose(vProj.distanceAlong, 125);
  assertClose(vProj.perpendicularDistance, 30);
  assert.deepEqual(vProj.closestPoint, { x: 640, y: 475 });
  assert.equal(vProj.isOnSegment, true);

  // 3. Diagonal 3-4-5 string (100, 100) -> (400, 500), length 500, direction (0.6, 0.8)
  const diag = createMonochordString({
    id: "diag",
    start: { x: 100, y: 100 },
    end: { x: 400, y: 500 }
  });
  assert.equal(diag.length, 500);
  assertClose(diag.direction.x, 0.6);
  assertClose(diag.direction.y, 0.8);
  assertClose(diag.normal.x, -0.8);
  assertClose(diag.normal.y, 0.6);

  // Point at t = 0.4 is (220, 260); offset by 10 units along normal (-0.8, 0.6) -> (212, 266)
  const dProj = diag.projectPoint({ x: 212, y: 266 });
  assertClose(dProj.t, 0.4);
  assertClose(dProj.clampedT, 0.4);
  assertClose(dProj.distanceAlong, 200);
  assertClose(dProj.perpendicularDistance, 10);
  assertClose(dProj.closestPoint.x, 220);
  assertClose(dProj.closestPoint.y, 260);
  assert.equal(dProj.isOnSegment, true);
});

test("different string lengths and world positions yield invariant normalized ratios", () => {
  const shortString = createMonochordString({
    id: "short",
    start: { x: 50, y: 120 },
    end: { x: 200, y: 120 } // length 150
  });
  const longRotatedString = createMonochordString({
    id: "long-rot",
    start: { x: 900, y: 650 },
    end: { x: 300, y: 250 } // rotated & different length
  });

  const ratios = [0, 1 / 3, 0.5, 2 / 3, 1];
  for (const r of ratios) {
    const pShort = shortString.getPointAtRatio(r);
    const pLong = longRotatedString.getPointAtRatio(r);
    assertClose(shortString.projectPoint(pShort).t, r);
    assertClose(longRotatedString.projectPoint(pLong).t, r);
  }
});

test("points outside string endpoints clamp closestPoint and mark isOnSegment false", () => {
  const str = createMonochordString({
    id: "segment",
    start: { x: 100, y: 200 },
    end: { x: 500, y: 200 }
  });

  const before = str.projectPoint({ x: 0, y: 230 });
  assertClose(before.t, -0.25);
  assert.equal(before.clampedT, 0);
  assertClose(before.distanceAlong, -100);
  assertClose(before.perpendicularDistance, 30);
  assert.deepEqual(before.closestPoint, { x: 100, y: 200 });
  assert.equal(before.isOnSegment, false);

  const after = str.projectPoint({ x: 700, y: 160 });
  assertClose(after.t, 1.5);
  assert.equal(after.clampedT, 1);
  assertClose(after.distanceAlong, 600);
  assertClose(after.perpendicularDistance, 40);
  assert.deepEqual(after.closestPoint, { x: 500, y: 200 });
  assert.equal(after.isOnSegment, false);
});

test("invalid strings, zero-length strings, and invalid getPointAtRatio inputs throw", () => {
  assert.throws(() => createMonochordString(), TypeError);
  assert.throws(() => createMonochordString({ id: "", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }), TypeError);
  assert.throws(() => createMonochordString({ id: "zero", start: { x: 50, y: 50 }, end: { x: 50, y: 50 } }), RangeError);
  assert.throws(
    () => createMonochordString({ id: "nan", start: { x: Number.NaN, y: 0 }, end: { x: 10, y: 0 } }),
    TypeError
  );
  assert.throws(
    () => createMonochordString({ id: "bad-targets", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, targets: "none" }),
    TypeError
  );
  assert.throws(
    () =>
      createMonochordString({
        id: "dup-targets",
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 },
        targets: [
          { id: "dup", numerator: 1, denominator: 2 },
          { id: "dup", numerator: 2, denominator: 3 }
        ]
      }),
    /Duplicate target id/
  );

  const str = createMonochordString({ id: "valid", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
  assert.throws(() => str.getPointAtRatio(-0.01), RangeError);
  assert.throws(() => str.getPointAtRatio(1.01), RangeError);
  assert.throws(() => str.getPointAtRatio(Number.NaN), TypeError);
  assert.throws(() => str.projectPoint(null), TypeError);
});

test("defensive copying prevents external mutation of internal string geometry", () => {
  const startInput = { x: 100, y: 200 };
  const endInput = { x: 400, y: 200 };
  const str = createMonochordString({
    id: "immutable",
    start: startInput,
    end: endInput,
    targets: [{ id: "t1", numerator: 1, denominator: 2 }]
  });

  startInput.x = 9999;
  endInput.y = 9999;

  const s = str.start;
  const e = str.end;
  const d = str.direction;
  const n = str.normal;
  const tList = str.targets;

  s.x = -500;
  e.x = -500;
  d.x = 0;
  n.y = 0;
  tList.pop();

  assert.deepEqual(str.start, { x: 100, y: 200 });
  assert.deepEqual(str.end, { x: 400, y: 200 });
  assert.deepEqual(str.direction, { x: 1, y: 0 });
  assert.deepEqual(str.normal, { x: 0, y: 1 });
  assert.equal(str.targets.length, 1);
});

test("floating-point edge cases for exact rationals, tolerance guard, and endpoint epsilon", () => {
  // Non-power-of-two coordinates where 1/3 isn't exact binary float
  const str = createMonochordString({
    id: "fp",
    start: { x: 123.45, y: 67.89 },
    end: { x: 723.45, y: 467.89 }
  });

  const exactThird = str.getPointAtRatio(1 / 3);
  const projectedThird = str.projectPoint(exactThird);

  const exactGuardTarget = createRatioTarget({
    id: "exact-third",
    numerator: 1,
    denominator: 3,
    tolerance: 0
  });

  // Even with tolerance = 0, FLOAT_EPSILON guard protects 1-ULP rounding on 1/3
  assert.equal(exactGuardTarget.isWithinTolerance(projectedThird.t), true);
  assert.equal(exactGuardTarget.isWithinTolerance(1 / 3 + FLOAT_EPSILON * 0.5), true);
  assert.equal(exactGuardTarget.isWithinTolerance(1 / 3 + 1e-6), false);

  // Endpoint epsilon allows tiny numerical drift (e.g. 1e-12) but rejects real overshoot
  const tinyBeyondEnd = str.getPointAtRatio(1);
  const nearEndProj = str.projectPoint({
    x: tinyBeyondEnd.x + 1e-12,
    y: tinyBeyondEnd.y
  });
  assert.equal(nearEndProj.isOnSegment, true);

  const clearlyBeyondEnd = str.projectPoint({
    x: tinyBeyondEnd.x + 1e-4,
    y: tinyBeyondEnd.y
  });
  assert.equal(clearlyBeyondEnd.isOnSegment, false);
});
