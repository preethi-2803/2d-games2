import { createGameLoop } from "./core/gameLoop.js";
import { createGameStateMachine, GAME_STATES } from "./core/gameState.js";
import { createInputManager } from "./core/inputManager.js";
import { createViewport } from "./render/viewport.js";
import {
  DEFAULT_ROSE_WINDOW_LAYOUT,
  createRoseWindowRenderer
} from "./render/roseWindowRenderer.js";
import { createGameplayRenderer } from "./render/gameplayRenderer.js";
import { getRoseWindowLayoutForLevel } from "./levels/roseWindowLayouts.js";
import { getLevelConfigForLevel } from "./levels/levelConfigs.js";
import { createPhysicsWorld } from "./physics/physicsWorld.js";
import {
  CONSTRAINT_TYPES,
  createBoxConstraint,
  createConstraintRegistry,
  createHorizontalConstraint,
  createLineConstraint,
  createVerticalConstraint
} from "./physics/constraints.js";
import { createShard } from "./entities/shard.js";
import { createShardManager } from "./entities/shardManager.js";
import { createShardDragController } from "./entities/shardDragController.js";
import { createMonochordString } from "./entities/monochord.js";
import { createMonochordSystem } from "./entities/monochordSystem.js";
import { createResonanceSystem } from "./physics/resonanceSystem.js";
import { createTideSystem, stepHarmonicIntegrity } from "./physics/tideSystem.js";
import { createAudioEngine } from "./audio/audioEngine.js";
import { TUTORIAL_ITEMS, buildHudViewModel } from "./ui/hudContent.js";

/**
 * Draw a concise state-specific overlay banner on top of the rose-window environment.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {{ state: string, level: number, totalLevels: number, attempt: number, runtime: { elapsedTime: number } }} snapshot
 */
function drawStateOverlay(ctx, width, height, snapshot, hudModel = null) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const { state, level, totalLevels, attempt, runtime } = snapshot;
  const model = hudModel || buildHudViewModel({ snapshot });

  let heading = model.bannerHeading;
  let detail = model.bannerDetail;
  let accent = "#e0be78";

  switch (state) {
    case GAME_STATES.MENU:
      heading = "KALEIDO MONOCHORD";
      detail = `${totalLevels} Rose Windows · Press Start Game or Enter to begin`;
      accent = "#e0be78";
      break;
    case GAME_STATES.PLAYING: {
      const tide = runtime.tide;
      const integrity =
        typeof runtime.harmonicIntegrity === "number" ? runtime.harmonicIntegrity : 1;
      const integrityPct = model.integrityPct;
      let tideLabel = "Calm";
      if (tide && tide.enabled) {
        const phaseLabel = String(tide.phase || "calm").toUpperCase();
        tideLabel = tide.isWarning
          ? `${phaseLabel} · REVERSING ${tide.secondsToReversal.toFixed(1)}s`
          : phaseLabel;
      }
      heading = `LEVEL ${level} / ${totalLevels} · ${model.title} · ${tideLabel}`;
      detail = `Targets ${model.matchedTargets}/${model.totalTargets} · Integrity ${integrityPct}% · ${(runtime.elapsedTime || 0).toFixed(1)}s`;
      accent = tide && tide.isWarning ? "#f0b060" : integrity < 0.35 ? "#f08a9d" : "#8cc6ff";
      break;
    }
    case GAME_STATES.WON:
      heading = `LEVEL ${level} / ${totalLevels} HARMONIZED`;
      detail =
        level < totalLevels
          ? `Time ${(runtime.elapsedTime || 0).toFixed(1)}s · Integrity ${model.integrityPct}% · Continue to next window`
          : `Final window harmonized in ${(runtime.elapsedTime || 0).toFixed(1)}s · Continue to complete`;
      accent = "#7be0be";
      break;
    case GAME_STATES.LOST:
      heading = `LEVEL ${level} / ${totalLevels} DISSONANCE`;
      detail = `Integrity depleted after ${(runtime.elapsedTime || 0).toFixed(1)}s (Attempt ${attempt}) · Press Restart or R`;
      accent = "#f08a9d";
      break;
    case GAME_STATES.CAMPAIGN_DONE:
      heading = "CAMPAIGN COMPLETE";
      detail = `All ${totalLevels} rose windows harmonized · Return to Menu to replay`;
      accent = "#e0be78";
      break;
    default:
      return;
  }

  const boxWidth = Math.min(width - 48, 430);
  const boxHeight = 68;
  const boxX = cx - boxWidth * 0.5;
  const boxY =
    state === GAME_STATES.PLAYING
      ? 14
      : Math.max(24, cy - boxHeight * 0.5);

  ctx.save();
  ctx.fillStyle = "rgba(8, 10, 17, 0.82)";
  ctx.strokeStyle = "rgba(224, 190, 120, 0.52)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 10);
  } else {
    ctx.rect(boxX, boxY, boxWidth, boxHeight);
  }
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = accent;
  ctx.font = '600 15px Georgia, "Times New Roman", serif';
  ctx.fillText(heading, cx, boxY + 24);

  ctx.fillStyle = "rgba(242, 236, 225, 0.82)";
  ctx.font = '12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(detail, cx, boxY + 45);

  if (state === GAME_STATES.PLAYING) {
    const integrity =
      typeof runtime.harmonicIntegrity === "number"
        ? Math.min(1, Math.max(0, runtime.harmonicIntegrity))
        : 1;
    const barWidth = Math.min(260, boxWidth - 48);
    const barX = cx - barWidth * 0.5;
    const barY = boxY + 57;
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fillRect(barX, barY, barWidth, 4);
    ctx.fillStyle = integrity < 0.35 ? "#f08a9d" : "#7be0be";
    ctx.fillRect(barX, barY, barWidth * integrity, 4);
  }
  ctx.restore();
}

