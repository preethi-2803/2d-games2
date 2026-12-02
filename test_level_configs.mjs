import test from "node:test";
import assert from "node:assert/strict";

import { TOTAL_LEVELS } from "./src/core/gameState.js";
import { DEFAULT_WORLD_HEIGHT, DEFAULT_WORLD_WIDTH } from "./src/render/viewport.js";
import { getRoseWindowLayoutForLevel } from "./src/levels/roseWindowLayouts.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createMonochordString } from "./src/entities/monochord.js";
import { createMonochordSystem } from "./src/entities/monochordSystem.js";
import {
  CONSTRAINT_TYPES,
  createBoxConstraint,
  createConstraintRegistry,
  createHorizontalConstraint,
  createLineConstraint,
  createVerticalConstraint
} from "./src/physics/constraints.js";
import {
  LEVEL_CONFIGS,
  getLevelConfigForLevel,
  validateLevelCouplings
} from "./src/levels/levelConfigs.js";

function buildConstraint(descriptor) {
  switch (descriptor.type) {
    case CONSTRAINT_TYPES.LINE:
      return createLineConstraint(descriptor);
    case CONSTRAINT_TYPES.BOX:
      return createBoxConstraint(descriptor);
    case "horizontal":
      return createHorizontalConstraint(descriptor);
    case "vertical":
      return createVerticalConstraint(descriptor);
    default:
      throw new RangeError(`Unexpected constraint type: ${String(descriptor.type)}`);
  }
}

function pointMatchesSegmentEndpoints(str, channel) {
  const sameOrder =
    str.start.x === channel.start.x &&
    str.start.y === channel.start.y &&
    str.end.x === channel.end.x &&
    str.end.y === channel.end.y;
  const reversedOrder =
    str.start.x === channel.end.x &&
    str.start.y === channel.end.y &&
    str.end.x === channel.start.x &&
    str.end.y === channel.start.y;
  return sameOrder || reversedOrder;
}

test("exactly seven level configs exist with matching levels, names, and required structure", () => {
  assert.equal(Array.isArray(LEVEL_CONFIGS), true);
  assert.equal(LEVEL_CONFIGS.length, TOTAL_LEVELS);

  const seenNames = new Set();
  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const config = getLevelConfigForLevel(level);
    assert.deepEqual(config, LEVEL_CONFIGS[level - 1]);
    assert.equal(config.level, level);
    assert.equal(typeof config.name, "string");
    assert.ok(config.name.trim().length > 0);
    assert.equal(seenNames.has(config.name), false);
    seenNames.add(config.name);

    assert.ok(Array.isArray(config.strings) && config.strings.length >= 1);
    assert.ok(Array.isArray(config.shards) && config.shards.length >= 1);
    assert.equal(typeof config.evaluation.contactPadding, "number");
    assert.ok(config.evaluation.contactPadding >= 0);
    assert.equal(typeof config.evaluation.includeStatic, "boolean");
  }
});

test("invalid level arguments throw consistent TypeError and RangeError matching layout lookup", () => {
  const invalidCases = [
    [0, RangeError],
    [8, RangeError],
    [-1, RangeError],
    [2.5, RangeError],
    [Number.NaN, TypeError],
    [Number.POSITIVE_INFINITY, TypeError],
    ["1", TypeError],
    [null, TypeError],
    [undefined, TypeError]
  ];

  for (const [value, ErrorType] of invalidCases) {
    assert.throws(() => getLevelConfigForLevel(value), ErrorType);
    assert.throws(() => getRoseWindowLayoutForLevel(value), ErrorType);
  }
});

