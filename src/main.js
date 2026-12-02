import { createGameLoop } from "./core/gameLoop.js";
import { createGameStateMachine, GAME_STATES } from "./core/gameState.js";
import { createInputManager } from "./core/inputManager.js";
import { createViewport } from "./render/viewport.js";
import { createPhysicsWorld } from "./physics/physicsWorld.js";
import { createConstraintRegistry } from "./physics/constraints.js";
import { createShardManager } from "./entities/shardManager.js";
import { createShardDragController } from "./entities/shardDragController.js";
import { createMonochordSystem } from "./entities/monochordSystem.js";

const STAINED_GLASS_PALETTE = [
  "rgba(196, 54, 88, 0.62)",
  "rgba(54, 118, 206, 0.62)",
  "rgba(222, 178, 86, 0.62)",
  "rgba(42, 152, 126, 0.62)",
  "rgba(142, 82, 194, 0.62)",
  "rgba(208, 104, 64, 0.62)"
];

const LEAD_STROKE = "rgba(224, 190, 120, 0.72)";
const LEAD_DARK = "#0c0e16";

/**
 * Draw a static cathedral rose-window calibration frame to verify Canvas
 * coordinates, aspect ratio, and device-pixel-ratio scaling.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width CSS pixel width of the canvas
 * @param {number} height CSS pixel height of the canvas
 * @param {number} dpr Current device pixel ratio
 */
function drawCalibrationFrame(ctx, width, height, dpr) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  const outerRadius = Math.max(24, minDim * 0.36);

  ctx.clearRect(0, 0, width, height);

  // Subtle cathedral backdrop glow
  const backdrop = ctx.createRadialGradient(
    cx,
    cy,
    outerRadius * 0.08,
    cx,
    cy,
    Math.max(width, height) * 0.65
  );
  backdrop.addColorStop(0, "rgba(38, 52, 88, 0.34)");
  backdrop.addColorStop(0.55, "rgba(15, 20, 34, 0.78)");
  backdrop.addColorStop(1, "rgba(7, 9, 15, 1)");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  // Outer stained-glass petal ring (12 sectors)
  const sectors = 12;
  const step = (Math.PI * 2) / sectors;
  const innerRing = outerRadius * 0.42;

  for (let i = 0; i < sectors; i += 1) {
    const startAngle = i * step - Math.PI / 2;
    const endAngle = startAngle + step;

    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, startAngle, endAngle);
    ctx.arc(cx, cy, innerRing, endAngle, startAngle, true);
    ctx.closePath();

    ctx.fillStyle = STAINED_GLASS_PALETTE[i % STAINED_GLASS_PALETTE.length];
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = LEAD_DARK;
    ctx.stroke();
  }

  // Concentric rose-window leadwork rings
  const ringFactors = [1.06, 1, 0.72, 0.42, 0.16];
  for (const factor of ringFactors) {
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius * factor, 0, Math.PI * 2);
    ctx.lineWidth = factor === 1 ? 2.5 : 1.25;
    ctx.strokeStyle = factor === 1.06 ? "rgba(224, 190, 120, 0.3)" : LEAD_STROKE;
    ctx.stroke();
  }

  // Radial symmetry spokes
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = LEAD_STROKE;
  for (let i = 0; i < sectors; i += 1) {
    const angle = i * step - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(
      cx + Math.cos(angle) * (outerRadius * 0.16),
      cy + Math.sin(angle) * (outerRadius * 0.16)
    );
    ctx.lineTo(cx + Math.cos(angle) * outerRadius, cy + Math.sin(angle) * outerRadius);
    ctx.stroke();
  }

  // Static horizontal calibration reference line
  const chordHalfSpan = outerRadius * 1.18;
  ctx.beginPath();
  ctx.moveTo(cx - chordHalfSpan, cy);
  ctx.lineTo(cx + chordHalfSpan, cy);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(242, 236, 225, 0.75)";
  ctx.stroke();

  // Static calibration markers along the reference axis
  const nodeOffsets = [-1, -0.5, 0, 0.5, 1];
  for (const offset of nodeOffsets) {
    const nx = cx + chordHalfSpan * offset;
    ctx.beginPath();
    ctx.arc(nx, cy, offset === 0 ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = offset === 0 ? "#e0be78" : "#f2ece1";
    ctx.fill();
  }

  // Corner registration ticks
  const inset = 18;
  const tickLen = 14;
  ctx.strokeStyle = "rgba(224, 190, 120, 0.45)";
  ctx.lineWidth = 1.25;
  const corners = [
    [inset, inset, 1, 1],
    [width - inset, inset, -1, 1],
    [inset, height - inset, 1, -1],
    [width - inset, height - inset, -1, -1]
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * tickLen);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * tickLen, y);
    ctx.stroke();
  }

  // Subtle calibration readout
  ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.fillStyle = "rgba(242, 236, 225, 0.65)";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(
    `CALIBRATION FRAME · ${Math.round(width)}×${Math.round(height)} CSS px @ ${dpr.toFixed(2)}x DPR`,
    cx,
    height - 14
  );
}

