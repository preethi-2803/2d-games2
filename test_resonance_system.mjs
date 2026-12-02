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

test("explicit coupling propagates amplitude between connected strings without affecting unconnected strings", () => {
  const resonance = createResonanceSystem();
  const strA = createMonochordString({
    id: "c-a",
    start: { x: 100, y: 200 },
    end: { x: 700, y: 200 }
  });
  const strB = createMonochordString({
    id: "c-b",
    start: { x: 100, y: 360 },
    end: { x: 700, y: 360 }
  });
  const strC = createMonochordString({
    id: "c-c",
    start: { x: 100, y: 520 },
    end: { x: 700, y: 520 }
  });

  resonance.loadStrings([strA, strB, strC]);
  resonance.setExplicitCouplings([
    { fromStringId: "c-a", toStringId: "c-b", factor: 0.4, bidirectional: true }
  ]);

  resonance.exciteString("c-a", 0.8, 0.5);
  resonance.update(1 / 60);

  const stateA = resonance.getStringState("c-a");
  const stateB = resonance.getStringState("c-b");
  const stateC = resonance.getStringState("c-c");

  assert.ok(stateA.amplitude > 0);
  assert.ok(stateB.amplitude > 0);
  assert.equal(stateB.regime, RESONANCE_REGIMES.DECAYING);
  assert.equal(stateC.amplitude, 0);
  assert.equal(stateC.regime, RESONANCE_REGIMES.IDLE);
});

test("one-way coupling decreases source, increases destination, conserves total amplitude, and never transfers in reverse", () => {
  // Zero natural decay isolates pure one-way transfer & conservation
  const conserved = createResonanceSystem({ naturalDecayRate: 0 });
  const strSrc = createMonochordString({
    id: "dir-src",
    start: { x: 100, y: 200 },
    end: { x: 700, y: 200 }
  });
  const strDst = createMonochordString({
    id: "dir-dst",
    start: { x: 100, y: 400 },
    end: { x: 700, y: 400 }
  });

  conserved.loadStrings([strSrc, strDst]);
  conserved.setExplicitCouplings([
    { fromStringId: "dir-src", toStringId: "dir-dst", factor: 0.5, bidirectional: false }
  ]);

  conserved.exciteString("dir-src", 0.8, 0.5);
  let prevSrc = 0.8;
  let prevDst = 0;

  for (let i = 0; i < 15; i += 1) {
    conserved.update(1 / 60);
    const s = conserved.getStringState("dir-src").amplitude;
    const d = conserved.getStringState("dir-dst").amplitude;
    assert.ok(s < prevSrc, `source should decrease on step ${i}`);
    assert.ok(d > prevDst, `destination should increase on step ${i}`);
    assert.ok(Math.abs(s + d - 0.8) < 1e-12, `total amplitude must be conserved (got ${s + d})`);
    prevSrc = s;
    prevDst = d;
  }

  // Headroom near 1.0 remains bounded and conserved across fan-in / saturation
  conserved.reset();
  conserved.exciteString("dir-src", 0.8, 0.5);
  conserved.exciteString("dir-dst", 0.9, 0.5);
  for (let i = 0; i < 20; i += 1) {
    conserved.update(1 / 60);
    const s = conserved.getStringState("dir-src").amplitude;
    const d = conserved.getStringState("dir-dst").amplitude;
    assert.ok(s >= 0 && s <= 1);
    assert.ok(d >= 0 && d <= 1);
    assert.ok(Math.abs(s + d - 1.7) < 1e-12);
  }

  // Excite ONLY destination -> zero reverse transfer to source
  conserved.reset();
  conserved.exciteString("dir-dst", 0.8, 0.5);
  for (let i = 0; i < 10; i += 1) {
    conserved.update(1 / 60);
  }
  assert.equal(conserved.getStringState("dir-src").amplitude, 0);
  assert.equal(conserved.getStringState("dir-src").regime, RESONANCE_REGIMES.IDLE);

  // Switch to bidirectional and verify reverse direction DOES transfer
  conserved.loadStrings([strSrc, strDst]);
  conserved.setExplicitCouplings([
    { fromStringId: "dir-src", toStringId: "dir-dst", factor: 0.5, bidirectional: true }
  ]);
  conserved.exciteString("dir-dst", 0.8, 0.5);
  conserved.update(1 / 60);
  assert.ok(conserved.getStringState("dir-src").amplitude > 0);
  assert.ok(
    Math.abs(
      conserved.getStringState("dir-src").amplitude +
        conserved.getStringState("dir-dst").amplitude -
        0.8
    ) < 1e-12
  );
});

