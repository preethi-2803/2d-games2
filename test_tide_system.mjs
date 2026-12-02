import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_INTEGRITY_CONFIG,
  TIDE_PHASES,
  createTideSystem,
  stepHarmonicIntegrity
} from "./src/physics/tideSystem.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createConstraintRegistry, createHorizontalConstraint } from "./src/physics/constraints.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";

test("tideSystem disabled state stays calm and applies zero force", () => {
  const tide = createTideSystem({ enabled: false });
  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });
  const dynamicShard = createShard({
    id: "dyn",
    position: { x: 400, y: 360 },
    shape: { type: "circle", radius: 16 },
    mass: 1
  });
  shardManager.addShard(dynamicShard);

  const snap = tide.update(0.5, shardManager);
  assert.equal(snap.enabled, false);
  assert.equal(snap.phase, TIDE_PHASES.CALM);
  assert.equal(snap.normalizedIntensity, 0);
  assert.deepEqual(snap.direction, { x: 0, y: 0 });
  assert.deepEqual(dynamicShard.body.force, { x: 0, y: 0 });

  physicsWorld.step(0.5);
  assert.deepEqual(dynamicShard.body.position, { x: 400, y: 360 });
});

test("tideSystem progresses deterministically through ebb, slack, flood, slack with smooth reversals and warning", () => {
  // period = 16s, slack = 2s => active ebb = [0, 6), slack = [6, 8), active flood = [8, 14), slack = [14, 16)
  const tide = createTideSystem({
    enabled: true,
    axis: { x: 1, y: 0 },
    strength: 120,
    periodSeconds: 16,
    slackSeconds: 2,
    warningSeconds: 2
  });

  // Mid-ebb at t = 3s: peak intensity (~1), negative axis, no warning yet (3s left > 2s)
  const ebbPeak = tide.update(3);
  assert.equal(ebbPeak.phase, TIDE_PHASES.EBB);
  assert.ok(Math.abs(ebbPeak.normalizedIntensity - 1) < 1e-6);
  assert.deepEqual(ebbPeak.direction, { x: -1, y: 0 });
  assert.equal(ebbPeak.isWarning, false);

  // Warning window at t = 5s (1s left <= 2s)
  const ebbWarn = tide.update(2);
  assert.equal(ebbWarn.phase, TIDE_PHASES.EBB);
  assert.equal(ebbWarn.isWarning, true);
  assert.ok(Math.abs(ebbWarn.secondsToReversal - 1) < 1e-6);
  assert.ok(ebbWarn.warningProgress > 0.45 && ebbWarn.warningProgress < 0.55);

  // Slack water at t = 7s
  const slack1 = tide.update(2);
  assert.equal(slack1.phase, TIDE_PHASES.SLACK);
  assert.equal(slack1.normalizedIntensity, 0);
  assert.deepEqual(slack1.direction, { x: 0, y: 0 });
  assert.equal(slack1.isWarning, false);

  // Mid-flood at t = 11s: peak intensity (~1), positive axis
  const floodPeak = tide.update(4);
  assert.equal(floodPeak.phase, TIDE_PHASES.FLOOD);
  assert.ok(Math.abs(floodPeak.normalizedIntensity - 1) < 1e-6);
  assert.deepEqual(floodPeak.direction, { x: 1, y: 0 });
  assert.equal(floodPeak.isWarning, false);

  // Second slack at t = 15s
  const slack2 = tide.update(4);
  assert.equal(slack2.phase, TIDE_PHASES.SLACK);
  assert.equal(slack2.normalizedIntensity, 0);

  // Reset restores t = 0
  const resetSnap = tide.reset();
  assert.equal(resetSnap.enabled, true);
  assert.equal(resetSnap.cycleProgress, 0);

  // Clear disables tide completely
  const clearedSnap = tide.clear();
  assert.equal(clearedSnap.enabled, false);
  assert.equal(clearedSnap.phase, TIDE_PHASES.CALM);
});

