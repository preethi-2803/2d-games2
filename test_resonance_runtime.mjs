import test from "node:test";
import assert from "node:assert/strict";

import { GAME_STATES, TOTAL_LEVELS } from "./src/core/gameState.js";
import { getLevelConfigForLevel } from "./src/levels/levelConfigs.js";
import { RESONANCE_REGIMES } from "./src/physics/resonanceSystem.js";
import { bootstrap } from "./src/main.js";

function installDomStubs() {
  class StubElement {
    constructor(id) {
      this.id = id;
      this.textContent = "";
      this.hidden = false;
      this.disabled = false;
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 1280, height: 720 };
    }
  }
  class StubHTMLElement extends StubElement {}
  class StubHTMLButtonElement extends StubElement {}
  class StubHTMLCanvasElement extends StubElement {
    constructor(id, ctxOps) {
      super(id);
      this.width = 1280;
      this.height = 720;
      this.ctxOps = ctxOps;
    }
    getContext() {
      const ops = this.ctxOps;
      const noop = () => {};
      return {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        lineCap: "butt",
        globalAlpha: 1,
        font: "",
        textAlign: "",
        textBaseline: "",
        setTransform: noop,
        clearRect: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
        fillRect: noop,
        beginPath: noop,
        arc: noop,
        closePath: noop,
        fill: noop,
        stroke: noop,
        moveTo: noop,
        lineTo: noop,
        roundRect(...args) {
          ops.push({ op: "roundRect", args });
        },
        rect: noop,
        save: noop,
        restore: noop,
        fillText(...args) {
          ops.push({ op: "fillText", args });
        }
      };
    }
  }

  const ctxOps = [];
  const elements = new Map([
    ["game-stage", new StubHTMLElement("game-stage")],
    ["game-canvas", new StubHTMLCanvasElement("game-canvas", ctxOps)],
    ["state-status", new StubHTMLElement("state-status")],
    ["btn-start", new StubHTMLButtonElement("btn-start")],
    ["btn-restart", new StubHTMLButtonElement("btn-restart")],
    ["btn-next", new StubHTMLButtonElement("btn-next")],
    ["btn-menu", new StubHTMLButtonElement("btn-menu")]
  ]);

  let rafIdSeq = 0;
  const rafCallbacks = new Map();

  globalThis.HTMLElement = StubHTMLElement;
  globalThis.HTMLButtonElement = StubHTMLButtonElement;
  globalThis.HTMLCanvasElement = StubHTMLCanvasElement;
  globalThis.ResizeObserver = class {
    observe() {}
  };
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({
      addEventListener() {},
      removeEventListener() {}
    })
  };
  globalThis.document = {
    hidden: false,
    visibilityState: "visible",
    getElementById: (id) => elements.get(id) ?? null,
    addEventListener() {},
    removeEventListener() {}
  };
  globalThis.requestAnimationFrame = (cb) => {
    rafIdSeq += 1;
    rafCallbacks.set(rafIdSeq, cb);
    return rafIdSeq;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafCallbacks.delete(id);
  };

  return {
    ctxOps,
    stepFrames(timestampsMs) {
      for (const ts of timestampsMs) {
        const batch = Array.from(rafCallbacks.values());
        rafCallbacks.clear();
        for (const cb of batch) {
          cb(ts);
        }
      }
    }
  };
}

