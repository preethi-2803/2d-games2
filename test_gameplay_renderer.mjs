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

test("gameplayRenderer renders displaced standing-wave samples and falls back when idle or omitted", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();

  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });
  const monochordSystem = createMonochordSystem();
  monochordSystem.addString(
    createMonochordString({
      id: "wave_str",
      start: { x: 200, y: 360 },
      end: { x: 1000, y: 360 },
      targets: [{ id: "t1", numerator: 1, denominator: 2, tolerance: 0.03 }]
    })
  );

  const activeResonance = {
    soundboard: {
      stringCount: 1,
      totalEnergy: 0.3,
      averageAmplitude: 0.5,
      peakAmplitude: 0.5,
      resonance: 0.4,
      dissonance: 0,
      matchedStringCount: 0,
      alignedStringCount: 0,
      isResonant: false
    },
    strings: [
      {
        id: "wave_str",
        amplitude: 0.5,
        phase: 0.2,
        excitationT: 0.5,
        decayRate: 0.85,
        resonance: 0.4,
        dissonance: 0,
        regime: "neutral",
        contactCount: 0,
        matchedCount: 0,
        totalTargets: 1,
        isAligned: false,
        standingWave: {
          nodes: 2,
          samples: [
            { t: 0, x: 200, y: 360, displacement: 0 },
            { t: 0.25, x: 400, y: 348, displacement: -12 },
            { t: 0.5, x: 600, y: 360, displacement: 0 },
            { t: 0.75, x: 800, y: 372, displacement: 12 },
            { t: 1, x: 1000, y: 360, displacement: 0 }
          ]
        }
      }
    ]
  };

  const { ctx: activeCtx, ops: activeOps } = createSpyContext();
  renderer.render(activeCtx, viewport, {
    shardManager,
    monochordSystem,
    resonanceState: activeResonance
  });

  const lineTos = activeOps.filter((op) => op.op === "lineTo").map((op) => op.args);
  assert.ok(lineTos.some(([x, y]) => x === 400 && y === 348));
  assert.ok(lineTos.some(([x, y]) => x === 800 && y === 372));
  assert.ok(lineTos.some(([x, y]) => x === 1000 && y === 360));
  assert.ok(activeOps.some((op) => op.op === "moveTo" && op.args[0] === 200 && op.args[1] === 360));

  const idleResonance = {
    ...activeResonance,
    soundboard: { ...activeResonance.soundboard, totalEnergy: 0, resonance: 0 },
    strings: [
      {
        ...activeResonance.strings[0],
        amplitude: 0,
        standingWave: {
          nodes: 2,
          samples: [
            { t: 0, x: 200, y: 360, displacement: 0 },
            { t: 0.5, x: 600, y: 340, displacement: -20 },
            { t: 1, x: 1000, y: 360, displacement: 0 }
          ]
        }
      }
    ]
  };

  const { ctx: idleCtx, ops: idleOps } = createSpyContext();
  renderer.render(idleCtx, viewport, {
    shardManager,
    monochordSystem,
    resonanceState: idleResonance
  });

  const idleLineTos = idleOps.filter((op) => op.op === "lineTo").map((op) => op.args);
  assert.equal(idleLineTos.some(([x, y]) => x === 600 && y === 340), false);
  assert.ok(idleLineTos.some(([x, y]) => x === 1000 && y === 360));

  const { ctx: omittedCtx, ops: omittedOps } = createSpyContext();
  renderer.render(omittedCtx, viewport, { shardManager, monochordSystem });
  const omittedLineTos = omittedOps.filter((op) => op.op === "lineTo").map((op) => op.args);
  assert.ok(omittedLineTos.some(([x, y]) => x === 1000 && y === 360));
});

test("gameplayRenderer distinguishes matched vs dissonant strings and scales halo with amplitude", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();

  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });
  const monochordSystem = createMonochordSystem();
  monochordSystem.addString(
    createMonochordString({
      id: "matched_str",
      start: { x: 200, y: 260 },
      end: { x: 1000, y: 260 },
      targets: [{ id: "t1", numerator: 1, denominator: 2, tolerance: 0.03 }]
    })
  );
  monochordSystem.addString(
    createMonochordString({
      id: "dissonant_str",
      start: { x: 200, y: 460 },
      end: { x: 1000, y: 460 },
      targets: [{ id: "t1", numerator: 1, denominator: 2, tolerance: 0.03 }]
    })
  );

  const resonanceState = {
    soundboard: {
      stringCount: 2,
      totalEnergy: 0.5,
      averageAmplitude: 0.5,
      peakAmplitude: 0.8,
      resonance: 0.5,
      dissonance: 0.4,
      matchedStringCount: 1,
      alignedStringCount: 1,
      isResonant: false
    },
    strings: [
      {
        id: "matched_str",
        amplitude: 0.8,
        resonance: 0.9,
        dissonance: 0,
        regime: "matched",
        isAligned: true,
        standingWave: { nodes: 2, samples: [{ x: 200, y: 260 }, { x: 600, y: 252 }, { x: 1000, y: 260 }] }
      },
      {
        id: "dissonant_str",
        amplitude: 0.2,
        resonance: 0.1,
        dissonance: 0.65,
        regime: "unmatched",
        isAligned: false,
        standingWave: { nodes: 2, samples: [{ x: 200, y: 460 }, { x: 600, y: 464 }, { x: 1000, y: 460 }] }
      }
    ]
  };

  const { ctx, ops } = createSpyContext();
  renderer.render(ctx, viewport, {
    shardManager,
    monochordSystem,
    evaluationState: {
      strings: [
        { id: "matched_str", isAligned: true, matchedCount: 1, totalTargets: 1 },
        { id: "dissonant_str", isAligned: false, matchedCount: 0, totalTargets: 1 }
      ]
    },
    resonanceState
  });

  const strokes = ops.filter((op) => op.op === "stroke");
  assert.ok(strokes.some((op) => op.strokeStyle === "#7be0be"));
  assert.ok(strokes.some((op) => op.strokeStyle === "rgba(240, 152, 168, 0.88)"));

  const matchedHalo = strokes.find((op) => op.strokeStyle === "rgba(123, 224, 190, 0.28)");
  const dissonantHalo = strokes.find((op) => op.strokeStyle === "rgba(240, 138, 157, 0.24)");
  assert.ok(matchedHalo && dissonantHalo);
  assert.ok(matchedHalo.lineWidth > dissonantHalo.lineWidth);
});