test("one-way coupling preserves matched sustain floors without draining below sustain", () => {
  const sim = createResonanceSystem({ sustainAmplitude: 0.42, naturalDecayRate: 0, matchedDecayRate: 0.25 });
  const sys = createMonochordSystem();
  const mgr = createShardManager();

  const strMatched = createMonochordString({
    id: "ow-m",
    start: { x: 200, y: 200 },
    end: { x: 800, y: 200 },
    targets: [{ id: "ow-t", numerator: 1, denominator: 2 }]
  });
  const strDownstream = createMonochordString({
    id: "ow-d",
    start: { x: 200, y: 400 },
    end: { x: 800, y: 400 }
  });
  sys.addString(strMatched);
  sys.addString(strDownstream);

  mgr.addShard(
    createShard({
      id: "ow-sh",
      shape: { type: "circle", radius: 16 },
      position: strMatched.getPointAtRatio(1 / 2)
    })
  );

  sim.loadStrings(sys);
  sim.setExplicitCouplings([
    { fromStringId: "ow-m", toStringId: "ow-d", factor: 0.8, bidirectional: false }
  ]);

  const evalRes = sys.evaluate(mgr);
  // Build steady matched state cleanly up to sustain floor
  for (let i = 0; i < 200; i += 1) {
    sim.update(1 / 60, { shardsOrManager: mgr, evaluationResult: evalRes });
  }
  const settledMatched = sim.getStringState("ow-m");
  const settledFloor = settledMatched.resonance * 0.42;
  assert.ok(settledMatched.amplitude >= settledFloor - 1e-9);

  // Once settled at sustain floor, no extra phantom amplitude is transferred downstream
  const dstAtSettle = sim.getStringState("ow-d").amplitude;
  for (let i = 0; i < 30; i += 1) {
    sim.update(1 / 60, { shardsOrManager: mgr, evaluationResult: evalRes });
  }
  assert.equal(sim.getStringState("ow-d").amplitude, dstAtSettle);
  assert.ok(sim.getStringState("ow-m").amplitude >= sim.getStringState("ow-m").resonance * 0.42 - 1e-9);

  // Inject excess energy above sustain floor -> only excess transfers downstream cleanly
  sim.exciteString("ow-m", 0.4, 0.25);
  const prePluckM = sim.getStringState("ow-m").amplitude;
  sim.update(1 / 60, { shardsOrManager: mgr, evaluationResult: evalRes });
  const afterPluckM = sim.getStringState("ow-m");
  const afterPluckD = sim.getStringState("ow-d");
  assert.ok(prePluckM > afterPluckM.amplitude);
  assert.ok(afterPluckM.amplitude >= afterPluckM.resonance * 0.42 - 1e-9);
  assert.ok(afterPluckD.amplitude > dstAtSettle + 0.01);
});

