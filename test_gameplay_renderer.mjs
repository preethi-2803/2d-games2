import test from "node:test";
import assert from "node:assert/strict";

import { TOTAL_LEVELS } from "./src/core/gameState.js";
import { getLevelConfigForLevel } from "./src/levels/levelConfigs.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createMonochordString } from "./src/entities/monochord.js";
import { createMonochordSystem } from "./src/entities/monochordSystem.js";
import { createViewport } from "./src/render/viewport.js";
import { createGameplayRenderer } from "./src/render/gameplayRenderer.js";

function createSpyContext() {
  const ops = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    setTransform(...args) {
      ops.push({ op: "setTransform", args });
    },
    save() {
      ops.push({ op: "save" });
    },
    restore() {
      ops.push({ op: "restore" });
    },
    beginPath() {
      ops.push({ op: "beginPath" });
    },
    arc(...args) {
      ops.push({ op: "arc", args });
    },
    moveTo(...args) {
      ops.push({ op: "moveTo", args });
    },
    lineTo(...args) {
      ops.push({ op: "lineTo", args });
    },
    roundRect(...args) {
      ops.push({ op: "roundRect", args });
    },
    rect(...args) {
      ops.push({ op: "rect", args });
    },
    closePath() {
      ops.push({ op: "closePath" });
    },
    fill() {
      ops.push({ op: "fill", fillStyle: ctx.fillStyle, globalAlpha: ctx.globalAlpha });
    },
    stroke() {
      ops.push({
        op: "stroke",
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth
      });
    },
    fillText(...args) {
      ops.push({ op: "fillText", args, fillStyle: ctx.fillStyle });
    }
  };
  return { ctx, ops };
}

test("gameplayRenderer validates inputs and skips world transform when nothing is registered", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();
  const { ctx, ops } = createSpyContext();

  assert.throws(() => renderer.render(null, viewport), TypeError);
  assert.throws(() => renderer.render({}, viewport), TypeError);
  assert.throws(() => renderer.render(ctx, null), TypeError);

  renderer.render(ctx, viewport, {});
  assert.equal(ops.length, 0);
});

test("renders all seven levels' circle/AABB shards, strings, and exact ratio targets without mutating state", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    renderer.clearCache();
    const config = getLevelConfigForLevel(level);
    const physicsWorld = createPhysicsWorld();
    const shardManager = createShardManager({ physicsWorld });
    const monochordSystem = createMonochordSystem();

    for (const s of config.strings) {
      monochordSystem.addString(createMonochordString(s));
    }
    for (const sh of config.shards) {
      shardManager.addShard(createShard(sh));
    }

    const beforePositions = shardManager.getShards().map((s) => s.body.position);
    const { ctx, ops } = createSpyContext();
    renderer.render(ctx, viewport, { shardManager, monochordSystem });

    const transforms = ops.filter((o) => o.op === "setTransform").map((o) => o.args);
    assert.equal(transforms.length, 2);
    assert.deepEqual(transforms[0], [1, 0, 0, 1, 0, 0]);
    assert.deepEqual(transforms[1], [1, 0, 0, 1, 0, 0]);

    // Every string segment and exact target ratio point must appear in draw calls
    for (const str of monochordSystem.getStrings()) {
      const hasStringLine = ops.some(
        (op, idx) =>
          op.op === "moveTo" &&
          op.args[0] === str.start.x &&
          op.args[1] === str.start.y &&
          ops[idx + 1]?.op === "lineTo" &&
          ops[idx + 1].args[0] === str.end.x &&
          ops[idx + 1].args[1] === str.end.y
      );
      assert.equal(hasStringLine, true, `Level ${level} string "${str.id}" should draw`);

      for (const target of str.targets) {
        const pt = str.getPointAtRatio(target.targetRatio);
        const hasTargetCircle = ops.some(
          (op) =>
            op.op === "arc" &&
            Math.abs(op.args[0] - pt.x) < 1e-6 &&
            Math.abs(op.args[1] - pt.y) < 1e-6
        );
        const hasRatioLabel = ops.some(
          (op) => op.op === "fillText" && op.args[0] === `${target.numerator}:${target.denominator}`
        );
        assert.equal(hasTargetCircle, true, `Target "${target.id}" should draw at getPointAtRatio()`);
        assert.equal(hasRatioLabel, true, `Target "${target.id}" should draw ratio label`);
      }
    }

    // Every circle and AABB shard must render at its world center
    for (const shard of shardManager.getShards()) {
      const cx = shard.body.position.x + shard.offset.x;
      const cy = shard.body.position.y + shard.offset.y;
      if (shard.shape.type === "circle") {
        const hasCircle = ops.some(
          (op) =>
            op.op === "arc" &&
            Math.abs(op.args[0] - cx) < 1e-6 &&
            Math.abs(op.args[1] - cy) < 1e-6 &&
            op.args[2] === shard.shape.radius
        );
        assert.equal(hasCircle, true, `Circle shard "${shard.id}" should draw at center`);
      } else {
        const x = cx - shard.shape.width * 0.5;
        const y = cy - shard.shape.height * 0.5;
        const hasBox = ops.some(
          (op) =>
            op.op === "roundRect" &&
            Math.abs(op.args[0] - x) < 1e-6 &&
            Math.abs(op.args[1] - y) < 1e-6 &&
            op.args[2] === shard.shape.width &&
            op.args[3] === shard.shape.height
        );
        assert.equal(hasBox, true, `AABB shard "${shard.id}" should draw at centered bounds`);
      }
    }

    // Read-only invariant
    const afterPositions = shardManager.getShards().map((s) => s.body.position);
    assert.deepEqual(afterPositions, beforePositions);
  }
});