/**
 * Initialize the responsive DPR-aware Canvas stage and observe size/DPR changes.
 * @param {() => void} onStageResize Callback invoked when stage metrics change
 * @param {ReturnType<typeof createViewport> | null} [viewport=null] Optional viewport coordinator
 */
function initCanvasStage(onStageResize, viewport = null) {
  const stage = document.getElementById("game-stage");
  const canvas = document.getElementById("game-canvas");

  if (!(stage instanceof HTMLElement) || !(canvas instanceof HTMLCanvasElement)) {
    throw new Error("Game stage or canvas element was not found.");
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D rendering context.");
  }

  const metrics = {
    width: 1,
    height: 1,
    dpr: 1
  };

  const syncSize = () => {
    const rect = stage.getBoundingClientRect();
    const cssWidth = Math.max(1, rect.width);
    const cssHeight = Math.max(1, rect.height);
    const dpr = Math.max(1, window.devicePixelRatio || 1);

    const viewportMetrics = viewport ? viewport.resize(cssWidth, cssHeight, dpr) : null;
    const backingWidth = viewportMetrics
      ? viewportMetrics.backingWidth
      : Math.round(cssWidth * dpr);
    const backingHeight = viewportMetrics
      ? viewportMetrics.backingHeight
      : Math.round(cssHeight * dpr);

    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }

    metrics.width = cssWidth;
    metrics.height = cssHeight;
    metrics.dpr = dpr;
    return metrics;
  };

  const handleResize = () => {
    syncSize();
    onStageResize();
  };

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(handleResize);
    observer.observe(stage);
  } else {
    window.addEventListener("resize", handleResize);
  }

  let dprMediaQuery = null;
  const watchDprChange = () => {
    if (dprMediaQuery) {
      dprMediaQuery.removeEventListener("change", handleDprChange);
    }
    dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMediaQuery.addEventListener("change", handleDprChange);
  };
  const handleDprChange = () => {
    handleResize();
    watchDprChange();
  };

  if (typeof window.matchMedia === "function") {
    watchDprChange();
  }

  syncSize();

  return {
    canvas,
    ctx,
    syncSize
  };
}