test("returned configs are defensively copied against nested mutations", () => {
  const copyA = getLevelConfigForLevel(5);
  copyA.name = "Mutated";
  copyA.strings[0].start.x = -999;
  copyA.strings[0].targets[0].numerator = 99;
  copyA.strings[0].targets.push({ id: "extra", numerator: 1, denominator: 2 });
  copyA.shards[0].position.y = -500;
  copyA.shards[0].shape.radius = 999;
  copyA.shards[0].visual.fillColor = "red";
  copyA.shards[0].constraint.minX = -999;
  copyA.shards[2].constraint.origin.x = -999;
  copyA.shards[2].constraint.axis.y = 999;
  copyA.evaluation.contactPadding = 999;
  copyA.evaluation.includeStatic = true;

  const copyB = getLevelConfigForLevel(5);
  assert.notEqual(copyB.name, "Mutated");
  assert.equal(copyB.strings[0].start.x, 370);
  assert.equal(copyB.strings[0].targets[0].numerator, 1);
  assert.equal(copyB.strings[0].targets.length, 2);
  assert.equal(copyB.shards[0].position.y, 360);
  assert.equal(copyB.shards[0].shape.radius, 15);
  assert.notEqual(copyB.shards[0].visual.fillColor, "red");
  assert.equal(copyB.shards[0].constraint.minX, 385);
  assert.equal(copyB.shards[2].constraint.origin.x, 510);
  assert.equal(copyB.shards[2].constraint.axis.y, -450);
  assert.equal(copyB.evaluation.contactPadding, 2);
  assert.equal(copyB.evaluation.includeStatic, false);
  assert.deepEqual(copyB, LEVEL_CONFIGS[4]);
});

test("levels follow progressive gameplay design and stay within 1280x720 bounds and channel alignments", () => {
  const targetCounts = [];

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const config = getLevelConfigForLevel(level);
    const layout = getRoseWindowLayoutForLevel(level);
    const lineChannels = layout.channels.filter((ch) => ch.kind === "line");

    let totalTargets = 0;
    for (const str of config.strings) {
      assert.ok(str.start.x >= 0 && str.start.x <= DEFAULT_WORLD_WIDTH);
      assert.ok(str.end.x >= 0 && str.end.x <= DEFAULT_WORLD_WIDTH);
      assert.ok(str.start.y >= 0 && str.start.y <= DEFAULT_WORLD_HEIGHT);
      assert.ok(str.end.y >= 0 && str.end.y <= DEFAULT_WORLD_HEIGHT);
      assert.ok(
        lineChannels.some((ch) => pointMatchesSegmentEndpoints(str, ch)),
        `Level ${level} string "${str.id}" should align with a rose-window line channel`
      );
      for (const target of str.targets) {
        assert.ok(target.numerator > 0 && target.numerator < target.denominator);
        totalTargets += 1;
      }
    }
    targetCounts.push(totalTargets);

    for (const shard of config.shards) {
      const halfX = shard.shape.type === "circle" ? shard.shape.radius : shard.shape.width * 0.5;
      const halfY = shard.shape.type === "circle" ? shard.shape.radius : shard.shape.height * 0.5;
      const cx = shard.position.x + shard.offset.x;
      const cy = shard.position.y + shard.offset.y;
      assert.ok(cx - halfX >= 0 && cx + halfX <= DEFAULT_WORLD_WIDTH);
      assert.ok(cy - halfY >= 0 && cy + halfY <= DEFAULT_WORLD_HEIGHT);
    }
  }

  // L1: 1 shard, 1 target of 1:2
  const l1 = getLevelConfigForLevel(1);
  assert.equal(l1.shards.length, 1);
  assert.equal(targetCounts[0], 1);
  assert.equal(l1.strings[0].targets[0].numerator, 1);
  assert.equal(l1.strings[0].targets[0].denominator, 2);

  // L2: 2 shards, 2 simultaneous targets
  const l2 = getLevelConfigForLevel(2);
  assert.equal(l2.shards.length, 2);
  assert.equal(targetCounts[1], 2);

  // L3: one 1:3 target
  const l3 = getLevelConfigForLevel(3);
  assert.equal(targetCounts[2], 1);
  assert.equal(l3.strings[0].targets[0].numerator, 1);
  assert.equal(l3.strings[0].targets[0].denominator, 3);

  // L4-L7 progressively increase strings/targets up to final 4-string challenge
  assert.ok(getLevelConfigForLevel(4).strings.length >= 3);
  assert.ok(targetCounts[3] >= 3);
  assert.ok(targetCounts[4] > targetCounts[3]);
  assert.ok(targetCounts[5] > targetCounts[4]);
  assert.ok(getLevelConfigForLevel(7).strings.length >= 4);
  assert.ok(targetCounts[6] >= targetCounts[5]);
});

