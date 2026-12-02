import test from "node:test";
import assert from "node:assert/strict";

import { createAudioEngine } from "./src/audio/audioEngine.js";
import { GAME_STATES, TOTAL_LEVELS } from "./src/core/gameState.js";
import { getLevelConfigForLevel } from "./src/levels/levelConfigs.js";
import {
  CONTROLS_SUMMARY,
  LEVEL_GUIDANCE,
  TUTORIAL_ITEMS,
  buildHudViewModel
} from "./src/ui/hudContent.js";

function createFakeAudioContextClass() {
  const createdOscillators = [];
  const createdGains = [];
  let resumedCount = 0;

  class FakeAudioContext {
    constructor() {
      this.state = "suspended";
      this.currentTime = 0;
      this.destination = { kind: "destination" };
    }

    resume() {
      this.state = "running";
      resumedCount += 1;
      return Promise.resolve();
    }

    createGain() {
      const node = {
        gain: {
          value: 1,
          setValueAtTime(v) {
            this.value = v;
          },
          linearRampToValueAtTime(v) {
            this.value = v;
          },
          exponentialRampToValueAtTime(v) {
            this.value = v;
          }
        },
        connect() {},
        disconnect() {}
      };
      createdGains.push(node);
      return node;
    }

    createOscillator() {
      const osc = {
        type: "sine",
        frequency: {
          value: 440,
          setValueAtTime(v) {
            this.value = v;
          },
          exponentialRampToValueAtTime(v) {
            this.value = v;
          }
        },
        onended: null,
        started: false,
        stopped: false,
        connect() {},
        disconnect() {},
        start() {
          this.started = true;
        },
        stop() {
          this.stopped = true;
          if (typeof this.onended === "function") {
            this.onended();
          }
        }
      };
      createdOscillators.push(osc);
      return osc;
    }
  }

  return {
    FakeAudioContext,
    createdOscillators,
    createdGains,
    getResumedCount: () => resumedCount
  };
}

test("audioEngine falls back gracefully when Web Audio is unavailable or throws", () => {
  const unsupported = createAudioEngine({ AudioContextClass: null });
  assert.equal(unsupported.getState().supported, false);
  assert.equal(unsupported.unlock(), false);
  assert.equal(unsupported.playGrab(), false);
  assert.equal(unsupported.playWin(), false);
  unsupported.stopAll();

  class ThrowingContext {
    constructor() {
      throw new Error("AudioContext blocked");
    }
  }
  const failing = createAudioEngine({ AudioContextClass: ThrowingContext });
  assert.equal(failing.unlock(), false);
  assert.equal(failing.getState().supported, false);
  assert.equal(failing.playCollision(0.5), false);
});

test("audioEngine unlocks on gesture, respects mute/unmute, rate-limits spam, and cleans up on stopAll", () => {
  let clockMs = 1000;
  const fake = createFakeAudioContextClass();
  const engine = createAudioEngine({
    AudioContextClass: fake.FakeAudioContext,
    maxActiveVoices: 4,
    nowMs: () => clockMs
  });

  // Before unlock: no oscillator created
  assert.equal(engine.playGrab(), false);
  assert.equal(fake.createdOscillators.length, 0);

  // Unlock initializes and resumes context
  assert.equal(engine.unlock(), true);
  assert.equal(fake.getResumedCount(), 1);
  assert.equal(engine.getState().unlocked, true);

  // Cooldown prevents per-frame spam
  assert.equal(engine.playCollision(0.8), true);
  assert.equal(engine.playCollision(0.8), false);
  clockMs += 100;
  assert.equal(engine.playCollision(0.8), true);

  // Mute silences master gain and blocks new spawns
  assert.equal(engine.toggleMute(), true);
  assert.equal(engine.isMuted(), true);
  assert.equal(fake.createdGains[0].gain.value, 0);
  clockMs += 200;
  assert.equal(engine.playTargetMatched(1, 0.8), false);

  // Unmute restores gain and allows win/lose/stopAll
  assert.equal(engine.setMuted(false), false);
  assert.equal(fake.createdGains[0].gain.value, 0.35);
  assert.equal(engine.playWin(), true);
  assert.ok(fake.createdOscillators.length > 2);
  engine.stopAll();
  assert.equal(engine.getState().activeVoices, 0);
});

test("hudContent provides guidance for all 7 levels, tutorial visibility/dismissal, and screen summaries", () => {
  assert.equal(Object.keys(LEVEL_GUIDANCE).length, TOTAL_LEVELS);
  assert.ok(TUTORIAL_ITEMS.length >= 4);
  assert.ok(CONTROLS_SUMMARY.includes("R Restart"));
  assert.ok(CONTROLS_SUMMARY.includes("M Mute"));

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const cfg = getLevelConfigForLevel(level);
    const model = buildHudViewModel({
      snapshot: {
        state: GAME_STATES.PLAYING,
        level,
        totalLevels: TOTAL_LEVELS,
        attempt: 1,
        runtime: {
          elapsedTime: 4.2,
          harmonicIntegrity: 0.85,
          tide: cfg.tide.enabled
            ? { enabled: true, phase: "ebb", isWarning: true, secondsToReversal: 1.4 }
            : { enabled: false, phase: "calm", isWarning: false, secondsToReversal: 0 }
        }
      },
      levelConfig: cfg,
      evaluationState: { matchedTargets: 1, totalTargets: 2 },
      audioState: { muted: false },
      tutorialDismissed: false
    });

    assert.equal(model.title, cfg.name);
    assert.ok(model.objective.length > 10);
    assert.equal(model.showTutorial, level === 1);
    assert.equal(model.integrityPct, 85);
    if (level >= 4) {
      assert.ok(model.bannerHeading.includes("REVERSING 1.4s"));
    } else {
      assert.ok(model.bannerHeading.includes("CALM"));
    }
  }

  // Dismissed tutorial stays hidden on Level 1
  const dismissed = buildHudViewModel({
    snapshot: { state: GAME_STATES.PLAYING, level: 1, totalLevels: TOTAL_LEVELS, attempt: 1, runtime: {} },
    tutorialDismissed: true
  });
  assert.equal(dismissed.showTutorial, false);

  // WON, LOST, and CAMPAIGN_DONE screen models
  const wonModel = buildHudViewModel({
    snapshot: {
      state: GAME_STATES.WON,
      level: 3,
      totalLevels: TOTAL_LEVELS,
      attempt: 2,
      runtime: { elapsedTime: 12.5, harmonicIntegrity: 0.9 }
    }
  });
  assert.ok(wonModel.bannerHeading.includes("HARMONIZED"));
  assert.ok(wonModel.bannerDetail.includes("12.5s"));

  const lostModel = buildHudViewModel({
    snapshot: {
      state: GAME_STATES.LOST,
      level: 4,
      totalLevels: TOTAL_LEVELS,
      attempt: 1,
      runtime: { elapsedTime: 22.0, harmonicIntegrity: 0 }
    }
  });
  assert.ok(lostModel.bannerHeading.includes("DISSONANCE"));

  const doneModel = buildHudViewModel({
    snapshot: {
      state: GAME_STATES.CAMPAIGN_DONE,
      level: 7,
      totalLevels: TOTAL_LEVELS,
      attempt: 1,
      runtime: { elapsedTime: 40.0, harmonicIntegrity: 1 }
    }
  });
  assert.equal(doneModel.bannerHeading, "CAMPAIGN COMPLETE");
});
