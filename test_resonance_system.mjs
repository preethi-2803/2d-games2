import test from "node:test";
import assert from "node:assert/strict";

import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createMonochordString } from "./src/entities/monochord.js";
import { createMonochordSystem } from "./src/entities/monochordSystem.js";
import { createResonanceSystem, RESONANCE_REGIMES } from "./src/physics/resonanceSystem.js";

test("validates configuration, string loading, update inputs, and reset/clear lifecycle", () => {
  assert.throws(() => createResonanceSystem("bad"), TypeError);
  assert.throws(() => createResonanceSystem({ sampleCount: 2 }), RangeError);
  assert.throws(() => createResonanceSystem({ maxDisplacement: 0 }), RangeError);
  assert.throws(() => createResonanceSystem({ sustainThreshold: 1.5 }), RangeError);

  const resonance = createResonanceSystem();
  assert.throws(() => resonance.loadStrings(null), TypeError);
  assert.throws(() => resonance.loadStrings([{}]), TypeError);

  const strA = createMonochordString({
    id: "s-a",
    start: { x: 100, y: 200 },
    end: { x: 500, y: 200 },
    targets: [{ id: "t-a", numerator: 1, denominator: 2 }]
  });
  const dupA = createMonochordString({
    id: "s-a",
    start: { x: 100, y: 300 },
    end: { x: 500, y: 300 }
  });
  assert.throws(() => resonance.loadStrings([strA, dupA]), Error);

  const monochordSystem = createMonochordSystem();
  monochordSystem.addString(strA);
  assert.equal(resonance.loadStrings(monochordSystem), 1);
  assert.equal(resonance.stringCount, 1);

  assert.throws(() => resonance.update(0), RangeError);
  assert.throws(() => resonance.update(-0.016), RangeError);
  assert.throws(() => resonance.update(Number.NaN), RangeError);
  assert.throws(() => resonance.update(0.016, { includeStatic: "yes" }), TypeError);
  assert.throws(() => resonance.update(0.016, { shardsOrManager: "invalid" }), TypeError);

  // Excite, reset preserves string while zeroing dynamic state, clear removes strings
  assert.equal(resonance.exciteString("s-a", 0.8, 0.25), true);
  assert.equal(resonance.exciteString("missing", 0.5), false);
  resonance.update(1 / 60);
  assert.ok(resonance.getStringState("s-a").amplitude > 0);

  resonance.reset();
  const afterReset = resonance.getStringState("s-a");
  assert.equal(resonance.stringCount, 1);
  assert.equal(afterReset.amplitude, 0);
  assert.equal(afterReset.resonance, 0);
  assert.equal(afterReset.phase, 0);
  assert.equal(afterReset.regime, RESONANCE_REGIMES.IDLE);
  assert.equal(resonance.getSoundboardState().totalEnergy, 0);

  resonance.clear();
  assert.equal(resonance.stringCount, 0);
  assert.equal(resonance.getStringState("s-a"), null);
});

test("shard contact and movement generate bounded vibration followed by natural decay when released", () => {
  const resonance = createResonanceSystem();
  const monochordSystem = createMonochordSystem();
  const shardManager = createShardManager();

  const str = createMonochordString({
    id: "s-1",
    start: { x: 200, y: 360 },
    end: { x: 800, y: 360 },
    targets: [{ id: "t-half", numerator: 1, denominator: 2 }]
  });
  monochordSystem.addString(str);
  resonance.loadStrings(monochordSystem);

  const shard = createShard({
    id: "shard-1",
    shape: { type: "circle", radius: 16 },
    position: { x: 350, y: 200 },
    velocity: { x: 0, y: 120 }
  });
  shardManager.addShard(shard);

  // Move shard into contact at t = 0.25 (x = 350)
  shard.body.setPosition({ x: 350, y: 360 });
  const eval1 = monochordSystem.evaluate(shardManager);
  resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: eval1 });

  const stateOnHit = resonance.getStringState("s-1");
  assert.ok(stateOnHit.amplitude > 0.3 && stateOnHit.amplitude <= 1);
  assert.ok(Math.abs(stateOnHit.excitationT - 0.25) < 1e-6);

  // Slide shard along string at t = 0.75 (off-target) to test sliding excitation position update
  shard.body.setPosition({ x: 650, y: 360 });
  shard.body.setVelocity({ x: 180, y: 0 });
  const eval2 = monochordSystem.evaluate(shardManager);
  resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: eval2 });
  const stateOnSlide = resonance.getStringState("s-1");
  assert.ok(Math.abs(stateOnSlide.excitationT - 0.75) < 1e-6);

  // Release shard away from string -> natural decay smoothly drops amplitude toward 0
  shard.body.setPosition({ x: 650, y: 100 });
  shard.body.setVelocity({ x: 0, y: 0 });
  const evalReleased = monochordSystem.evaluate(shardManager);
  resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalReleased });
  const ampStartDecay = resonance.getStringState("s-1").amplitude;

  for (let step = 0; step < 30; step += 1) {
    resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalReleased });
  }
  const decayedState = resonance.getStringState("s-1");
  assert.ok(decayedState.amplitude < ampStartDecay);
  assert.ok(decayedState.amplitude > 0);
  assert.equal(decayedState.regime, RESONANCE_REGIMES.DECAYING);

  for (let step = 0; step < 500; step += 1) {
    resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalReleased });
  }
  const idleState = resonance.getStringState("s-1");
  assert.equal(idleState.amplitude, 0);
  assert.equal(idleState.regime, RESONANCE_REGIMES.IDLE);
});