test("all seven configs instantiate cleanly with createShard, createMonochordString, and evaluate solve states", () => {
  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const config = getLevelConfigForLevel(level);
    const physicsWorld = createPhysicsWorld();
    const shardManager = createShardManager({ physicsWorld });
    const monochordSystem = createMonochordSystem();

    for (const strConfig of config.strings) {
      monochordSystem.addString(createMonochordString(strConfig));
    }
    for (const shardConfig of config.shards) {
      shardManager.addShard(createShard(shardConfig));
    }

    // Starting state must not already be solved
    const initialEval = monochordSystem.evaluate(shardManager, config.evaluation);
    assert.equal(initialEval.allMatched, false, `Level ${level} should not start solved`);

    // Move dynamic shards onto each target ratio point and verify level is solvable
    const dynamicShards = shardManager.getShards().filter((shard) => !shard.body.isStatic);
    const targetPoints = [];
    for (const str of monochordSystem.getStrings()) {
      for (const target of str.targets) {
        targetPoints.push(str.getPointAtRatio(target.targetRatio));
      }
    }

    assert.ok(
      dynamicShards.length >= targetPoints.length,
      `Level ${level} needs enough dynamic shards to solve all targets`
    );

    for (let i = 0; i < targetPoints.length; i += 1) {
      dynamicShards[i].body.setPosition(targetPoints[i]);
    }

    const solvedEval = monochordSystem.evaluate(shardManager, config.evaluation);
    assert.equal(solvedEval.allMatched, true, `Level ${level} should be solvable at target points`);
  }
});