/**
 * Draw a concise state-specific overlay banner on top of the calibration backdrop.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {{ state: string, level: number, totalLevels: number, attempt: number, runtime: { elapsedTime: number } }} snapshot
 */
function drawStateOverlay(ctx, width, height, snapshot) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const { state, level, totalLevels, attempt, runtime } = snapshot;

  let heading = "";
  let detail = "";
  let accent = "#e0be78";

  switch (state) {
    case GAME_STATES.MENU:
      heading = "KALEIDO MONOCHORD";
      detail = `${totalLevels} Rose Windows · Press Start Game to begin`;
      accent = "#e0be78";
      break;
    case GAME_STATES.PLAYING:
      heading = `LEVEL ${level} / ${totalLevels}`;
      detail = `Attempt ${attempt} · Elapsed ${runtime.elapsedTime.toFixed(1)}s`;
      accent = "#8cc6ff";
      break;
    case GAME_STATES.WON:
      heading = `LEVEL ${level} / ${totalLevels} HARMONIZED`;
      detail =
        level < totalLevels
          ? "Continue to the next rose window"
          : "Final rose window harmonized · Continue to complete campaign";
      accent = "#7be0be";
      break;
    case GAME_STATES.LOST:
      heading = `LEVEL ${level} / ${totalLevels} DISSONANCE`;
      detail = "Press Restart to reset the current level";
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
  const boxY = Math.max(24, cy - boxHeight * 0.5);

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
  ctx.fillText(detail, cx, boxY + 47);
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
function initControls(stateMachine) {
  const statusEl = document.getElementById("state-status");
  const btnStart = document.getElementById("btn-start");
  const btnRestart = document.getElementById("btn-restart");
  const btnNext = document.getElementById("btn-next");
  const btnMenu = document.getElementById("btn-menu");

  if (
    !(statusEl instanceof HTMLElement) ||
    !(btnStart instanceof HTMLButtonElement) ||
    !(btnRestart instanceof HTMLButtonElement) ||
    !(btnNext instanceof HTMLButtonElement) ||
    !(btnMenu instanceof HTMLButtonElement)
  ) {
    throw new Error("Required state UI controls were not found.");
  }

  btnStart.addEventListener("click", () => {
    stateMachine.startGame();
  });
  btnRestart.addEventListener("click", () => {
    stateMachine.restartCurrentLevel();
  });
  btnNext.addEventListener("click", () => {
    stateMachine.advanceFromWin();
  });
  btnMenu.addEventListener("click", () => {
    stateMachine.returnToMenu();
  });

  const syncControls = (snapshot) => {
    const { state, level, totalLevels } = snapshot;
    statusEl.textContent =
      state === GAME_STATES.MENU || state === GAME_STATES.CAMPAIGN_DONE
        ? `State: ${state}`
        : `State: ${state} · Level ${level}/${totalLevels}`;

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
  };

  syncControls(stateMachine.getSnapshot());
  return syncControls;
}

let hasBootstrapped = false;

/**
 * Bootstrap the Canvas stage, state machine, UI controls, and fixed-timestep game loop.
 */
function bootstrap() {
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

  const stateMachine = createGameStateMachine({
    onChange: (snapshot) => {
      syncControls(snapshot);
      if (dragController && snapshot.state !== GAME_STATES.PLAYING) {
        dragController.reset();
      }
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
  stateMachine.runtime.monochord = monochordSystem;
  stateMachine.registerResetHandler("monochord", ({ runtime }) => {
    monochordSystem.clear();
    runtime.monochord = monochordSystem;
  });

  syncControls = initControls(stateMachine);

  /**
   * Advance gameplay runtime only while in PLAYING state.
   * @param {number} deltaTime Fixed simulation step in seconds
   */
  const update = (deltaTime) => {
    if (stateMachine.state !== GAME_STATES.PLAYING) {
      return;
    }
    stateMachine.runtime.elapsedTime += deltaTime;
    if (dragController) {
      dragController.update(deltaTime);
    }
    physicsWorld.step(deltaTime);
    constraintRegistry.applyAll();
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
    const { width, height, dpr } = stageRef.syncSize();
    viewport.applyScreenTransform(stageRef.ctx);
    drawCalibrationFrame(stageRef.ctx, width, height, dpr);
    drawStateOverlay(stageRef.ctx, width, height, stateMachine.getSnapshot());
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
    physicsWorld,
    constraintRegistry,
    shardManager,
    dragController,
    monochordSystem
  };
}

bootstrap();