test("distinguishes matched harmonic sustain from unmatched damping and respects includeStatic", () => {
  const resonance = createResonanceSystem();
  const monochordSystem = createMonochordSystem();
  const shardManager = createShardManager();

  const str = createMonochordString({
    id: "s-main",
    start: { x: 340, y: 360 },
    end: { x: 940, y: 360 },
    tolerance: 0.02,
    targets: [{ id: "t-half", numerator: 1, denominator: 2 }]
  });
  monochordSystem.addString(str);
  resonance.loadStrings(monochordSystem);

  const dynamicShard = createShard({
    id: "dyn-1",
    shape: { type: "circle", radius: 18 },
    position: { x: 640, y: 360 }
  });
  const staticCore = createShard({
    id: "static-core",
    shape: { type: "aabb", width: 32, height: 32 },
    position: { x: 460, y: 360 },
    isStatic: true
  });
  shardManager.addShard(dynamicShard);
  shardManager.addShard(staticCore);

  // Even with staticCore sitting off-ratio on the string, includeStatic: false ignores it
  const evalMatched = monochordSystem.evaluate(shardManager, { includeStatic: false });
  for (let i = 0; i < 120; i += 1) {
    resonance.update(1 / 60, {
      shardsOrManager: shardManager,
      evaluationResult: evalMatched,
      includeStatic: false
    });
  }

  const matchedState = resonance.getStringState("s-main");
  const matchedBoard = resonance.getSoundboardState();
  assert.equal(matchedState.regime, RESONANCE_REGIMES.MATCHED);
  assert.equal(matchedState.isAligned, true);
  assert.ok(matchedState.resonance > 0.8);
  assert.ok(matchedState.amplitude >= 0.3);
  assert.equal(matchedState.dissonance, 0);
  assert.equal(matchedBoard.alignedStringCount, 1);
  assert.equal(matchedBoard.isResonant, true);

  // Move dynamic shard off-ratio (x = 460) -> unmatched contact rapidly damps vibration
  dynamicShard.body.setPosition({ x: 460, y: 360 });
  dynamicShard.body.setVelocity({ x: 0, y: 0 });
  const evalUnmatched = monochordSystem.evaluate(shardManager, { includeStatic: false });
  for (let i = 0; i < 60; i += 1) {
    resonance.update(1 / 60, {
      shardsOrManager: shardManager,
      evaluationResult: evalUnmatched,
      includeStatic: false
    });
  }

  const unmatchedState = resonance.getStringState("s-main");
  const unmatchedBoard = resonance.getSoundboardState();
  assert.equal(unmatchedState.regime, RESONANCE_REGIMES.UNMATCHED);
  assert.equal(unmatchedState.isAligned, false);
  assert.ok(unmatchedState.amplitude < 0.02);
  assert.ok(unmatchedState.resonance < 0.05);
  assert.ok(unmatchedState.dissonance > 0.8);
  assert.equal(unmatchedBoard.isResonant, false);
});

