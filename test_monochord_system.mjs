import test from "node:test";
import assert from "node:assert/strict";

import { BODY_TYPES } from "./src/physics/physicsBody.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createMonochordString } from "./src/entities/monochord.js";
import { createMonochordSystem } from "./src/entities/monochordSystem.js";

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `Expected ${actual} to be within ${epsilon} of ${expected}`
  );
}

test("string registration, duplicate IDs/instances, lookup, removal, and clear", () => {
  const sys = createMonochordSystem();
  assert.equal(sys.getStringCount(), 0);
  assert.deepEqual(sys.getStrings(), []);
  assert.equal(sys.getString("missing"), null);
  assert.equal(sys.hasString("missing"), false);

  const s1 = createMonochordString({
    id: "chord-1",
    start: { x: 100, y: 200 },
    end: { x: 700, y: 200 },
    targets: [{ id: "half", numerator: 1, denominator: 2 }]
  });
  const s2 = createMonochordString({
    id: "chord-2",
    start: { x: 100, y: 400 },
    end: { x: 700, y: 400 }
  });
  const dupId = createMonochordString({
    id: "chord-1",
    start: { x: 0, y: 0 },
    end: { x: 100, y: 0 }
  });

  assert.throws(() => sys.addString(null), TypeError);
  assert.throws(() => sys.addString({ id: "bad" }), TypeError);

  assert.equal(sys.addString(s1), s1);
  assert.equal(sys.addString(s2), s2);
  assert.equal(sys.getStringCount(), 2);
  assert.equal(sys.getString("chord-1"), s1);
  assert.equal(sys.hasString("chord-2"), true);
  assert.equal(sys.hasString(s1), true);
  assert.equal(sys.hasString(dupId), false);

  // Returned array independence
  const list = sys.getStrings();
  list.pop();
  assert.equal(sys.getStringCount(), 2);

  // Reject duplicate instance and duplicate ID
  assert.throws(() => sys.addString(s1), /already registered/);
  assert.throws(() => sys.addString(dupId), /already registered/);

  // Impostor with same ID cannot remove s1
  assert.equal(sys.removeString(dupId), false);
  assert.equal(sys.hasString(s1), true);

  assert.equal(sys.removeString("chord-1"), true);
  assert.equal(sys.removeString("chord-1"), false);
  assert.equal(sys.removeString(s2), true);
  assert.equal(sys.getStringCount(), 0);

  sys.addString(s1);
  sys.clear();
  assert.equal(sys.getStringCount(), 0);
});

test("empty system and targetless strings report allMatched false and isAligned false", () => {
  const emptySys = createMonochordSystem();
  const emptyRes = emptySys.evaluate([]);
  assert.deepEqual(emptyRes, {
    stringCount: 0,
    totalTargets: 0,
    matchedTargets: 0,
    unmatchedTargets: 0,
    allMatched: false,
    strings: []
  });

  const targetlessSys = createMonochordSystem();
  targetlessSys.addString(
    createMonochordString({
      id: "decorative",
      start: { x: 0, y: 100 },
      end: { x: 500, y: 100 },
      targets: []
    })
  );
  const targetlessRes = targetlessSys.evaluate([]);
  assert.equal(targetlessRes.stringCount, 1);
  assert.equal(targetlessRes.totalTargets, 0);
  assert.equal(targetlessRes.allMatched, false);
  assert.equal(targetlessRes.strings[0].isAligned, false);
  assert.deepEqual(targetlessRes.strings[0].unmatchedTargetIds, []);
});

test("circle and AABB contact calculations on horizontal and diagonal strings with offsets and padding", () => {
  const sys = createMonochordSystem();
  // Diagonal 3-4-5 string: (100, 100) -> (600, 766.666...) or (100, 100) -> (400, 500) length 500
  // direction = (0.6, 0.8), normal = (-0.8, 0.6)
  // At t = 0.5, point is (250, 300).
  const diag = createMonochordString({
    id: "diag",
    start: { x: 100, y: 100 },
    end: { x: 400, y: 500 },
    targets: [{ id: "mid", numerator: 1, denominator: 2 }]
  });
  sys.addString(diag);

  // 1. Circle radius 10 with offset (2, 0): center = (250, 300) + (-8, 6) = (242, 306)
  // -> body.position = (240, 306), perpendicularDistance = 10 == radius (contact!)
  const circleTouch = createShard({
    id: "circle-touch",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 240, y: 306 },
    offset: { x: 2, y: 0 }
  });
  let res = sys.evaluate([circleTouch]);
  assert.equal(res.allMatched, true);
  assertClose(res.strings[0].targets[0].perpendicularDistance, 10);

  // Move 1px further perpendicular -> out of contact unless contactPadding >= 1
  const circleMiss = createShard({
    id: "circle-miss",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 250 - 0.8 * 11, y: 300 + 0.6 * 11 }
  });
  assert.equal(sys.evaluate([circleMiss]).allMatched, false);
  assert.equal(sys.evaluate([circleMiss], { contactPadding: 1 }).allMatched, true);

  // 2. AABB 20x10 on diagonal normal (-0.8, 0.6):
  // effectiveRadius = 10 * 0.8 + 5 * 0.6 = 8 + 3 = 11!
  const aabbTouch = createShard({
    id: "aabb-touch",
    shape: { type: SHAPE_TYPES.AABB, width: 20, height: 10 },
    position: { x: 250 - 0.8 * 11, y: 300 + 0.6 * 11 }
  });
  res = sys.evaluate([aabbTouch]);
  assert.equal(res.allMatched, true);
  assertClose(res.strings[0].targets[0].perpendicularDistance, 11);

  const aabbMiss = createShard({
    id: "aabb-miss",
    shape: { type: SHAPE_TYPES.AABB, width: 20, height: 10 },
    position: { x: 250 - 0.8 * 11.5, y: 300 + 0.6 * 11.5 }
  });
  assert.equal(sys.evaluate([aabbMiss]).allMatched, false);
});