/**
 * Wire basic header controls to the game state machine.
 * @param {ReturnType<typeof createGameStateMachine>} stateMachine
 */
function initControls(
  stateMachine,
  { audioEngine = null, getHudModel = null, onDismissTutorial = null } = {}
) {
  const statusEl = document.getElementById("state-status");
  const btnStart = document.getElementById("btn-start");
  const btnRestart = document.getElementById("btn-restart");
  const btnNext = document.getElementById("btn-next");
  const btnMenu = document.getElementById("btn-menu");
  const btnMute = document.getElementById("btn-mute");
  const briefObjective = document.getElementById("brief-objective");
  const briefControls = document.getElementById("brief-controls");
  const tutorialPanel = document.getElementById("tutorial-panel");
  const tutorialList = document.getElementById("tutorial-list");
  const btnDismissTutorial = document.getElementById("btn-dismiss-tutorial");

  if (
    !(statusEl instanceof HTMLElement) ||
    !(btnStart instanceof HTMLButtonElement) ||
    !(btnRestart instanceof HTMLButtonElement) ||
    !(btnNext instanceof HTMLButtonElement) ||
    !(btnMenu instanceof HTMLButtonElement)
  ) {
    throw new Error("Required state UI controls were not found.");
  }

  if (tutorialList && typeof document.createElement === "function" && tutorialList.children?.length === 0) {
    for (const item of TUTORIAL_ITEMS) {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = `${item.label}: `;
      li.appendChild(strong);
      li.appendChild(document.createTextNode(item.text));
      tutorialList.appendChild(li);
    }
  }

  const unlockAudio = () => {
    if (audioEngine) {
      audioEngine.unlock();
    }
  };

  btnStart.addEventListener("click", () => {
    unlockAudio();
    stateMachine.startGame();
  });
  btnRestart.addEventListener("click", () => {
    unlockAudio();
    stateMachine.restartCurrentLevel();
  });
  btnNext.addEventListener("click", () => {
    unlockAudio();
    stateMachine.advanceFromWin();
  });
  btnMenu.addEventListener("click", () => {
    unlockAudio();
    stateMachine.returnToMenu();
  });

  if (btnMute instanceof HTMLButtonElement) {
    btnMute.addEventListener("click", () => {
      unlockAudio();
      if (audioEngine) {
        audioEngine.toggleMute();
      }
      syncControls(stateMachine.getSnapshot());
    });
  }

  if (btnDismissTutorial instanceof HTMLButtonElement) {
    btnDismissTutorial.addEventListener("click", () => {
      unlockAudio();
      if (typeof onDismissTutorial === "function") {
        onDismissTutorial();
      }
      syncControls(stateMachine.getSnapshot());
    });
  }

  const syncControls = (snapshot) => {
    const { state, level, totalLevels } = snapshot;
    const hudModel = typeof getHudModel === "function" ? getHudModel(snapshot) : null;
    const titleSuffix = hudModel ? ` · ${hudModel.title}` : "";
    statusEl.textContent =
      state === GAME_STATES.MENU || state === GAME_STATES.CAMPAIGN_DONE
        ? `State: ${state}`
        : `State: ${state} · Level ${level}/${totalLevels}${titleSuffix}`;

    const canStart = state === GAME_STATES.MENU;
    const canRestart = state === GAME_STATES.PLAYING || state === GAME_STATES.LOST;
    const canAdvance = state === GAME_STATES.WON;
    const canReturnMenu = state === GAME_STATES.CAMPAIGN_DONE;

    btnStart.hidden = !canStart;
    btnStart.disabled = !canStart;

    btnRestart.hidden = !canRestart;
    btnRestart.disabled = !canRestart;

    btnNext.hidden = !canAdvance;
    btnNext.disabled = !canAdvance;
    btnNext.textContent =
      level >= totalLevels ? "Complete Campaign" : "Continue / Next Level";

    btnMenu.hidden = !canReturnMenu;
    btnMenu.disabled = !canReturnMenu;

    if (btnMute instanceof HTMLButtonElement && audioEngine) {
      const muted = audioEngine.isMuted();
      btnMute.textContent = muted ? "Sound: Muted" : "Sound: On";
      btnMute.setAttribute("aria-pressed", muted ? "true" : "false");
    }

    if (briefObjective && hudModel) {
      briefObjective.textContent =
        state === GAME_STATES.MENU
          ? "Calibrate stained-glass shards along monochord ratios to harmonize all 7 rose windows."
          : state === GAME_STATES.CAMPAIGN_DONE
            ? "All 7 rose windows harmonized. Return to Menu to replay."
            : `${hudModel.objective} (${hudModel.hint})`;
    }

    if (briefControls && hudModel) {
      briefControls.textContent = hudModel.controls;
    }

    if (tutorialPanel && hudModel) {
      tutorialPanel.hidden = !hudModel.showTutorial;
    }
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("keydown", (event) => {
      if (event.repeat) {
        return;
      }
      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
      if (key === "m") {
        unlockAudio();
        if (audioEngine) {
          audioEngine.toggleMute();
          syncControls(stateMachine.getSnapshot());
        }
      } else if (key === "r") {
        if (
          stateMachine.state === GAME_STATES.PLAYING ||
          stateMachine.state === GAME_STATES.LOST
        ) {
          unlockAudio();
          stateMachine.restartCurrentLevel();
        }
      } else if (key === "enter" || key === " ") {
        if (stateMachine.state === GAME_STATES.MENU) {
          unlockAudio();
          stateMachine.startGame();
        } else if (stateMachine.state === GAME_STATES.WON) {
          unlockAudio();
          stateMachine.advanceFromWin();
        } else if (stateMachine.state === GAME_STATES.CAMPAIGN_DONE) {
          unlockAudio();
          stateMachine.returnToMenu();
        }
      }
    });
  }

  syncControls(stateMachine.getSnapshot());
  return syncControls;
}