test("visually distinguishes matched vs unmatched targets, caches string geometry, and supports offset/resize/DPR", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();
  const shardManager = createShardManager();
  const monochordSystem = createMonochordSystem();

  let getPointCalls = 0;
  const rawString = createMonochordString({
    id: "str-test",
    start: { x: 200, y: 360 },
    end: { x: 1000, y: 360 },
    targets: [{ id: "t-half", numerator: 1, denominator: 2 }]
  });
  const trackedString = {
    get id() {
      return rawString.id;
    },
    get start() {
      return rawString.start;
    },
    get end() {
      return rawString.end;
    },
    get length() {
      return rawString.length;
    },
    get direction() {
      return rawString.direction;
    },
    get normal() {
      return rawString.normal;
    },
    get tolerance() {
      return rawString.tolerance;
    },
    get targets() {
      return rawString.targets;
    },
    projectPoint: rawString.projectPoint,
    getPointAtRatio(t) {
      getPointCalls += 1;
      return rawString.getPointAtRatio(t);
    }
  };
  monochordSystem.addString(trackedString);

  // Circle shard with non-zero offset & active dragging state
  const offsetShard = createShard({
    id: "offset-shard",
    shape: { type: "circle", radius: 16 },
    position: { x: 300, y: 300 },
    offset: { x: 20, y: 10 }
  });
  offsetShard.setDragging(true, { x: 0, y: 0 });
  shardManager.addShard(offsetShard);

  // Frame 1: unmatched target + cached getPointAtRatio build
  const unmatchedSpy = createSpyContext();
  const evaluationState = { matchedTargetIds: new Set() };
  renderer.render(unmatchedSpy.ctx, viewport, { shardManager, monochordSystem, evaluationState });
  assert.equal(getPointCalls, 1);

  const hasHaloUnmatched = unmatchedSpy.ops.some(
    (op) => op.op === "arc" && op.args[0] === 600 && op.args[1] === 360 && op.args[2] === 10
  );
  assert.equal(hasHaloUnmatched, false);

  // Non-zero offset center (320, 310) + dragging highlight arc (radius 16 + 5 = 21)
  assert.equal(
    unmatchedSpy.ops.some(
      (op) => op.op === "arc" && op.args[0] === 320 && op.args[1] === 310 && op.args[2] === 21
    ),
    true
  );

  // Frame 2: matched target at resized DPR=2 viewport -> reuses cached string geometry
  viewport.resize(960, 540, 2);
  evaluationState.matchedTargetIds.add("t-half");
  const matchedSpy = createSpyContext();
  renderer.render(matchedSpy.ctx, viewport, { shardManager, monochordSystem, evaluationState });
  assert.equal(getPointCalls, 1);

  const hasHaloMatched = matchedSpy.ops.some(
    (op) => op.op === "arc" && op.args[0] === 600 && op.args[1] === 360 && op.args[2] === 10
  );
  const matchedFillOps = matchedSpy.ops.filter(
    (op) => op.op === "fill" && op.fillStyle === "#7be0be"
  );
  assert.equal(hasHaloMatched, true);
  assert.ok(matchedFillOps.length >= 1);

  const dprTransforms = matchedSpy.ops.filter((o) => o.op === "setTransform").map((o) => o.args);
  assert.deepEqual(dprTransforms[0], [1.5, 0, 0, 1.5, 0, 0]);
  assert.deepEqual(dprTransforms[1], [2, 0, 0, 2, 0, 0]);
});