test("multi-edge and cyclic couplings remain synchronous, deterministic, and bounded without energy growth", () => {
  const makeCycle = (reverseOrder) => {
    const sim = createResonanceSystem();
    const strings = ["s1", "s2", "s3", "s4"].map((id, idx) =>
      createMonochordString({
        id,
        start: { x: 100, y: 120 + idx * 120 },
        end: { x: 700, y: 120 + idx * 120 }
      })
    );
    sim.loadStrings(strings);
    const edges = [
      { fromStringId: "s1", toStringId: "s2", factor: 1, bidirectional: true },
      { fromStringId: "s2", toStringId: "s3", factor: 1, bidirectional: true },
      { fromStringId: "s3", toStringId: "s4", factor: 1, bidirectional: true },
      { fromStringId: "s4", toStringId: "s1", factor: 1, bidirectional: true },
      { fromStringId: "s1", toStringId: "s3", factor: 1, bidirectional: true }
    ];
    sim.setExplicitCouplings(reverseOrder ? edges.slice().reverse() : edges);
    return sim;
  };

  const simA = makeCycle(false);
  const simB = makeCycle(true);

  simA.exciteString("s1", 0.9, 0.5);
  simB.exciteString("s1", 0.9, 0.5);

  let previousTotal = 0.9;
  for (let step = 0; step < 60; step += 1) {
    const snapA = simA.update(1 / 30);
    const snapB = simB.update(1 / 30);

    // Synchronous edge-order independence
    assert.deepEqual(snapA, snapB);

    let total = 0;
    for (const s of snapA.strings) {
      assert.ok(s.amplitude >= 0 && s.amplitude <= 0.9 + 1e-9);
      total += s.amplitude;
    }
    // Diffusive + natural decay never creates net energy in a closed cycle
    assert.ok(total <= previousTotal + 1e-9);
    previousTotal = total;
  }

  // After sufficient time without contact, cyclic amplitudes decay back to idle 0
  for (let step = 0; step < 450; step += 1) {
    simA.update(1 / 30);
  }
  for (const s of simA.getSnapshot().strings) {
    assert.equal(s.amplitude, 0);
  }

  // Directed cyclic one-way loop (s1 -> s2 -> s3 -> s1) is likewise bounded
  const dirSim = createResonanceSystem();
  const s1 = createMonochordString({ id: "d1", start: { x: 100, y: 200 }, end: { x: 700, y: 200 } });
  const s2 = createMonochordString({ id: "d2", start: { x: 100, y: 360 }, end: { x: 700, y: 360 } });
  const s3 = createMonochordString({ id: "d3", start: { x: 100, y: 520 }, end: { x: 700, y: 520 } });
  dirSim.loadStrings([s1, s2, s3]);
  dirSim.setExplicitCouplings([
    { fromStringId: "d1", toStringId: "d2", factor: 1, bidirectional: false },
    { fromStringId: "d2", toStringId: "d3", factor: 1, bidirectional: false },
    { fromStringId: "d3", toStringId: "d1", factor: 1, bidirectional: false }
  ]);
  dirSim.exciteString("d1", 0.85, 0.5);
  for (let step = 0; step < 90; step += 1) {
    const snap = dirSim.update(1 / 30);
    for (const st of snap.strings) {
      assert.ok(st.amplitude >= 0 && st.amplitude <= 0.85 + 1e-9);
    }
  }
});

test("preserves matched-string sustain and never transfers target match or harmonic resonance", () => {
  const resonance = createResonanceSystem({ sustainAmplitude: 0.42 });
  const monochordSystem = createMonochordSystem();
  const shardManager = createShardManager();

  const strMatched = createMonochordString({
    id: "m-str",
    start: { x: 200, y: 240 },
    end: { x: 800, y: 240 },
    targets: [{ id: "m-t", numerator: 1, denominator: 2 }]
  });
  const strDamped = createMonochordString({
    id: "d-str",
    start: { x: 200, y: 480 },
    end: { x: 800, y: 480 },
    targets: [{ id: "d-t", numerator: 1, denominator: 3 }]
  });
  const strIdle = createMonochordString({
    id: "i-str",
    start: { x: 200, y: 600 },
    end: { x: 800, y: 600 },
    targets: [{ id: "i-t", numerator: 1, denominator: 4 }]
  });

  monochordSystem.addString(strMatched);
  monochordSystem.addString(strDamped);
  monochordSystem.addString(strIdle);

  // Place shard 1 on exact 1:2 target on strMatched, and shard 2 off-ratio on strDamped
  shardManager.addShard(
    createShard({
      id: "sh-matched",
      shape: { type: "circle", radius: 16 },
      position: strMatched.getPointAtRatio(1 / 2)
    })
  );
  shardManager.addShard(
    createShard({
      id: "sh-offratio",
      shape: { type: "circle", radius: 16 },
      position: strDamped.getPointAtRatio(0.75)
    })
  );

  resonance.loadStrings(monochordSystem);
  resonance.setExplicitCouplings([
    { fromStringId: "m-str", toStringId: "d-str", factor: 0.6, bidirectional: true },
    { fromStringId: "m-str", toStringId: "i-str", factor: 0.6, bidirectional: true }
  ]);

  const evalBefore = monochordSystem.evaluate(shardManager);
  for (let i = 0; i < 120; i += 1) {
    resonance.update(1 / 60, { shardsOrManager: shardManager, evaluationResult: evalBefore });
  }

  const mState = resonance.getStringState("m-str");
  const dState = resonance.getStringState("d-str");
  const iState = resonance.getStringState("i-str");
  const board = resonance.getSoundboardState();

  // Solved string keeps its own sustained resonance & amplitude despite being coupled to damped string
  assert.equal(mState.regime, RESONANCE_REGIMES.MATCHED);
  assert.equal(mState.isAligned, true);
  assert.ok(mState.resonance > 0.8);
  assert.ok(mState.amplitude >= mState.resonance * 0.42 - 1e-9);

  // Idle neighbor vibrates in sympathy via amplitude transfer, but NEVER becomes matched or resonant
  assert.ok(iState.amplitude > 0.05);
  assert.equal(iState.matchedCount, 0);
  assert.equal(iState.isAligned, false);
  assert.equal(iState.resonance, 0);
  assert.equal(iState.regime, RESONANCE_REGIMES.DECAYING);

  // Off-ratio neighbor remains unmatched
  assert.equal(dState.matchedCount, 0);
  assert.equal(dState.isAligned, false);
  assert.equal(dState.resonance, 0);
  assert.equal(dState.regime, RESONANCE_REGIMES.UNMATCHED);

  // Evaluation result and soundboard alignment reflect only true matches
  assert.equal(evalBefore.matchedTargets, 1);
  assert.equal(board.matchedStringCount, 1);
  assert.equal(board.alignedStringCount, 1);
  assert.equal(board.isResonant, false);
});

