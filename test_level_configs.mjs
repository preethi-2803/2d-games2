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
import { LEVEL_CONFIGS, getLevelConfigForLevel } from "./src/levels/levelConfigs.js";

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