test("all dynamic shards define valid channel-aligned constraints while static shards remain unconstrained", () => {
  const seenTypes = new Set();

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const config = getLevelConfigForLevel(level);
    const layout = getRoseWindowLayoutForLevel(level);
    const physicsWorld = createPhysicsWorld();
    const shardManager = createShardManager({ physicsWorld });
    const constraintRegistry = createConstraintRegistry();
    const monochordSystem = createMonochordSystem();

    for (const strConfig of config.strings) {
      monochordSystem.addString(createMonochordString(strConfig));
    }

    const dynamicShards = [];
    for (const shardConfig of config.shards) {
      const shard = createShard(shardConfig);
      shardManager.addShard(shard);

      if (shardConfig.isStatic) {
        assert.equal(
          shardConfig.constraint,
          undefined,
          `Static shard "${shardConfig.id}" must not define a movement constraint`
        );
        continue;
      }

      assert.ok(
        shardConfig.constraint && typeof shardConfig.constraint === "object",
        `Dynamic shard "${shardConfig.id}" must define a movement constraint`
      );
      seenTypes.add(shardConfig.constraint.type);

      const built = buildConstraint(shardConfig.constraint);
      constraintRegistry.bindBody(shard.body, built);
      assert.equal(constraintRegistry.hasBody(shard.body), true);
      dynamicShards.push({ shard, shardConfig, built });
    }

    // Verify constrained region allows movement, stays inside 1280x720 with shard dimensions,
    // and aligns within the rose-window channel envelope.
    const halfSize = (shape) =>
      shape.type === "circle"
        ? { hx: shape.radius, hy: shape.radius }
        : { hx: shape.width * 0.5, hy: shape.height * 0.5 };

    for (const { shard, shardConfig, built } of dynamicShards) {
      const { hx, hy } = halfSize(shardConfig.shape);

      if (built.type === CONSTRAINT_TYPES.LINE) {
        const minPoint = {
          x: built.origin.x + built.axis.x * built.minExtent,
          y: built.origin.y + built.axis.y * built.minExtent
        };
        const maxPoint = {
          x: built.origin.x + built.axis.x * built.maxExtent,
          y: built.origin.y + built.axis.y * built.maxExtent
        };
        assert.ok(built.maxExtent > built.minExtent);

        // Verify starting position lies cleanly within allowed extent interval
        const relStartX = shardConfig.position.x - built.origin.x;
        const relStartY = shardConfig.position.y - built.origin.y;
        const startExtent = relStartX * built.axis.x + relStartY * built.axis.y;
        assert.ok(startExtent >= built.minExtent && startExtent <= built.maxExtent);

        shard.body.setPosition({
          x: built.origin.x + built.axis.x * (built.minExtent - 500),
          y: built.origin.y + built.axis.y * (built.minExtent - 500)
        });
        constraintRegistry.applyAll();
        assert.ok(Math.hypot(shard.body.position.x - minPoint.x, shard.body.position.y - minPoint.y) < 1e-6);

        shard.body.setPosition({
          x: built.origin.x + built.axis.x * (built.maxExtent + 500),
          y: built.origin.y + built.axis.y * (built.maxExtent + 500)
        });
        constraintRegistry.applyAll();
        assert.ok(Math.hypot(shard.body.position.x - maxPoint.x, shard.body.position.y - maxPoint.y) < 1e-6);

        const midPoint = {
          x: (minPoint.x + maxPoint.x) * 0.5,
          y: (minPoint.y + maxPoint.y) * 0.5
        };
        shard.body.setPosition(midPoint);
        const midResult = constraintRegistry.applyAll();
        assert.ok(midResult.bodyCount >= 1);
        assert.ok(Math.hypot(shard.body.position.x - midPoint.x, shard.body.position.y - midPoint.y) < 1e-6);

        for (const p of [minPoint, maxPoint]) {
          assert.ok(p.x - hx >= 0 && p.x + hx <= DEFAULT_WORLD_WIDTH);
          assert.ok(p.y - hy >= 0 && p.y + hy <= DEFAULT_WORLD_HEIGHT);
          const onMatchingChannel = layout.channels.some((ch) => {
            if (ch.kind !== "line") {
              return false;
            }
            const dx = ch.end.x - ch.start.x;
            const dy = ch.end.y - ch.start.y;
            const lenSq = dx * dx + dy * dy;
            const t = ((p.x - ch.start.x) * dx + (p.y - ch.start.y) * dy) / lenSq;
            const projX = ch.start.x + t * dx;
            const projY = ch.start.y + t * dy;
            return t >= -1e-6 && t <= 1 + 1e-6 && Math.hypot(p.x - projX, p.y - projY) <= 1e-6;
          });
          assert.equal(onMatchingChannel, true, `Constraint endpoints for "${shardConfig.id}" align with a line channel`);
        }
      } else if (built.type === CONSTRAINT_TYPES.BOX) {
        assert.ok(built.maxX > built.minX && built.maxY > built.minY);
        assert.ok(built.minX - hx >= 0 && built.maxX + hx <= DEFAULT_WORLD_WIDTH);
        assert.ok(built.minY - hy >= 0 && built.maxY + hy <= DEFAULT_WORLD_HEIGHT);

        shard.body.setPosition({ x: built.minX - 200, y: built.minY - 200 });
        constraintRegistry.applyAll();
        assert.deepEqual(shard.body.position, { x: built.minX, y: built.minY });

        shard.body.setPosition({ x: built.maxX + 200, y: built.maxY + 200 });
        constraintRegistry.applyAll();
        assert.deepEqual(shard.body.position, { x: built.maxX, y: built.maxY });
      }
    }

    // Verify all ratio targets remain reachable under constraint enforcement
    const targetPoints = [];
    for (const str of monochordSystem.getStrings()) {
      for (const target of str.targets) {
        targetPoints.push(str.getPointAtRatio(target.targetRatio));
      }
    }
    for (let i = 0; i < targetPoints.length; i += 1) {
      dynamicShards[i].shard.body.setPosition(targetPoints[i]);
    }
    constraintRegistry.applyAll();
    const solvedUnderConstraints = monochordSystem.evaluate(shardManager, config.evaluation);
    assert.equal(
      solvedUnderConstraints.allMatched,
      true,
      `Level ${level} must remain solvable after constraintRegistry.applyAll()`
    );
  }

  assert.equal(seenTypes.has("horizontal"), true);
  assert.equal(seenTypes.has("vertical"), true);
  assert.equal(seenTypes.has("line"), true);
  assert.equal(seenTypes.has("box"), true);
});