test("directional ratio matching and multi-string evaluation (shared intersection shard and partial alignment)", () => {
  const sys = createMonochordSystem();

  // Horizontal string: (100, 300) -> (700, 300), length 600, target 2:3 at x = 500
  const sH = createMonochordString({
    id: "h-string",
    start: { x: 100, y: 300 },
    end: { x: 700, y: 300 },
    targets: [{ id: "h-two-thirds", numerator: 2, denominator: 3 }]
  });
  // Vertical string intersecting at (500, 300): (500, 100) -> (500, 500), length 400, target 1:2 at y = 300
  const sV = createMonochordString({
    id: "v-string",
    start: { x: 500, y: 100 },
    end: { x: 500, y: 500 },
    targets: [{ id: "v-half", numerator: 1, denominator: 2 }]
  });
  sys.addString(sH);
  sys.addString(sV);

  // Shard at mirrored 1/3 on h-string (x = 300, y = 300) must NOT match 2:3
  const mirroredShard = createShard({
    id: "mirrored",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
    position: { x: 300, y: 300 }
  });
  const mirroredRes = sys.evaluate([mirroredShard]);
  assert.equal(mirroredRes.matchedTargets, 0);
  assert.equal(mirroredRes.allMatched, false);
  assert.deepEqual(mirroredRes.strings[0].unmatchedTargetIds, ["h-two-thirds"]);
  assert.deepEqual(mirroredRes.strings[1].unmatchedTargetIds, ["v-half"]);

  // Single shard at intersection (500, 300) legitimately matches one target on EACH string
  const manager = createShardManager();
  manager.addShard(
    createShard({
      id: "cross-shard",
      shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
      position: { x: 500, y: 300 }
    })
  );
  const crossRes = sys.evaluate(manager);
  assert.equal(crossRes.stringCount, 2);
  assert.equal(crossRes.totalTargets, 2);
  assert.equal(crossRes.matchedTargets, 2);
  assert.equal(crossRes.unmatchedTargets, 0);
  assert.equal(crossRes.allMatched, true);
  assert.equal(crossRes.strings[0].targets[0].shardId, "cross-shard");
  assert.equal(crossRes.strings[1].targets[0].shardId, "cross-shard");

  // Move off v-half while staying on h-two-thirds -> partial alignment
  const partialShard = createShard({
    id: "partial",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
    position: { x: 500, y: 305 } // t_H still 2/3, perp_H = 5 <= 15; t_V = 205/400 = 0.5125 (within 0.015!), try y=312 -> t_V=0.53 (outside 0.015)
  });
  partialShard.body.setPosition({ x: 500, y: 312 });
  const partialRes = sys.evaluate([partialShard]);
  assert.equal(partialRes.strings[0].isAligned, true);
  assert.equal(partialRes.strings[1].isAligned, false);
  assert.equal(partialRes.matchedTargets, 1);
  assert.equal(partialRes.unmatchedTargets, 1);
  assert.equal(partialRes.allMatched, false);
  assert.deepEqual(partialRes.strings[1].targets[0], {
    targetId: "v-half",
    numerator: 1,
    denominator: 2,
    targetRatio: 0.5,
    tolerance: 0.015,
    matched: false,
    shardId: null,
    actualRatio: null,
    ratioError: null,
    perpendicularDistance: null
  });
});