test("gameplayRenderer draws soundboard glow with and without createRadialGradient and preserves read-only state", () => {
  const renderer = createGameplayRenderer();
  const viewport = createViewport();

  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });
  shardManager.addShard(
    createShard({ id: "s1", x: 600, y: 360, shape: { type: "circle", radius: 18 } })
  );
  const monochordSystem = createMonochordSystem();
  monochordSystem.addString(
    createMonochordString({
      id: "str_1",
      start: { x: 200, y: 360 },
      end: { x: 1000, y: 360 },
      targets: [{ id: "t1", numerator: 1, denominator: 2, tolerance: 0.03 }]
    })
  );

  const evaluationState = {
    allMatched: true,
    strings: [{ id: "str_1", isAligned: true, matchedCount: 1, totalTargets: 1 }]
  };
  const resonanceState = {
    soundboard: {
      stringCount: 1,
      totalEnergy: 0.85,
      averageAmplitude: 0.75,
      peakAmplitude: 0.75,
      resonance: 0.9,
      dissonance: 0,
      matchedStringCount: 1,
      alignedStringCount: 1,
      isResonant: true
    },
    strings: [
      {
        id: "str_1",
        amplitude: 0.75,
        resonance: 0.9,
        dissonance: 0,
        regime: "matched",
        isAligned: true,
        standingWave: {
          nodes: 2,
          samples: [
            { t: 0, x: 200, y: 360, displacement: 0 },
            { t: 0.5, x: 600, y: 345, displacement: -15 },
            { t: 1, x: 1000, y: 360, displacement: 0 }
          ]
        }
      }
    ]
  };

  const resonanceBefore = JSON.stringify(resonanceState);
  const evaluationBefore = JSON.stringify(evaluationState);
  const shardsBefore = JSON.stringify(shardManager.getShards().map((s) => s.body.position));

  // Minimal mock without createRadialGradient
  const { ctx: fallbackCtx, ops: fallbackOps } = createSpyContext();
  renderer.render(fallbackCtx, viewport, {
    shardManager,
    monochordSystem,
    evaluationState,
    resonanceState
  });

  const fallbackArcs = fallbackOps.filter((op) => op.op === "arc");
  // Soundboard glow center is (640, 360) for default 1280x720 viewport; fallback fill arc is 0.72 * radius (~197)
  assert.ok(fallbackArcs.some((op) => op.args[0] === 640 && op.args[1] === 360 && op.args[2] > 180));
  assert.ok(
    fallbackOps.some(
      (op) => op.op === "stroke" && typeof op.strokeStyle === "string" && op.strokeStyle.startsWith("rgba(123, 224, 190,")
    )
  );

  // Mock with createRadialGradient
  const gradientCalls = [];
  const { ctx: gradientCtx } = createSpyContext();
  gradientCtx.createRadialGradient = (...args) => {
    const stops = [];
    gradientCalls.push({ args, stops });
    return {
      addColorStop(offset, color) {
        stops.push([offset, color]);
      }
    };
  };

  renderer.render(gradientCtx, viewport, {
    shardManager,
    monochordSystem,
    evaluationState,
    resonanceState
  });

  assert.equal(gradientCalls.length, 1);
  assert.equal(gradientCalls[0].stops.length, 3);
  assert.equal(JSON.stringify(resonanceState), resonanceBefore);
  assert.equal(JSON.stringify(evaluationState), evaluationBefore);
  assert.equal(JSON.stringify(shardManager.getShards().map((s) => s.body.position)), shardsBefore);

  // Tide visual feedback: warning state renders amber outer ring & directional chevrons
  const { ctx: tideCtx, ops: tideOps } = createSpyContext();
  renderer.render(tideCtx, viewport, {
    shardManager,
    monochordSystem,
    tideState: {
      enabled: true,
      phase: "ebb",
      normalizedIntensity: 0.7,
      direction: { x: -1, y: 0 },
      isWarning: true,
      warningProgress: 0.6
    }
  });
  const warningStrokes = tideOps.filter(
    (op) => op.op === "stroke" && typeof op.strokeStyle === "string" && op.strokeStyle.startsWith("rgba(240, 176, 96,")
  );
  assert.ok(warningStrokes.length >= 2);
});