test("tideSystem applies mass-proportional force, skips static bodies, and respects movement constraints", () => {
  const tide = createTideSystem({
    enabled: true,
    axis: { x: 1, y: 0 },
    strength: 160,
    periodSeconds: 12,
    slackSeconds: 2,
    warningSeconds: 2
  });

  const physicsWorld = createPhysicsWorld();
  const constraintRegistry = createConstraintRegistry();
  const shardManager = createShardManager({ physicsWorld });

  const dynShard = createShard({
    id: "dyn",
    position: { x: 450, y: 360 },
    mass: 2,
    linearDamping: 6,
    shape: { type: "circle", radius: 16 }
  });
  const staticShard = createShard({
    id: "stat",
    position: { x: 640, y: 360 },
    isStatic: true,
    shape: { type: "aabb", width: 32, height: 32 }
  });
  shardManager.addShard(dynShard);
  shardManager.addShard(staticShard);
  constraintRegistry.bindBody(dynShard.body, createHorizontalConstraint({ y: 360, minX: 430, maxX: 500 }));

  // Step through several fixed frames in ebb (negative X)
  for (let i = 0; i < 60; i += 1) {
    tide.update(1 / 60, shardManager);
    physicsWorld.step(1 / 60);
    constraintRegistry.applyAll();
  }

  // Dynamic shard drifted left toward minX=430 and remained clamped to horizontal rail
  assert.ok(dynShard.body.position.x < 450);
  assert.ok(dynShard.body.position.x >= 430);
  assert.equal(dynShard.body.position.y, 360);

  // Static shard stayed completely stationary
  assert.deepEqual(staticShard.body.position, { x: 640, y: 360 });
  assert.deepEqual(staticShard.body.velocity, { x: 0, y: 0 });
});

test("stepHarmonicIntegrity never drains while calm/idle, requires grace period, recovers, and detects depletion", () => {
  const calmTide = { enabled: false, normalizedIntensity: 0 };
  const activeTide = { enabled: true, normalizedIntensity: 0.8 };
  const highDissonance = { dissonance: 0.7, totalEnergy: 0.5 };
  const lowDissonance = { dissonance: 0.05, totalEnergy: 0.3 };

  // 1. Calm level: even high dissonance never drains integrity
  const calmStep = stepHarmonicIntegrity({
    integrity: 1,
    dissonanceHoldTime: 2,
    deltaTime: 1,
    allMatched: false,
    soundboard: highDissonance,
    tideState: calmTide
  });
  assert.equal(calmStep.harmonicIntegrity, 1);
  assert.equal(calmStep.isDraining, false);

  // 2. Grace period: active tidal dissonance below graceSeconds does not drain
  const graceStep = stepHarmonicIntegrity({
    integrity: 1,
    dissonanceHoldTime: 0.2,
    deltaTime: 0.25,
    allMatched: false,
    soundboard: highDissonance,
    tideState: activeTide
  });
  assert.equal(graceStep.harmonicIntegrity, 1);
  assert.equal(graceStep.isDraining, false);
  assert.ok(graceStep.dissonanceHoldTime < DEFAULT_INTEGRITY_CONFIG.graceSeconds);

  // 3. Past grace period: drains proportionally
  const drainStep = stepHarmonicIntegrity({
    integrity: 1,
    dissonanceHoldTime: DEFAULT_INTEGRITY_CONFIG.graceSeconds,
    deltaTime: 0.5,
    allMatched: false,
    soundboard: highDissonance,
    tideState: activeTide
  });
  assert.equal(drainStep.isDraining, true);
  assert.ok(drainStep.harmonicIntegrity < 1 && drainStep.harmonicIntegrity > 0.9);

  // 4. Recovery when dissonance clears or all targets matched
  const recoverStep = stepHarmonicIntegrity({
    integrity: 0.6,
    dissonanceHoldTime: 1.5,
    deltaTime: 1,
    allMatched: false,
    soundboard: lowDissonance,
    tideState: activeTide
  });
  assert.equal(recoverStep.dissonanceHoldTime, 0);
  assert.equal(recoverStep.isDraining, false);
  assert.ok(recoverStep.harmonicIntegrity > 0.6);

  // 5. Depletion triggers isDepleted and clamps at 0
  const depletedStep = stepHarmonicIntegrity({
    integrity: 0.01,
    dissonanceHoldTime: 2,
    deltaTime: 1,
    allMatched: false,
    soundboard: highDissonance,
    tideState: activeTide
  });
  assert.equal(depletedStep.harmonicIntegrity, 0);
  assert.equal(depletedStep.isDepleted, true);
});