test("maximum-cardinality bipartite matching beats greedy assignment and enforces 1-to-1 per string", () => {
  const sys = createMonochordSystem();
  // String [0, 1000]:
  // Target 0: 1/2 = 0.500 (tol 0.020)
  // Target 1: 51/100 = 0.510 (tol 0.010)
  const str = createMonochordString({
    id: "greedy-trap",
    start: { x: 0, y: 100 },
    end: { x: 1000, y: 100 },
    targets: [
      { id: "t0", numerator: 1, denominator: 2, tolerance: 0.02 },
      { id: "t1", numerator: 51, denominator: 100, tolerance: 0.01 }
    ]
  });
  sys.addString(str);

  // Shard A at 0.502: matches t0 (err 0.002) AND t1 (err 0.008).
  // Shard B at 0.485: matches ONLY t0 (err 0.015).
  // Greedy sorted by error picks (t0, A) [0.002], leaving t1 unmatched -> only 1 match!
  // Maximum-cardinality matching must assign (t0 -> B) and (t1 -> A) -> 2 matches!
  const shardA = createShard({
    id: "shard-a",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 502, y: 100 }
  });
  const shardB = createShard({
    id: "shard-b",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 485, y: 100 }
  });

  const bothRes = sys.evaluate([shardA, shardB]);
  assert.equal(bothRes.matchedTargets, 2);
  assert.equal(bothRes.allMatched, true);
  assert.equal(bothRes.strings[0].targets[0].shardId, "shard-b");
  assert.equal(bothRes.strings[0].targets[1].shardId, "shard-a");

  // With only shardA present, 1-to-1 means shardA matches at most ONE target (t0, smallest err 0.002)
  const singleRes = sys.evaluate([shardA]);
  assert.equal(singleRes.matchedTargets, 1);
  assert.equal(singleRes.allMatched, false);
  assert.equal(singleRes.strings[0].targets[0].shardId, "shard-a");
  assert.equal(singleRes.strings[0].targets[1].matched, false);
});

test("deterministic tie-breaking orders by ratioError, perpendicularDistance, and registration order", () => {
  const sys = createMonochordSystem();
  sys.addString(
    createMonochordString({
      id: "tie-str",
      start: { x: 0, y: 100 },
      end: { x: 1000, y: 100 },
      targets: [{ id: "t-half", numerator: 1, denominator: 2, tolerance: 0.02 }]
    })
  );

  // Same ratioError (0.005), closer perpendicularDistance wins
  const farPerp = createShard({
    id: "far-perp",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 505, y: 112 } // perp 12
  });
  const nearPerp = createShard({
    id: "near-perp",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 495, y: 103 } // perp 3
  });
  assert.equal(sys.evaluate([farPerp, nearPerp]).strings[0].targets[0].shardId, "near-perp");

  // Same ratioError AND same perpendicularDistance -> earlier registration order wins
  const firstShard = createShard({
    id: "first-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 495, y: 104 }
  });
  const secondShard = createShard({
    id: "second-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 505, y: 96 }
  });
  assert.equal(sys.evaluate([firstShard, secondShard]).strings[0].targets[0].shardId, "first-shard");
  assert.equal(sys.evaluate([secondShard, firstShard]).strings[0].targets[0].shardId, "second-shard");
});

test("static-shard filtering, invalid/duplicate shard rejection, and read-only evaluation", () => {
  const sys = createMonochordSystem();
  const str = createMonochordString({
    id: "main",
    start: { x: 0, y: 100 },
    end: { x: 600, y: 100 },
    targets: [{ id: "half", numerator: 1, denominator: 2 }]
  });
  sys.addString(str);

  const staticAnchor = createShard({
    id: "static-anchor",
    type: BODY_TYPES.STATIC,
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 15 },
    position: { x: 300, y: 100 }
  });

  // Default includeStatic: true
  assert.equal(sys.evaluate([staticAnchor]).allMatched, true);
  // includeStatic: false filters out static shards
  assert.equal(sys.evaluate([staticAnchor], { includeStatic: false }).allMatched, false);

  // Invalid inputs & options
  assert.throws(() => sys.evaluate(null), TypeError);
  assert.throws(() => sys.evaluate([], null), TypeError);
  assert.throws(() => sys.evaluate([], { contactPadding: -1 }), RangeError);
  assert.throws(() => sys.evaluate([], { includeStatic: "no" }), TypeError);
  assert.throws(() => sys.evaluate([{ id: "" }]), TypeError);
  assert.throws(
    () =>
      sys.evaluate([
        {
          id: "bad-shape",
          body: { isStatic: false, position: { x: 0, y: 0 } },
          offset: { x: 0, y: 0 },
          shape: { type: "polygon" }
        }
      ]),
    RangeError
  );

  // Duplicate shard instance and duplicate shard ID rejected
  const dynA = createShard({
    id: "dup",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 300, y: 100 }
  });
  const dynB = createShard({
    id: "dup",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 10 },
    position: { x: 300, y: 100 }
  });
  assert.throws(() => sys.evaluate([dynA, dynA]), /Duplicate shard instance/);
  assert.throws(() => sys.evaluate([dynA, dynB]), /Duplicate shard id/);

  // Read-only guarantee: shard, string, and manager state remain untouched
  const beforeShardSnap = dynA.getSnapshot();
  const evalOut = sys.evaluate([dynA]);
  assert.equal(evalOut.allMatched, true);
  assert.deepEqual(dynA.getSnapshot(), beforeShardSnap);
  assert.equal(sys.getStringCount(), 1);
});