test("standing-wave outputs exact nodes/displacement and keeps phase rate independent of targetRatio", () => {
  const resonance = createResonanceSystem({ sampleCount: 25, maxDisplacement: 12 });
  const monochordSystem = createMonochordSystem();
  const shardManager = createShardManager();

  // Two equal-length strings with different ratio targets (1:2 vs 1:3)
  const strHalf = createMonochordString({
    id: "str-half",
    start: { x: 200, y: 200 },
    end: { x: 800, y: 200 },
    targets: [{ id: "t-1-2", numerator: 1, denominator: 2 }]
  });
  const strThird = createMonochordString({
    id: "str-third",
    start: { x: 200, y: 400 },
    end: { x: 800, y: 400 },
    targets: [{ id: "t-1-3", numerator: 1, denominator: 3 }]
  });
  monochordSystem.addString(strHalf);
  monochordSystem.addString(strThird);
  resonance.loadStrings(monochordSystem);

  shardManager.addShard(
    createShard({
      id: "s-half",
      shape: { type: "circle", radius: 15 },
      position: strHalf.getPointAtRatio(1 / 2)
    })
  );
  shardManager.addShard(
    createShard({
      id: "s-third",
      shape: { type: "circle", radius: 15 },
      position: strThird.getPointAtRatio(1 / 3)
    })
  );

  const evalRes = monochordSystem.evaluate(shardManager);
  // Step so phase has non-zero sin(phase)
  for (let i = 0; i < 40; i += 1) {
    resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalRes });
  }
  // Nudge one step if sin(phase) happens near zero
  let stateHalf = resonance.getStringState("str-half");
  if (Math.abs(Math.sin(stateHalf.phase)) < 0.2) {
    resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalRes });
    stateHalf = resonance.getStringState("str-half");
  }
  const stateThird = resonance.getStringState("str-third");

  // Phase advance must depend on string geometry, NOT 1 / targetRatio
  assert.ok(Math.abs(stateHalf.phase - stateThird.phase) < 1e-9);

  // Standing wave nodes at endpoints and matched ratio positions
  assert.deepEqual(stateHalf.standingWave.nodes, [0, 0.5, 1]);
  assert.deepEqual(stateThird.standingWave.nodes, [0, 1 / 3, 1]);

  const samples = stateHalf.standingWave.samples;
  assert.equal(samples.length, 25);
  // Endpoints t=0 (idx 0) and t=1 (idx 24), plus 1:2 node t=0.5 (idx 12) have zero displacement
  assert.ok(Math.abs(samples[0].displacement) < 1e-9);
  assert.ok(Math.abs(samples[12].displacement) < 1e-9);
  assert.ok(Math.abs(samples[24].displacement) < 1e-9);
  // Antinode t=0.25 (idx 6) and t=0.75 (idx 18) have non-zero opposite displacements
  assert.ok(Math.abs(samples[6].displacement) > 1);
  assert.ok(Math.abs(samples[6].displacement + samples[18].displacement) < 1e-9);
  assert.ok(Math.abs(samples[6].displacement) <= 12 + 1e-9);

  // No automatic inter-string coupling: reset & excite only strHalf, verify strThird stays 0
  resonance.reset();
  resonance.exciteString("str-half", 0.7, 0.25);
  resonance.update(1 / 60);
  assert.ok(resonance.getStringState("str-half").amplitude > 0);
  assert.equal(resonance.getStringState("str-third").amplitude, 0);
});

test("simulation is deterministic and never mutates input shards or evaluation results", () => {
  function runTrace() {
    const sim = createResonanceSystem();
    const sys = createMonochordSystem();
    const mgr = createShardManager();
    const str = createMonochordString({
      id: "det-str",
      start: { x: 100, y: 360 },
      end: { x: 700, y: 360 },
      targets: [{ id: "det-target", numerator: 1, denominator: 2 }]
    });
    sys.addString(str);
    sim.loadStrings(sys);

    const shard = createShard({
      id: "det-shard",
      shape: { type: "circle", radius: 16 },
      position: { x: 250, y: 360 },
      velocity: { x: 90, y: 0 }
    });
    mgr.addShard(shard);

    const snapshots = [];
    for (let step = 0; step < 15; step += 1) {
      if (step === 6) {
        shard.body.setPosition({ x: 400, y: 360 });
        shard.body.setVelocity({ x: 0, y: 0 });
      }
      const ev = sys.evaluate(mgr);
      const posBefore = shard.body.position;
      const snap = sim.update(1 / 60, { shardsOrManager: mgr, evaluationResult: ev });
      assert.deepEqual(shard.body.position, posBefore);
      snapshots.push(snap);
    }
    return snapshots;
  }

  const runA = runTrace();
  const runB = runTrace();
  assert.deepEqual(runA, runB);
});