test("runtime integrates resonanceSystem across all 7 levels, vibration, matching, restarts, and returnToMenu", () => {
  const { ctxOps, stepFrames } = installDomStubs();
  const app = bootstrap();
  const {
    stateMachine,
    loop,
    inputManager,
    shardManager,
    monochordSystem,
    resonanceSystem,
    evaluationState
  } = app;

  try {
    // 1. Initial MENU state starts empty
    assert.equal(stateMachine.state, GAME_STATES.MENU);
    assert.equal(resonanceSystem.stringCount, 0);
    assert.equal(app.resonanceState, stateMachine.runtime.resonance);
    assert.equal(stateMachine.runtime.resonance.soundboard.totalEnergy, 0);

    // 2. Start Level 1 -> Level 1 strings loaded
    stateMachine.startGame();
    let ts = 0;
    const tick = (count = 1) => {
      const steps = [];
      for (let i = 0; i < count; i += 1) {
        ts += 17;
        steps.push(ts);
      }
      stepFrames(steps);
    };
    tick(1); // prime rAF timestamp

    assert.equal(resonanceSystem.stringCount, 1);
    assert.deepEqual(
      stateMachine.runtime.resonance.strings.map((s) => s.id),
      getLevelConfigForLevel(1).strings.map((s) => s.id)
    );

    // 3. Moving shard across the string generates vibration without resonance altering shard physics
    const l1Shard = shardManager.getShard("l1-shard-1");
    l1Shard.body.setVelocity({ x: 140, y: 0 });
    tick(2);
    const vibrationSnap = stateMachine.runtime.resonance;
    assert.ok(vibrationSnap.strings[0].amplitude > 0);
    assert.equal(vibrationSnap.strings[0].regime, RESONANCE_REGIMES.UNMATCHED);
    assert.equal(evaluationState.allMatched, false);

    // 4. Move shard onto matched 1:2 target -> sustained resonance builds before 0.6s win
    l1Shard.body.setPosition({ x: 640, y: 360 });
    l1Shard.body.setVelocity({ x: 0, y: 0 });
    tick(45);

    const matchedSnap = stateMachine.runtime.resonance;
    assert.equal(evaluationState.allMatched, true);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);
    assert.deepEqual(l1Shard.body.position, { x: 640, y: 360 });
    assert.equal(matchedSnap.strings[0].regime, RESONANCE_REGIMES.MATCHED);
    assert.ok(matchedSnap.strings[0].resonance > 0.7);
    assert.ok(matchedSnap.soundboard.isResonant, "Level 1 soundboard should become resonant");
    assert.ok(stateMachine.runtime.sustainTime > 0 && stateMachine.runtime.sustainTime < 0.6);

    // Move shard off-ratio -> unmatched contact damps resonance/amplitude
    l1Shard.body.setPosition({ x: 460, y: 360 });
    l1Shard.body.setVelocity({ x: 0, y: 0 });
    tick(45);
    const unmatchedSnap = stateMachine.runtime.resonance;
    assert.equal(evaluationState.allMatched, false);
    assert.equal(unmatchedSnap.strings[0].regime, RESONANCE_REGIMES.UNMATCHED);
    assert.ok(unmatchedSnap.strings[0].dissonance > 0.5);
    assert.equal(unmatchedSnap.soundboard.isResonant, false);

    // 5. Move back to matched target, then restart -> resonance resets cleanly with no duplicates
    l1Shard.body.setPosition({ x: 640, y: 360 });
    tick(60);
    assert.ok(stateMachine.runtime.resonance.soundboard.resonance > 0.5);

    stateMachine.restartCurrentLevel();
    assert.equal(resonanceSystem.stringCount, 1);
    assert.equal(stateMachine.runtime.resonance.strings.length, 1);
    assert.equal(stateMachine.runtime.resonance.strings[0].amplitude, 0);
    assert.equal(stateMachine.runtime.resonance.strings[0].resonance, 0);
    assert.equal(stateMachine.runtime.resonance.soundboard.totalEnergy, 0);
    assert.equal(stateMachine.runtime.resonance.soundboard.isResonant, false);

    // Direct resetLevelRuntime clears resonance state without discarding strings unnecessarily
    resonanceSystem.exciteString("l1-string-main", 0.6, 0.25);
    tick(2);
    assert.ok(stateMachine.runtime.resonance.strings[0].amplitude > 0);
    stateMachine.resetLevelRuntime();
    assert.equal(resonanceSystem.stringCount, 1);
    assert.equal(stateMachine.runtime.resonance.soundboard.totalEnergy, 0);

    // 6. Verify all 7 levels load their configured strings & couplings cleanly through progression
    stateMachine.restartCurrentLevel();
    for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
      const levelConfig = getLevelConfigForLevel(level);
      const expectedIds = levelConfig.strings.map((s) => s.id);
      assert.equal(resonanceSystem.stringCount, expectedIds.length);
      assert.equal(monochordSystem.getStringCount(), expectedIds.length);
      assert.deepEqual(
        stateMachine.runtime.resonance.strings.map((s) => s.id),
        expectedIds,
        `Level ${level} resonance strings should match level config`
      );
      assert.equal(
        stateMachine.runtime.resonance.explicitCouplingCount,
        levelConfig.couplings.length,
        `Level ${level} should load exact coupling count`
      );

      if (level === 2) {
        // Level 2 parallel lanes stay independent: exciting upper lane never increases lower lane
        tick(2);
        const upperBefore = resonanceSystem.getStringState("l2-string-upper").amplitude;
        const lowerBefore = resonanceSystem.getStringState("l2-string-lower").amplitude;
        resonanceSystem.exciteString("l2-string-upper", 0.7, 0.5);
        tick(1);
        assert.ok(resonanceSystem.getStringState("l2-string-upper").amplitude > upperBefore);
        assert.ok(resonanceSystem.getStringState("l2-string-lower").amplitude < lowerBefore);
      }

      if (level === 4) {
        // Level 4: solving/exciting West string propagates amplitude to both east branches
        const westTarget = monochordSystem.getString("l4-string-west").getPointAtRatio(1 / 2);
        shardManager.getShard("l4-shard-1").body.setPosition(westTarget);
        tick(10);

        const north = resonanceSystem.getStringState("l4-string-north-branch");
        const south = resonanceSystem.getStringState("l4-string-south-branch");
        assert.ok(north.amplitude > 0, "Level 4 north branch should receive coupled vibration");
        assert.ok(south.amplitude > 0, "Level 4 south branch should receive coupled vibration");
        assert.equal(north.matchedCount, 0);
        assert.equal(south.matchedCount, 0);
        assert.equal(evaluationState.matchedTargets, 1);
        assert.equal(evaluationState.allMatched, false);

        // Restart preserves Level 4's coupling graph and resets vibration cleanly
        stateMachine.restartCurrentLevel();
        assert.equal(stateMachine.runtime.resonance.explicitCouplingCount, 2);
        assert.equal(resonanceSystem.getStringState("l4-string-north-branch").amplitude, 0);
        resonanceSystem.exciteString("l4-string-west", 0.8, 0.5);
        tick(2);
        assert.ok(resonanceSystem.getStringState("l4-string-north-branch").amplitude > 0);
        assert.ok(resonanceSystem.getStringState("l4-string-south-branch").amplitude > 0);
      }

      tick(2);
      assert.equal(app.resonanceState, stateMachine.runtime.resonance);

      stateMachine.winLevel();
      stateMachine.advanceFromWin();
    }

    // 7. CAMPAIGN_DONE -> returnToMenu clears active resonance, strings, and couplings
    assert.equal(stateMachine.state, GAME_STATES.CAMPAIGN_DONE);
    stateMachine.returnToMenu();
    assert.equal(stateMachine.state, GAME_STATES.MENU);
    assert.equal(resonanceSystem.stringCount, 0);
    assert.equal(stateMachine.runtime.resonance.explicitCouplingCount, 0);
    assert.equal(stateMachine.runtime.resonance.strings.length, 0);
    assert.equal(stateMachine.runtime.resonance.soundboard.totalEnergy, 0);
    assert.equal(stateMachine.runtime.resonance.soundboard.resonance, 0);
    assert.equal(stateMachine.runtime.resonance.soundboard.isResonant, false);

    // 8. Re-entering Level 1 (uncoupled) after coupled campaign starts with 0 couplings
    stateMachine.startGame();
    tick(1);
    assert.equal(stateMachine.level, 1);
    assert.equal(stateMachine.runtime.resonance.explicitCouplingCount, 0);

    // 9. Victory sustain timer & top-positioned PLAYING HUD checks
    // 9a. MENU banner was centered (y = 326 on 720p), while PLAYING banner is at top (y = 14)
    ctxOps.length = 0;
    tick(1);
    const playingHeading = ctxOps.find(
      (o) => o.op === "fillText" && String(o.args[0]).includes("LEVEL 1 / 7")
    );
    const playingBox = ctxOps.find(
      (o) => o.op === "roundRect" && o.args[1] === 14 && o.args[3] === 68
    );
    assert.ok(playingBox, "PLAYING HUD banner should render at top y = 14");
    assert.ok(playingHeading && playingHeading.args[2] === 14 + 24);

    // 9b. Matching all targets without sufficient resonance (isResonant === false) does NOT win
    const vShard1 = shardManager.getShard("l1-shard-1");
    vShard1.body.setPosition({ x: 640, y: 360 });
    vShard1.body.setVelocity({ x: 0, y: 0 });
    tick(5);
    assert.equal(evaluationState.allMatched, true);
    assert.equal(stateMachine.runtime.resonance.soundboard.isResonant, false);
    assert.equal(stateMachine.runtime.sustainTime, 0);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // 9c. Wait until isResonant === true and accumulate partial sustain, then lose alignment -> resets timer
    while (!stateMachine.runtime.resonance.soundboard.isResonant) {
      tick(1);
    }
    tick(10);
    assert.ok(stateMachine.runtime.sustainTime > 0 && stateMachine.runtime.sustainTime < 0.6);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    vShard1.body.setPosition({ x: 460, y: 360 });
    tick(1);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(stateMachine.runtime.sustainTime, 0);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // 9d. Accumulate partial sustain, then restart -> sustainTime resets to 0
    vShard1.body.setPosition({ x: 640, y: 360 });
    while (stateMachine.runtime.sustainTime < 0.2) {
      tick(1);
    }
    stateMachine.restartCurrentLevel();
    assert.equal(stateMachine.runtime.sustainTime, 0);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // 9e. Sustain both conditions for >= 0.6s -> triggers automatic WON & centers WON banner
    shardManager.getShard("l1-shard-1").body.setPosition({ x: 640, y: 360 });
    while (!stateMachine.runtime.resonance.soundboard.isResonant) {
      tick(1);
    }
    while (stateMachine.runtime.sustainTime < 0.55) {
      assert.equal(stateMachine.state, GAME_STATES.PLAYING);
      tick(1);
    }
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    ctxOps.length = 0;
    while (stateMachine.state === GAME_STATES.PLAYING) {
      tick(1);
    }
    assert.ok(stateMachine.runtime.sustainTime >= 0.6);
    assert.equal(stateMachine.state, GAME_STATES.WON);
    tick(1); // render WON frame
    const wonBox = ctxOps.find(
      (o) => o.op === "roundRect" && o.args[1] === 326 && o.args[3] === 68
    );
    assert.ok(wonBox, "WON overlay banner should remain centered at y = 326");

    // Advancing to Level 2 resets sustainTime to 0
    stateMachine.advanceFromWin();
    assert.equal(stateMachine.level, 2);
    assert.equal(stateMachine.runtime.sustainTime, 0);

    // 9f. Resonance on one string without all targets matched (Level 2 partial match) never wins
    const l2Upper = monochordSystem.getString("l2-string-upper").getPointAtRatio(1 / 3);
    shardManager.getShard("l2-shard-1").body.setPosition(l2Upper);
    tick(90);
    assert.equal(evaluationState.allMatched, false);
    assert.ok(stateMachine.runtime.resonance.strings[0].resonance > 0.7);
    assert.equal(stateMachine.runtime.resonance.soundboard.isResonant, false);
    assert.equal(stateMachine.runtime.sustainTime, 0);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // 10. Tide runtime integration: Level 2 stays calm, Level 4 activates tide, restart & MENU reset cleanly
    assert.equal(stateMachine.runtime.tide.enabled, false);
    assert.equal(stateMachine.runtime.tide.phase, "calm");
    assert.equal(stateMachine.runtime.harmonicIntegrity, 1);

    stateMachine.winLevel();
    stateMachine.advanceFromWin(); // Level 3
    assert.equal(stateMachine.level, 3);
    assert.equal(stateMachine.runtime.tide.enabled, false);

    stateMachine.winLevel();
    stateMachine.advanceFromWin(); // Level 4
    assert.equal(stateMachine.level, 4);
    assert.equal(stateMachine.runtime.tide.enabled, true);
    tick(30); // 0.5s
    assert.equal(stateMachine.runtime.tide.phase, "ebb");
    assert.ok(stateMachine.runtime.tide.normalizedIntensity > 0);
    assert.equal(stateMachine.runtime.harmonicIntegrity, 1);

    stateMachine.restartCurrentLevel();
    assert.equal(stateMachine.runtime.tide.enabled, true);
    assert.equal(stateMachine.runtime.tide.cycleProgress, 0);
    assert.equal(stateMachine.runtime.harmonicIntegrity, 1);

    // Win through Level 7 and return to MENU -> tide clears
    for (let lvl = 4; lvl <= TOTAL_LEVELS; lvl += 1) {
      stateMachine.winLevel();
      stateMachine.advanceFromWin();
    }
    assert.equal(stateMachine.state, GAME_STATES.CAMPAIGN_DONE);
    stateMachine.returnToMenu();
    assert.equal(stateMachine.runtime.tide.enabled, false);
    assert.equal(stateMachine.runtime.tide.phase, "calm");
  } finally {
    loop.stop();
    inputManager.destroy();
  }
});