test("all seven levels define exact expected coupling graphs and immutable defensive copies", () => {
  const expectedByLevel = {
    1: [],
    2: [],
    3: [],
    4: [
      { fromStringId: "l4-string-west", toStringId: "l4-string-north-branch", factor: 0.35, bidirectional: true },
      { fromStringId: "l4-string-west", toStringId: "l4-string-south-branch", factor: 0.35, bidirectional: true }
    ],
    5: [
      { fromStringId: "l5-string-horizontal", toStringId: "l5-string-ascending", factor: 0.32, bidirectional: true },
      { fromStringId: "l5-string-horizontal", toStringId: "l5-string-descending", factor: 0.32, bidirectional: true },
      { fromStringId: "l5-string-ascending", toStringId: "l5-string-descending", factor: 0.32, bidirectional: true }
    ],
    6: [
      { fromStringId: "l6-string-reversed", toStringId: "l6-string-vertical", factor: 0.38, bidirectional: true },
      { fromStringId: "l6-string-vertical", toStringId: "l6-string-baseline", factor: 0.38, bidirectional: true }
    ],
    7: [
      { fromStringId: "l7-string-horizontal", toStringId: "l7-string-vertical", factor: 0.2, bidirectional: true },
      { fromStringId: "l7-string-horizontal", toStringId: "l7-string-diag-nw-se", factor: 0.2, bidirectional: true },
      { fromStringId: "l7-string-horizontal", toStringId: "l7-string-diag-sw-ne", factor: 0.2, bidirectional: true },
      { fromStringId: "l7-string-vertical", toStringId: "l7-string-diag-nw-se", factor: 0.2, bidirectional: true },
      { fromStringId: "l7-string-vertical", toStringId: "l7-string-diag-sw-ne", factor: 0.2, bidirectional: true },
      { fromStringId: "l7-string-diag-nw-se", toStringId: "l7-string-diag-sw-ne", factor: 0.2, bidirectional: true }
    ]
  };

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const internal = LEVEL_CONFIGS[level - 1];
    assert.equal(Object.isFrozen(internal.couplings), true);
    for (const c of internal.couplings) {
      assert.equal(Object.isFrozen(c), true);
    }

    const config = getLevelConfigForLevel(level);
    assert.deepEqual(config.couplings, expectedByLevel[level]);

    const stringIds = new Set(config.strings.map((s) => s.id));
    for (const c of config.couplings) {
      assert.equal(stringIds.has(c.fromStringId), true);
      assert.equal(stringIds.has(c.toStringId), true);
    }
  }

  // Defensive cloning against external mutation of couplings
  const copyA = getLevelConfigForLevel(5);
  copyA.couplings[0].factor = 0.99;
  copyA.couplings[0].bidirectional = false;
  copyA.couplings.push({
    fromStringId: "l5-string-descending",
    toStringId: "l5-string-horizontal",
    factor: 0.5,
    bidirectional: true
  });

  const copyB = getLevelConfigForLevel(5);
  assert.deepEqual(copyB.couplings, expectedByLevel[5]);
});