/**
 * Normalize a declarative constraint descriptor into a validated physics constraint.
 * @param {object} descriptor
 */
function normalizeConfiguredConstraint(descriptor) {
  if (!descriptor || typeof descriptor !== "object") {
    throw new TypeError("Configured constraint descriptor must be an object.");
  }
  switch (descriptor.type) {
    case CONSTRAINT_TYPES.LINE:
      return createLineConstraint(descriptor);
    case CONSTRAINT_TYPES.BOX:
      return createBoxConstraint(descriptor);
    case "horizontal":
      return createHorizontalConstraint(descriptor);
    case "vertical":
      return createVerticalConstraint(descriptor);
    default:
      throw new RangeError(`Unsupported configured constraint type: ${String(descriptor.type)}.`);
  }
}

/**
 * Track the latest monochord evaluation result and per-tick matched-target changes
 * using reusable collections to avoid per-frame allocations.
 */
export function createMonochordEvaluationTracker() {
  const prevMatchedIds = new Set();
  const matchedTargetIds = new Set();
  const newlyMatchedTargetIds = [];
  const newlyUnmatchedTargetIds = [];

  const state = {
    hasEvaluated: false,
    evaluationCount: 0,
    result: null,
    totalTargets: 0,
    matchedTargets: 0,
    allMatched: false,
    changed: false,
    matchedTargetIds,
    newlyMatchedTargetIds,
    newlyUnmatchedTargetIds
  };

  const reset = () => {
    prevMatchedIds.clear();
    matchedTargetIds.clear();
    newlyMatchedTargetIds.length = 0;
    newlyUnmatchedTargetIds.length = 0;
    state.hasEvaluated = false;
    state.evaluationCount = 0;
    state.result = null;
    state.totalTargets = 0;
    state.matchedTargets = 0;
    state.allMatched = false;
    state.changed = false;
  };

  const record = (evaluationResult) => {
    prevMatchedIds.clear();
    for (const id of matchedTargetIds) {
      prevMatchedIds.add(id);
    }

    matchedTargetIds.clear();
    newlyMatchedTargetIds.length = 0;
    newlyUnmatchedTargetIds.length = 0;

    const strings = evaluationResult.strings;
    for (let i = 0; i < strings.length; i += 1) {
      const targets = strings[i].targets;
      for (let j = 0; j < targets.length; j += 1) {
        const target = targets[j];
        if (target.matched) {
          matchedTargetIds.add(target.targetId);
          if (!prevMatchedIds.has(target.targetId)) {
            newlyMatchedTargetIds.push(target.targetId);
          }
        }
      }
    }

    for (const prevId of prevMatchedIds) {
      if (!matchedTargetIds.has(prevId)) {
        newlyUnmatchedTargetIds.push(prevId);
      }
    }

    state.hasEvaluated = true;
    state.evaluationCount += 1;
    state.result = evaluationResult;
    state.totalTargets = evaluationResult.totalTargets;
    state.matchedTargets = evaluationResult.matchedTargets;
    state.allMatched = evaluationResult.allMatched;
    state.changed =
      newlyMatchedTargetIds.length > 0 || newlyUnmatchedTargetIds.length > 0;

    return state;
  };

  return {
    state,
    reset,
    record
  };
}