test("validates setExplicitCouplings inputs and handles loadStrings, reset, and clear consistently", () => {
  const resonance = createResonanceSystem();
  const s1 = createMonochordString({ id: "v1", start: { x: 100, y: 200 }, end: { x: 600, y: 200 } });
  const s2 = createMonochordString({ id: "v2", start: { x: 100, y: 400 }, end: { x: 600, y: 400 } });
  resonance.loadStrings([s1, s2]);

  assert.throws(() => resonance.setExplicitCouplings("bad"), TypeError);
  assert.throws(() => resonance.setExplicitCouplings([null]), TypeError);
  assert.throws(
    () => resonance.setExplicitCouplings([{ fromStringId: "missing", toStringId: "v2", factor: 0.3 }]),
    RangeError
  );
  assert.throws(
    () => resonance.setExplicitCouplings([{ fromStringId: "v1", toStringId: "v1", factor: 0.3 }]),
    RangeError
  );
  assert.throws(
    () => resonance.setExplicitCouplings([{ fromStringId: "v1", toStringId: "v2", factor: 1.5 }]),
    RangeError
  );
  assert.throws(
    () =>
      resonance.setExplicitCouplings([
        { fromStringId: "v1", toStringId: "v2", factor: 0.3, bidirectional: "no" }
      ]),
    TypeError
  );
  assert.throws(
    () =>
      resonance.setExplicitCouplings([
        { fromStringId: "v1", toStringId: "v2", factor: 0.3, bidirectional: true },
        { fromStringId: "v2", toStringId: "v1", factor: 0.3, bidirectional: true }
      ]),
    Error
  );

  resonance.setExplicitCouplings([{ fromStringId: "v1", toStringId: "v2", factor: 0.4 }]);
  assert.equal(resonance.getSnapshot().explicitCouplingCount, 1);

  // reset() zeroes vibration while preserving couplings
  resonance.exciteString("v1", 0.7, 0.5);
  resonance.update(1 / 60);
  resonance.reset();
  assert.equal(resonance.getSnapshot().explicitCouplingCount, 1);
  assert.equal(resonance.getStringState("v1").amplitude, 0);
  assert.equal(resonance.getStringState("v2").amplitude, 0);

  resonance.exciteString("v1", 0.7, 0.5);
  resonance.update(1 / 60);
  assert.ok(resonance.getStringState("v2").amplitude > 0);

  // loadStrings() clears stale couplings; clear() empties both strings and couplings
  resonance.loadStrings([s1, s2]);
  assert.equal(resonance.getSnapshot().explicitCouplingCount, 0);

  resonance.setExplicitCouplings([{ fromStringId: "v1", toStringId: "v2", factor: 0.4 }]);
  resonance.clear();
  assert.equal(resonance.stringCount, 0);
  assert.equal(resonance.getSnapshot().explicitCouplingCount, 0);
});
