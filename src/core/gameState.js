export const TOTAL_LEVELS = 7;

export const GAME_STATES = Object.freeze({
  MENU: "MENU",
  PLAYING: "PLAYING",
  WON: "WON",
  LOST: "LOST",
  CAMPAIGN_DONE: "CAMPAIGN_DONE"
});

const ALLOWED_TRANSITIONS = Object.freeze({
  [GAME_STATES.MENU]: new Set([GAME_STATES.PLAYING]),
  [GAME_STATES.PLAYING]: new Set([GAME_STATES.WON, GAME_STATES.LOST]),
  [GAME_STATES.WON]: new Set([GAME_STATES.PLAYING, GAME_STATES.CAMPAIGN_DONE]),
  [GAME_STATES.LOST]: new Set([GAME_STATES.PLAYING]),
  [GAME_STATES.CAMPAIGN_DONE]: new Set([GAME_STATES.MENU])
});

/**
 * Create the baseline runtime container reset at level start/restart.
 * Future gameplay subsystems plug into this structure via reset handlers.
 */
function createBaselineRuntime() {
  return {
    elapsedTime: 0,
    shards: null,
    monochord: null,
    tidePhase: 0,
    harmonicIntegrity: 1,
    transientEvents: []
  };
}

/**
 * Create a modular finite-state machine for G1648 – Kaleido Monochord.
 *
 * @param {object} [options]
 * @param {number} [options.totalLevels=7] Number of levels in the campaign
 * @param {(snapshot: object) => void} [options.onChange] Optional state change listener
 */
export function createGameStateMachine({ totalLevels = TOTAL_LEVELS, onChange = null } = {}) {
  if (!Number.isInteger(totalLevels) || totalLevels < 1) {
    throw new RangeError("totalLevels must be an integer >= 1.");
  }

  let currentState = GAME_STATES.MENU;
  let currentLevel = 1;
  let attemptCount = 0;
  let runtime = createBaselineRuntime();
  const resetHandlers = new Map();

  const getSnapshot = () => ({
    state: currentState,
    level: currentLevel,
    totalLevels,
    attempt: attemptCount,
    runtime
  });

  const notifyChange = () => {
    if (typeof onChange === "function") {
      onChange(getSnapshot());
    }
  };

  /**
   * Reset the current level's runtime state and run registered subsystem reset handlers.
   */
  const resetLevelRuntime = () => {
    runtime = createBaselineRuntime();
    const context = {
      level: currentLevel,
      totalLevels,
      attempt: attemptCount,
      runtime
    };
    for (const resetFn of resetHandlers.values()) {
      resetFn(context);
    }
    return runtime;
  };

  /**
   * Attempt a controlled transition to targetState.
   * Rejects transitions that violate the allowed state graph or level bounds.
   *
   * @param {string} targetState
   * @returns {{ ok: boolean, state: string, level: number, reason?: string }}
   */
  const transitionTo = (targetState) => {
    if (!Object.hasOwn(ALLOWED_TRANSITIONS, targetState)) {
      return {
        ok: false,
        state: currentState,
        level: currentLevel,
        reason: `Unknown game state: ${String(targetState)}`
      };
    }

    const allowedTargets = ALLOWED_TRANSITIONS[currentState];
    if (!allowedTargets.has(targetState)) {
      return {
        ok: false,
        state: currentState,
        level: currentLevel,
        reason: `Invalid transition: ${currentState} -> ${targetState}`
      };
    }

    if (currentState === GAME_STATES.WON && targetState === GAME_STATES.PLAYING) {
      if (currentLevel >= totalLevels) {
        return {
          ok: false,
          state: currentState,
          level: currentLevel,
          reason: `Cannot advance past level ${totalLevels}; campaign is complete.`
        };
      }
      currentLevel += 1;
      attemptCount = 1;
      resetLevelRuntime();
    } else if (currentState === GAME_STATES.WON && targetState === GAME_STATES.CAMPAIGN_DONE) {
      if (currentLevel < totalLevels) {
        return {
          ok: false,
          state: currentState,
          level: currentLevel,
          reason: `Cannot complete campaign at level ${currentLevel} of ${totalLevels}.`
        };
      }
    } else if (currentState === GAME_STATES.MENU && targetState === GAME_STATES.PLAYING) {
      currentLevel = 1;
      attemptCount = 1;
      resetLevelRuntime();
    } else if (currentState === GAME_STATES.LOST && targetState === GAME_STATES.PLAYING) {
      attemptCount += 1;
      resetLevelRuntime();
    } else if (currentState === GAME_STATES.CAMPAIGN_DONE && targetState === GAME_STATES.MENU) {
      currentLevel = 1;
      attemptCount = 0;
      resetLevelRuntime();
    }

    currentState = targetState;
    notifyChange();
    return {
      ok: true,
      state: currentState,
      level: currentLevel
    };
  };

  /**
   * Register a subsystem reset callback invoked whenever level runtime resets.
   *
   * @param {string} id Unique subsystem identifier
   * @param {(context: { level: number, totalLevels: number, attempt: number, runtime: object }) => void} resetFn
   * @returns {() => void} Unregister function
   */
  const registerResetHandler = (id, resetFn) => {
    if (typeof id !== "string" || id.length === 0) {
      throw new TypeError("registerResetHandler requires a non-empty string id.");
    }
    if (typeof resetFn !== "function") {
      throw new TypeError("registerResetHandler requires a reset function.");
    }
    resetHandlers.set(id, resetFn);
    return () => {
      resetHandlers.delete(id);
    };
  };

  /**
   * Restart the current level's runtime state.
   * Allowed in PLAYING (in-place reset) and LOST (LOST -> PLAYING).
   */
  const restartCurrentLevel = () => {
    if (currentState === GAME_STATES.LOST) {
      return transitionTo(GAME_STATES.PLAYING);
    }
    if (currentState === GAME_STATES.PLAYING) {
      attemptCount += 1;
      resetLevelRuntime();
      notifyChange();
      return {
        ok: true,
        state: currentState,
        level: currentLevel
      };
    }
    return {
      ok: false,
      state: currentState,
      level: currentLevel,
      reason: `Cannot restart level while in state ${currentState}.`
    };
  };

  return {
    get state() {
      return currentState;
    },
    get level() {
      return currentLevel;
    },
    get totalLevels() {
      return totalLevels;
    },
    get attempt() {
      return attemptCount;
    },
    get runtime() {
      return runtime;
    },
    getSnapshot,
    transitionTo,
    resetLevelRuntime,
    registerResetHandler,
    startGame: () => transitionTo(GAME_STATES.PLAYING),
    winLevel: () => transitionTo(GAME_STATES.WON),
    loseLevel: () => transitionTo(GAME_STATES.LOST),
    advanceFromWin: () =>
      currentLevel >= totalLevels
        ? transitionTo(GAME_STATES.CAMPAIGN_DONE)
        : transitionTo(GAME_STATES.PLAYING),
    restartCurrentLevel,
    returnToMenu: () => transitionTo(GAME_STATES.MENU)
  };
}