export const VICTORY_SUSTAIN_SECONDS = 0.6;

let hasBootstrapped = false;

/**
 * Bootstrap the Canvas stage, state machine, UI controls, and fixed-timestep game loop.
 */
export function bootstrap() {
  if (hasBootstrapped) {
    return;
  }
  hasBootstrapped = true;

  let stageRef = null;
  let loop = null;
  let inputManager = null;
  let dragController = null;
  let syncControls = () => {};
  const viewport = createViewport();
  const roseWindowRenderer = createRoseWindowRenderer();
  const gameplayRenderer = createGameplayRenderer();
  let activeLayoutKey = "default";

  const syncEnvironmentLayout = (snapshot) => {
    const nextLayoutKey =
      snapshot.state === GAME_STATES.MENU ? "default" : `level-${snapshot.level}`;
    if (nextLayoutKey === activeLayoutKey) {
      return;
    }
    roseWindowRenderer.setLayout(
      snapshot.state === GAME_STATES.MENU
        ? DEFAULT_ROSE_WINDOW_LAYOUT
        : getRoseWindowLayoutForLevel(snapshot.level)
    );
    activeLayoutKey = nextLayoutKey;
  };

  let applyLevelConfig = () => {};
  const resonanceSystem = createResonanceSystem();
  const tideSystem = createTideSystem();
  const audioEngine = createAudioEngine();
  let tutorialDismissed = false;
  let activeLevelConfig = null;
  let prevDraggedShardId = null;
  let wasResonant = false;
  let prevState = GAME_STATES.MENU;
  const matchedShardIds = new Set();

  const getHudModel = (snapshot) =>
    buildHudViewModel({
      snapshot,
      levelConfig: activeLevelConfig,
      evaluationState: evaluationTracker.state,
      audioState: audioEngine.getState(),
      tutorialDismissed
    });

  const stateMachine = createGameStateMachine({
    onChange: (snapshot) => {
      syncControls(snapshot);
      syncEnvironmentLayout(snapshot);
      if (snapshot.state === GAME_STATES.PLAYING) {
        if (prevState === GAME_STATES.PLAYING) {
          audioEngine.stopAll();
        }
        applyLevelConfig(snapshot.level);
        syncControls(stateMachine.getSnapshot());
      } else {
        if (dragController) {
          dragController.reset();
        }
        prevDraggedShardId = null;
        wasResonant = false;
        if (snapshot.state === GAME_STATES.WON) {
          audioEngine.playWin();
        } else if (snapshot.state === GAME_STATES.LOST) {
          audioEngine.playLose();
        } else if (snapshot.state === GAME_STATES.MENU) {
          audioEngine.stopAll();
          resonanceSystem.clear();
          tideSystem.clear();
          activeLevelConfig = null;
          stateMachine.runtime.resonance = resonanceSystem.getSnapshot();
          stateMachine.runtime.tide = tideSystem.getSnapshot();
          stateMachine.runtime.tidePhase = 0;
          stateMachine.runtime.harmonicIntegrity = 1;
        }
      }
      prevState = snapshot.state;
    }
  });

  const physicsWorld = createPhysicsWorld();
  stateMachine.registerResetHandler("physics", () => {
    physicsWorld.clear();
  });

  const constraintRegistry = createConstraintRegistry();
  stateMachine.registerResetHandler("constraints", () => {
    constraintRegistry.clear();
  });

  const shardManager = createShardManager({ physicsWorld });
  stateMachine.runtime.shards = shardManager;
  stateMachine.registerResetHandler("shards", ({ runtime }) => {
    if (dragController) {
      dragController.reset();
    }
    shardManager.clear();
    runtime.shards = shardManager;
  });

  const monochordSystem = createMonochordSystem();
  const evaluationTracker = createMonochordEvaluationTracker();
  const activeEvaluationOptions = {
    contactPadding: 0,
    includeStatic: true
  };
  stateMachine.runtime.monochord = monochordSystem;
  stateMachine.runtime.evaluation = evaluationTracker.state;
  stateMachine.registerResetHandler("monochord", ({ runtime }) => {
    monochordSystem.clear();
    gameplayRenderer.clearCache();
    evaluationTracker.reset();
    activeEvaluationOptions.contactPadding = 0;
    activeEvaluationOptions.includeStatic = true;
    runtime.monochord = monochordSystem;
    runtime.evaluation = evaluationTracker.state;
  });

  let sustainTimer = 0;
  let dissonanceHoldTimer = 0;

  stateMachine.runtime.resonance = resonanceSystem.getSnapshot();
  stateMachine.runtime.sustainTime = 0;
  stateMachine.registerResetHandler("resonance", ({ runtime }) => {
    resonanceSystem.reset();
    sustainTimer = 0;
    runtime.sustainTime = 0;
    runtime.resonance = resonanceSystem.getSnapshot();
  });

  stateMachine.runtime.tide = tideSystem.getSnapshot();
  stateMachine.runtime.tidePhase = 0;
  stateMachine.runtime.harmonicIntegrity = 1;
  stateMachine.registerResetHandler("tide", ({ runtime }) => {
    tideSystem.reset();
    dissonanceHoldTimer = 0;
    runtime.tidePhase = 0;
    runtime.harmonicIntegrity = 1;
    runtime.tide = tideSystem.getSnapshot();
  });

  applyLevelConfig = (level) => {
    const config = getLevelConfigForLevel(level);
    activeLevelConfig = config;
    evaluationTracker.reset();
    sustainTimer = 0;
    dissonanceHoldTimer = 0;
    prevDraggedShardId = null;
    wasResonant = false;
    matchedShardIds.clear();
    stateMachine.runtime.sustainTime = 0;
    stateMachine.runtime.harmonicIntegrity = 1;
    stateMachine.runtime.tidePhase = 0;
    activeEvaluationOptions.contactPadding = config.evaluation.contactPadding;
    activeEvaluationOptions.includeStatic = config.evaluation.includeStatic;
    for (const shardConfig of config.shards) {
      const shard = createShard(shardConfig);
      shardManager.addShard(shard);
      if (shardConfig.constraint) {
        constraintRegistry.bindBody(
          shard.body,
          normalizeConfiguredConstraint(shardConfig.constraint)
        );
      }
    }
    if (Array.isArray(config.constraints)) {
      for (const entry of config.constraints) {
        if (!entry || typeof entry !== "object" || typeof entry.shardId !== "string") {
          throw new TypeError("Each configured level constraint must specify a shardId.");
        }
        const shard = shardManager.getShard(entry.shardId);
        if (!shard) {
          throw new Error(
            `Constraint references unknown shard "${entry.shardId}" in level ${config.level}.`
          );
        }
        constraintRegistry.bindBody(
          shard.body,
          normalizeConfiguredConstraint(entry.constraint ?? entry)
        );
      }
    }
    for (const stringConfig of config.strings) {
      monochordSystem.addString(createMonochordString(stringConfig));
    }
    resonanceSystem.loadStrings(monochordSystem);
    resonanceSystem.setExplicitCouplings(config.couplings ?? []);
    stateMachine.runtime.resonance = resonanceSystem.getSnapshot();
    tideSystem.configure(config.tide ?? { enabled: false });
    stateMachine.runtime.tide = tideSystem.getSnapshot();
    return config;
  };

  syncControls = initControls(stateMachine, {
    audioEngine,
    getHudModel,
    onDismissTutorial: () => {
      tutorialDismissed = true;
    }
  });

  /**
   * Advance gameplay runtime only while in PLAYING state.
   * @param {number} deltaTime Fixed simulation step in seconds
   */
  const update = (deltaTime) => {
    if (stateMachine.state !== GAME_STATES.PLAYING) {
      return;
    }
    stateMachine.runtime.elapsedTime += deltaTime;
    if (inputManager && inputManager.isPointerDown(0)) {
      audioEngine.unlock();
    }
    if (dragController) {
      dragController.update(deltaTime);
      const nextDraggedId = dragController.draggedShard ? dragController.draggedShard.id : null;
      if (!prevDraggedShardId && nextDraggedId) {
        audioEngine.playGrab();
      } else if (prevDraggedShardId && !nextDraggedId) {
        const releasedShard = shardManager.getShard(prevDraggedShardId);
        const vel = releasedShard ? releasedShard.body.velocity : { x: 0, y: 0 };
        audioEngine.playRelease(Math.hypot(vel.x, vel.y));
      }
      prevDraggedShardId = nextDraggedId;
    }
    const tideSnapshot = tideSystem.update(deltaTime, shardManager, { matchedShardIds });
    stateMachine.runtime.tide = tideSnapshot;
    stateMachine.runtime.tidePhase = tideSnapshot.cycleProgress;
    const stepResult = physicsWorld.step(deltaTime);
    if (stepResult.collisions.length > 0) {
      let maxSpeed = 0;
      for (let i = 0; i < stepResult.collisions.length; i += 1) {
        const c = stepResult.collisions[i];
        const dvx = c.bodyA.velocity.x - c.bodyB.velocity.x;
        const dvy = c.bodyA.velocity.y - c.bodyB.velocity.y;
        const rel = Math.hypot(dvx, dvy);
        if (rel > maxSpeed) {
          maxSpeed = rel;
        }
      }
      if (maxSpeed > 15) {
        audioEngine.playCollision(Math.min(1, maxSpeed / 260));
      }
    }
    const constraintResult = constraintRegistry.applyAll();
    const evaluationResult = monochordSystem.evaluate(
      shardManager,
      activeEvaluationOptions
    );
    evaluationTracker.record(evaluationResult);
    matchedShardIds.clear();
    for (let i = 0; i < evaluationResult.strings.length; i += 1) {
      const targets = evaluationResult.strings[i].targets;
      for (let j = 0; j < targets.length; j += 1) {
        if (targets[j].matched && targets[j].shardId) {
          matchedShardIds.add(targets[j].shardId);
        }
      }
    }
    stateMachine.runtime.resonance = resonanceSystem.update(deltaTime, {
      shardsOrManager: shardManager,
      evaluationResult,
      contactPadding: activeEvaluationOptions.contactPadding,
      includeStatic: activeEvaluationOptions.includeStatic,
      collisions: stepResult.collisions,
      constraintResults: constraintResult.results
    });

    const soundboard = resonanceSystem.getSoundboardState();
    if (evaluationTracker.state.newlyMatchedTargetIds.length > 0) {
      audioEngine.playTargetMatched(evaluationTracker.state.matchedTargets, soundboard.resonance);
    }
    if (!wasResonant && soundboard.isResonant) {
      audioEngine.playResonanceCue({
        resonance: soundboard.resonance,
        dissonance: soundboard.dissonance
      });
    }
    wasResonant = Boolean(soundboard.isResonant);

    const integrityStep = stepHarmonicIntegrity({
      integrity: stateMachine.runtime.harmonicIntegrity,
      dissonanceHoldTime: dissonanceHoldTimer,
      deltaTime,
      allMatched: evaluationTracker.state.allMatched,
      soundboard,
      tideState: tideSnapshot
    });
    dissonanceHoldTimer = integrityStep.dissonanceHoldTime;
    stateMachine.runtime.harmonicIntegrity = integrityStep.harmonicIntegrity;

    if (evaluationTracker.state.allMatched && soundboard.isResonant) {
      sustainTimer += deltaTime;
      stateMachine.runtime.sustainTime = sustainTimer;
      if (sustainTimer >= VICTORY_SUSTAIN_SECONDS) {
        stateMachine.winLevel();
      }
    } else {
      if (sustainTimer !== 0) {
        sustainTimer = 0;
        stateMachine.runtime.sustainTime = 0;
      }
      if (integrityStep.isDepleted) {
        stateMachine.loseLevel();
      }
    }
  };

  /**
   * Render the current frame using the fixed-timestep interpolation alpha.
   * @param {number} interpolationAlpha Blend factor in [0, 1] between simulation steps
   */
  const render = (interpolationAlpha) => {
    void interpolationAlpha;
    if (!stageRef) {
      return;
    }
    const { width, height } = stageRef.syncSize();
    roseWindowRenderer.render(stageRef.ctx, viewport);
    gameplayRenderer.render(stageRef.ctx, viewport, {
      shardManager,
      monochordSystem,
      evaluationState: evaluationTracker.state,
      resonanceState: stateMachine.runtime.resonance,
      tideState: stateMachine.runtime.tide
    });
    viewport.applyScreenTransform(stageRef.ctx);
    const snapshot = stateMachine.getSnapshot();
    drawStateOverlay(stageRef.ctx, width, height, snapshot, getHudModel(snapshot));
  };

  stageRef = initCanvasStage(() => {
    const alpha = loop ? loop.interpolationAlpha : 0;
    render(alpha);
  }, viewport);

  inputManager = createInputManager({
    canvas: stageRef.canvas
  });
  inputManager.init();

  dragController = createShardDragController({
    shardManager,
    inputManager,
    viewport
  });

  loop = createGameLoop({
    update,
    render
  });

  render(0);
  loop.start();

  return {
    stateMachine,
    loop,
    inputManager,
    viewport,
    roseWindowRenderer,
    gameplayRenderer,
    physicsWorld,
    constraintRegistry,
    shardManager,
    dragController,
    monochordSystem,
    evaluationState: evaluationTracker.state,
    resonanceSystem,
    audioEngine,
    getHudModel: () => getHudModel(stateMachine.getSnapshot()),
    get resonanceState() {
      return stateMachine.runtime.resonance;
    }
  };
}

if (typeof document !== "undefined") {
  bootstrap();
}
