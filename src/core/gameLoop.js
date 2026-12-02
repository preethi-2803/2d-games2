const DEFAULT_TARGET_FPS = 60;
const DEFAULT_MAX_FRAME_DELTA_SECONDS = 0.1;
const DEFAULT_MAX_UPDATES_PER_FRAME = 5;
const STEP_EPSILON_SECONDS = 1e-9;

/**
 * Create a fixed-timestep simulation and requestAnimationFrame render loop.
 *
 * @param {object} options
 * @param {(deltaTime: number) => void} options.update Fixed-step simulation callback (seconds)
 * @param {(interpolationAlpha: number) => void} options.render Frame render callback ([0, 1])
 * @param {number} [options.targetFps=60] Target simulation update rate in Hz
 * @param {number} [options.maxFrameDelta=0.1] Maximum allowed frame delta in seconds
 * @param {number} [options.maxUpdatesPerFrame=5] Maximum simulation steps per rendered frame
 * @param {(cb: FrameRequestCallback) => number} [options.requestFrame] Optional rAF override
 * @param {(id: number) => void} [options.cancelFrame] Optional cAF override
 * @param {Document | null} [options.visibilitySource] Optional visibilitychange target
 */
export function createGameLoop({
  update,
  render,
  targetFps = DEFAULT_TARGET_FPS,
  maxFrameDelta = DEFAULT_MAX_FRAME_DELTA_SECONDS,
  maxUpdatesPerFrame = DEFAULT_MAX_UPDATES_PER_FRAME,
  requestFrame = (cb) => globalThis.requestAnimationFrame(cb),
  cancelFrame = (id) => globalThis.cancelAnimationFrame(id),
  visibilitySource = typeof document !== "undefined" ? document : null
}) {
  if (typeof update !== "function") {
    throw new TypeError("createGameLoop requires an update(deltaTime) function.");
  }
  if (typeof render !== "function") {
    throw new TypeError("createGameLoop requires a render(interpolationAlpha) function.");
  }
  if (!Number.isFinite(targetFps) || targetFps <= 0) {
    throw new RangeError("targetFps must be a positive finite number.");
  }
  if (!Number.isFinite(maxFrameDelta) || maxFrameDelta <= 0) {
    throw new RangeError("maxFrameDelta must be a positive finite number.");
  }
  if (!Number.isInteger(maxUpdatesPerFrame) || maxUpdatesPerFrame < 1) {
    throw new RangeError("maxUpdatesPerFrame must be an integer >= 1.");
  }

  const fixedStep = 1 / targetFps;

  let running = false;
  let rafId = null;
  let lastTimestamp = null;
  let accumulator = 0;
  let lastAlpha = 0;

  const scheduleNextFrame = () => {
    if (!running || rafId !== null) {
      return;
    }
    if (visibilitySource && visibilitySource.hidden) {
      return;
    }
    rafId = requestFrame(tick);
  };

  const cancelScheduledFrame = () => {
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
  };

  const resetTiming = () => {
    lastTimestamp = null;
    accumulator = 0;
    lastAlpha = 0;
  };

  const handleVisibilityChange = () => {
    if (!running || !visibilitySource) {
      return;
    }

    if (visibilitySource.hidden) {
      cancelScheduledFrame();
      resetTiming();
    } else {
      resetTiming();
      scheduleNextFrame();
    }
  };

  const tick = (timestamp) => {
    rafId = null;

    if (!running) {
      return;
    }

    if (visibilitySource && visibilitySource.hidden) {
      resetTiming();
      return;
    }

    if (!Number.isFinite(timestamp)) {
      scheduleNextFrame();
      return;
    }

    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
      lastAlpha = 0;
      render(lastAlpha);
      scheduleNextFrame();
      return;
    }

    const rawDeltaSeconds = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;

    const clampedDelta =
      rawDeltaSeconds > 0 && Number.isFinite(rawDeltaSeconds)
        ? Math.min(rawDeltaSeconds, maxFrameDelta)
        : 0;

    accumulator += clampedDelta;

    let updatesThisFrame = 0;
    while (accumulator + STEP_EPSILON_SECONDS >= fixedStep && updatesThisFrame < maxUpdatesPerFrame) {
      update(fixedStep);
      accumulator = Math.max(0, accumulator - fixedStep);
      updatesThisFrame += 1;
    }

    // Discard excess accumulated time if the step cap was reached to prevent spiral-of-death.
    if (updatesThisFrame >= maxUpdatesPerFrame && accumulator + STEP_EPSILON_SECONDS >= fixedStep) {
      accumulator = 0;
    }

    lastAlpha = Math.min(1, Math.max(0, accumulator / fixedStep));
    render(lastAlpha);
    scheduleNextFrame();
  };

  return {
    get fixedStep() {
      return fixedStep;
    },
    get isRunning() {
      return running;
    },
    get interpolationAlpha() {
      return lastAlpha;
    },
    start() {
      if (running) {
        return;
      }
      running = true;
      resetTiming();

      if (visibilitySource && typeof visibilitySource.addEventListener === "function") {
        visibilitySource.addEventListener("visibilitychange", handleVisibilityChange);
      }

      scheduleNextFrame();
    },
    stop() {
      if (!running) {
        return;
      }
      running = false;
      cancelScheduledFrame();
      resetTiming();

      if (visibilitySource && typeof visibilitySource.removeEventListener === "function") {
        visibilitySource.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    }
  };
}