test("validateLevelCouplings rejects invalid IDs, self-connections, duplicates, and invalid factors/directions", () => {
  const sampleStrings = [{ id: "a" }, { id: "b" }, { id: "c" }];

  // Invalid container/entry types
  assert.throws(() => validateLevelCouplings("bad", sampleStrings), TypeError);
  assert.throws(() => validateLevelCouplings([null], sampleStrings), TypeError);

  // Unknown string IDs / cross-level string IDs
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "unknown", toStringId: "b", factor: 0.3, bidirectional: true }],
        sampleStrings
      ),
    RangeError
  );
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "l4-string-west", factor: 0.3, bidirectional: true }],
        sampleStrings
      ),
    RangeError
  );

  // Self-connection
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "a", factor: 0.3, bidirectional: true }],
        sampleStrings
      ),
    RangeError
  );

  // Exact duplicate and reversed duplicate of bidirectional pair
  assert.throws(
    () =>
      validateLevelCouplings(
        [
          { fromStringId: "a", toStringId: "b", factor: 0.3, bidirectional: true },
          { fromStringId: "a", toStringId: "b", factor: 0.3, bidirectional: true }
        ],
        sampleStrings
      ),
    Error
  );
  assert.throws(
    () =>
      validateLevelCouplings(
        [
          { fromStringId: "a", toStringId: "b", factor: 0.3, bidirectional: true },
          { fromStringId: "b", toStringId: "a", factor: 0.3, bidirectional: true }
        ],
        sampleStrings
      ),
    Error
  );

  // Out-of-range and non-finite factors
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "b", factor: -0.01, bidirectional: true }],
        sampleStrings
      ),
    RangeError
  );
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "b", factor: 1.01, bidirectional: true }],
        sampleStrings
      ),
    RangeError
  );
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "b", factor: Number.NaN, bidirectional: true }],
        sampleStrings
      ),
    TypeError
  );
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "b", factor: "0.3", bidirectional: true }],
        sampleStrings
      ),
    TypeError
  );

  // Invalid directionality value
  assert.throws(
    () =>
      validateLevelCouplings(
        [{ fromStringId: "a", toStringId: "b", factor: 0.3, bidirectional: "yes" }],
        sampleStrings
      ),
    TypeError
  );
});

test("levels 1-3 have disabled tides while levels 4-7 have exact normalized tide configs and defensive clones", () => {
  for (let level = 1; level <= 3; level += 1) {
    const cfg = getLevelConfigForLevel(level);
    assert.equal(cfg.tide.enabled, false);
    assert.equal(cfg.tide.strength, 0);
  }

  const expected = [
    { level: 4, strength: 130, periodSeconds: 16, slackSeconds: 2, warningSeconds: 2, axis: { x: 1, y: 0 } },
    { level: 5, strength: 170, periodSeconds: 14, slackSeconds: 1.8, warningSeconds: 2, axis: { x: 0.866, y: 0.5 } },
    { level: 6, strength: 210, periodSeconds: 12, slackSeconds: 1.6, warningSeconds: 2, axis: { x: -0.78, y: 0.62 } },
    { level: 7, strength: 240, periodSeconds: 11, slackSeconds: 1.5, warningSeconds: 2, axis: { x: 0.707, y: 0.707 } }
  ];

  for (const item of expected) {
    const cfg = getLevelConfigForLevel(item.level);
    assert.equal(cfg.tide.enabled, true);
    assert.equal(cfg.tide.strength, item.strength);
    assert.equal(cfg.tide.periodSeconds, item.periodSeconds);
    assert.equal(cfg.tide.slackSeconds, item.slackSeconds);
    assert.equal(cfg.tide.warningSeconds, item.warningSeconds);
    const mag = Math.hypot(item.axis.x, item.axis.y);
    assert.ok(Math.abs(cfg.tide.axis.x - item.axis.x / mag) < 1e-6);
    assert.ok(Math.abs(cfg.tide.axis.y - item.axis.y / mag) < 1e-6);

    cfg.tide.strength = 9999;
    cfg.tide.axis.x = 0;
    assert.equal(getLevelConfigForLevel(item.level).tide.strength, item.strength);
  }
});
