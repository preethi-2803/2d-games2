import test from "node:test";
import assert from "node:assert/strict";

import { GAME_STATES } from "./src/core/gameState.js";
import { getLevelConfigForLevel } from "./src/levels/levelConfigs.js";
import { createMonochordEvaluationTracker, bootstrap } from "./src/main.js";

function makeEvalResult(entries) {
  let totalTargets = 0;
  let matchedTargets = 0;
  const strings = entries.map((entry) => {
    const targets = entry.targets.map((t) => {
      totalTargets += 1;
      if (t.matched) {
        matchedTargets += 1;
      }
      return {
        targetId: t.id,
        numerator: 1,
        denominator: 2,
        targetRatio: 0.5,
        tolerance: 0.02,
        matched: t.matched,
        shardId: t.matched ? "s1" : null,
        actualRatio: t.matched ? 0.5 : null,
        ratioError: t.matched ? 0 : null,
        perpendicularDistance: t.matched ? 0 : null
      };
    });
    return {
      stringId: entry.stringId,
      totalTargets: targets.length,
      matchedCount: targets.filter((t) => t.matched).length,
      unmatchedCount: targets.filter((t) => !t.matched).length,
      isAligned: targets.length > 0 && targets.every((t) => t.matched),
      targets,
      unmatchedTargetIds: targets.filter((t) => !t.matched).map((t) => t.targetId)
    };
  });

  return {
    stringCount: strings.length,
    totalTargets,
    matchedTargets,
    unmatchedTargets: totalTargets - matchedTargets,
    allMatched: totalTargets > 0 && matchedTargets === totalTargets,
    strings
  };
}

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
    constructor(id) {
      super(id);
      this.width = 1280;
      this.height = 720;
    }
    getContext() {
      const noop = () => {};
      return {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        lineCap: "butt",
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
        roundRect: noop,
        rect: noop,
        save: noop,
        restore: noop,
        fillText: noop
      };
    }
  }

  const elements = new Map([
    ["game-stage", new StubHTMLElement("game-stage")],
    ["game-canvas", new StubHTMLCanvasElement("game-canvas")],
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

test("createMonochordEvaluationTracker detects matched-target changes and reuses containers without allocation churn", () => {
  const tracker = createMonochordEvaluationTracker();
  const { state } = tracker;
  const {
    matchedTargetIds,
    newlyMatchedTargetIds,
    newlyUnmatchedTargetIds
  } = state;

  assert.equal(state.hasEvaluated, false);
  assert.equal(state.evaluationCount, 0);
  assert.equal(state.result, null);
  assert.equal(state.changed, false);

  // Tick 1: neither target matched
  tracker.record(
    makeEvalResult([
      { stringId: "s1", targets: [{ id: "t1", matched: false }] },
      { stringId: "s2", targets: [{ id: "t2", matched: false }] }
    ])
  );
  assert.equal(state.hasEvaluated, true);
  assert.equal(state.evaluationCount, 1);
  assert.equal(state.allMatched, false);
  assert.equal(state.changed, false);
  assert.equal(state.matchedTargetIds, matchedTargetIds);
  assert.equal(state.newlyMatchedTargetIds, newlyMatchedTargetIds);
  assert.equal(state.newlyUnmatchedTargetIds, newlyUnmatchedTargetIds);

  // Tick 2: both targets matched simultaneously
  tracker.record(
    makeEvalResult([
      { stringId: "s1", targets: [{ id: "t1", matched: true }] },
      { stringId: "s2", targets: [{ id: "t2", matched: true }] }
    ])
  );
  assert.equal(state.changed, true);
  assert.equal(state.allMatched, true);
  assert.equal(state.matchedTargets, 2);
  assert.deepEqual(state.newlyMatchedTargetIds, ["t1", "t2"]);
  assert.deepEqual(state.newlyUnmatchedTargetIds, []);
  assert.deepEqual(Array.from(state.matchedTargetIds), ["t1", "t2"]);

  // Tick 3: steady state (same targets stay matched -> changed === false)
  tracker.record(
    makeEvalResult([
      { stringId: "s1", targets: [{ id: "t1", matched: true }] },
      { stringId: "s2", targets: [{ id: "t2", matched: true }] }
    ])
  );
  assert.equal(state.changed, false);
  assert.deepEqual(state.newlyMatchedTargetIds, []);
  assert.deepEqual(state.newlyUnmatchedTargetIds, []);

  // Tick 4: one target lost
  tracker.record(
    makeEvalResult([
      { stringId: "s1", targets: [{ id: "t1", matched: false }] },
      { stringId: "s2", targets: [{ id: "t2", matched: true }] }
    ])
  );
  assert.equal(state.changed, true);
  assert.equal(state.allMatched, false);
  assert.equal(state.matchedTargets, 1);
  assert.deepEqual(state.newlyMatchedTargetIds, []);
  assert.deepEqual(state.newlyUnmatchedTargetIds, ["t1"]);

  // Reset clears everything in place
  tracker.reset();
  assert.equal(state.hasEvaluated, false);
  assert.equal(state.evaluationCount, 0);
  assert.equal(state.result, null);
  assert.equal(state.allMatched, false);
  assert.equal(state.changed, false);
  assert.equal(state.matchedTargetIds.size, 0);
  assert.equal(state.matchedTargetIds, matchedTargetIds);
});

test("runtime PLAYING loop evaluates post-constraint positions, handles restarts/level changes, and withholds victory", () => {
  const { stepFrames } = installDomStubs();
  const app = bootstrap();
  const {
    stateMachine,
    loop,
    inputManager,
    shardManager,
    monochordSystem,
    evaluationState
  } = app;

  try {
    // MENU does not run gameplay evaluation
    assert.equal(stateMachine.state, GAME_STATES.MENU);
    stepFrames([0, 17, 34]);
    assert.equal(evaluationState.hasEvaluated, false);
    assert.equal(evaluationState.result, null);

    // Start Level 1: shard starts off-target (440, 360)
    stateMachine.startGame();
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);
    stepFrames([51, 68]);

    assert.equal(evaluationState.hasEvaluated, true);
    assert.equal(evaluationState.totalTargets, 1);
    assert.equal(evaluationState.matchedTargets, 0);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(evaluationState.changed, false);
    assert.equal(stateMachine.runtime.evaluation, evaluationState);

    const l1Shard = shardManager.getShard("l1-shard-1");
    assert.deepEqual(l1Shard.body.position, { x: 440, y: 360 });

    // Place shard off-channel vertically at x = 640 (target 1:2 x) so constraintRegistry
    // must snap y back to 360 BEFORE monochordSystem.evaluate() runs in update().
    l1Shard.body.setPosition({ x: 640, y: 450 });
    stepFrames([85]);

    assert.deepEqual(l1Shard.body.position, { x: 640, y: 360 });
    assert.equal(evaluationState.matchedTargets, 1);
    assert.equal(evaluationState.allMatched, true);
    assert.equal(evaluationState.changed, true);
    assert.deepEqual(evaluationState.newlyMatchedTargetIds, ["l1-target-half"]);
    assert.deepEqual(evaluationState.newlyUnmatchedTargetIds, []);
    // Must not declare victory automatically
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // Evaluation is read-only / deterministic across subsequent frames
    const countBefore = evaluationState.evaluationCount;
    stepFrames([102]);
    assert.equal(evaluationState.evaluationCount, countBefore + 1);
    assert.deepEqual(l1Shard.body.position, { x: 640, y: 360 });
    assert.equal(evaluationState.allMatched, true);
    assert.equal(evaluationState.changed, false);

    // Move shard away from target -> detects unmatched target change
    l1Shard.body.setPosition({ x: 420, y: 360 });
    stepFrames([119]);
    assert.equal(evaluationState.matchedTargets, 0);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(evaluationState.changed, true);
    assert.deepEqual(evaluationState.newlyUnmatchedTargetIds, ["l1-target-half"]);

    // Move back to target, then restart -> previous evaluation state clears immediately
    l1Shard.body.setPosition({ x: 640, y: 360 });
    stepFrames([136]);
    assert.equal(evaluationState.allMatched, true);

    stateMachine.restartCurrentLevel();
    assert.equal(evaluationState.hasEvaluated, false);
    assert.equal(evaluationState.evaluationCount, 0);
    assert.equal(evaluationState.result, null);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(evaluationState.changed, false);
    assert.equal(evaluationState.matchedTargetIds.size, 0);

    stepFrames([153]);
    assert.equal(evaluationState.hasEvaluated, true);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(evaluationState.changed, false);

    // Advance to Level 2 (2 strings, 2 simultaneous targets)
    stateMachine.winLevel();
    stateMachine.advanceFromWin();
    assert.equal(stateMachine.level, 2);
    assert.equal(evaluationState.hasEvaluated, false);
    assert.equal(evaluationState.result, null);

    stepFrames([170]);
    assert.equal(evaluationState.totalTargets, 2);
    assert.equal(evaluationState.matchedTargets, 0);
    assert.equal(evaluationState.allMatched, false);

    // Match upper target (1:3 on upper string) first
    const upperTargetPos = monochordSystem
      .getString("l2-string-upper")
      .getPointAtRatio(1 / 3);
    const lowerTargetPos = monochordSystem
      .getString("l2-string-lower")
      .getPointAtRatio(2 / 3);
    shardManager.getShard("l2-shard-1").body.setPosition(upperTargetPos);
    stepFrames([187]);

    assert.equal(evaluationState.matchedTargets, 1);
    assert.equal(evaluationState.allMatched, false);
    assert.equal(evaluationState.changed, true);
    assert.deepEqual(evaluationState.newlyMatchedTargetIds, ["l2-target-upper-third"]);

    // Match lower target simultaneously -> allMatched true, stays PLAYING
    shardManager.getShard("l2-shard-2").body.setPosition(lowerTargetPos);
    stepFrames([204]);
    assert.equal(evaluationState.matchedTargets, 2);
    assert.equal(evaluationState.allMatched, true);
    assert.equal(evaluationState.changed, true);
    assert.deepEqual(evaluationState.newlyMatchedTargetIds, ["l2-target-lower-two-thirds"]);
    assert.equal(stateMachine.state, GAME_STATES.PLAYING);

    // Advance to Level 3 and verify static anchor shard cannot satisfy targets (includeStatic: false)
    stateMachine.winLevel();
    stateMachine.advanceFromWin();
    assert.equal(stateMachine.level, 3);
    const l3Config = getLevelConfigForLevel(3);
    assert.equal(l3Config.evaluation.includeStatic, false);
    const l3TargetPos = monochordSystem
      .getString("l3-string-diagonal")
      .getPointAtRatio(1 / 3);
    shardManager.getShard("l3-shard-anchor").body.setPosition(l3TargetPos);
    stepFrames([221]);
    assert.equal(evaluationState.matchedTargets, 0);
    assert.equal(evaluationState.allMatched, false);
  } finally {
    loop.stop();
    inputManager.destroy();
  }
});
