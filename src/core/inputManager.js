/**
 * Normalize a KeyboardEvent key string so single-character alphabetic keys
 * remain case-insensitive across Shift/CapsLock state changes.
 *
 * @param {unknown} key
 * @returns {string}
 */
function normalizeKey(key) {
  if (typeof key !== "string" || key.length === 0) {
    return "";
  }
  return key.length === 1 ? key.toLowerCase() : key;
}

/**
 * Validate that an object supports DOM-style event registration.
 *
 * @param {unknown} target
 * @returns {boolean}
 */
function isEventTargetLike(target) {
  return (
    Boolean(target) &&
    typeof target.addEventListener === "function" &&
    typeof target.removeEventListener === "function"
  );
}

/**
 * Create a reusable keyboard and pointer input manager scoped to a game canvas.
 *
 * @param {object} options
 * @param {HTMLCanvasElement | EventTarget} options.canvas Target canvas element
 * @param {Window | EventTarget | null} [options.windowTarget] Optional window/global event target
 * @param {Document | EventTarget | null} [options.documentTarget] Optional document visibility target
 */
export function createInputManager({
  canvas,
  windowTarget = typeof window !== "undefined" ? window : null,
  documentTarget = typeof document !== "undefined" ? document : null
} = {}) {
  if (!isEventTargetLike(canvas) || typeof canvas.getBoundingClientRect !== "function") {
    throw new TypeError(
      "createInputManager requires a canvas element with event listener and getBoundingClientRect support."
    );
  }

  let initialized = false;

  // Keyboard state: activeById maps a stable per-key id (code or normalized key)
  // to { code, key } so Shift state changes between keydown and keyup never leave stale keys.
  const activeKeysById = new Map();
  const pressedCodes = new Set();
  const pressedKeyCounts = new Map();

  // Pointer state relative to the canvas in CSS pixels.
  const activePointers = new Map();
  const pressedButtonCounts = new Map();
  const pointer = {
    x: null,
    y: null,
    hasPosition: false,
    isInside: false,
    pointerId: null,
    pointerType: null
  };

  const incrementCount = (map, key) => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const decrementCount = (map, key) => {
    const count = map.get(key) ?? 0;
    if (count <= 1) {
      map.delete(key);
    } else {
      map.set(key, count - 1);
    }
  };

  const removeKeyboardEntry = (entryId) => {
    const entry = activeKeysById.get(entryId);
    if (!entry) {
      return;
    }
    activeKeysById.delete(entryId);
    if (entry.code) {
      pressedCodes.delete(entry.code);
    }
    if (entry.key) {
      decrementCount(pressedKeyCounts, entry.key);
    }
  };

  const getCanvasCoordinates = (event) => {
    const rect = canvas.getBoundingClientRect();
    const clientX = typeof event.clientX === "number" ? event.clientX : 0;
    const clientY = typeof event.clientY === "number" ? event.clientY : 0;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const insideBounds =
      rect.width > 0 &&
      rect.height > 0 &&
      x >= 0 &&
      x <= rect.width &&
      y >= 0 &&
      y <= rect.height;

    return { x, y, insideBounds };
  };

  const updatePointerPosition = (event, forceInside = null) => {
    const { x, y, insideBounds } = getCanvasCoordinates(event);
    pointer.x = x;
    pointer.y = y;
    pointer.hasPosition = true;
    pointer.isInside = forceInside === null ? insideBounds : forceInside;
    if (typeof event.pointerId === "number") {
      pointer.pointerId = event.pointerId;
    }
    if (typeof event.pointerType === "string") {
      pointer.pointerType = event.pointerType;
    }
  };

  const releaseActivePointer = (pointerId) => {
    const active = activePointers.get(pointerId);
    if (!active) {
      return false;
    }
    activePointers.delete(pointerId);
    decrementCount(pressedButtonCounts, active.button);
    if (activePointers.size === 0 && pointer.pointerId === pointerId) {
      pointer.pointerId = null;
    }
    return true;
  };

  /**
   * Clear all tracked keyboard and pointer states (e.g., on blur or tab hide).
   */
  const clear = () => {
    activeKeysById.clear();
    pressedCodes.clear();
    pressedKeyCounts.clear();

    activePointers.clear();
    pressedButtonCounts.clear();

    pointer.x = null;
    pointer.y = null;
    pointer.hasPosition = false;
    pointer.isInside = false;
    pointer.pointerId = null;
    pointer.pointerType = null;
  };

  const handleKeyDown = (event) => {
    if (!event || event.isComposing) {
      return;
    }
    const code = typeof event.code === "string" ? event.code : "";
    const normalizedKey = normalizeKey(event.key);
    const entryId = code || normalizedKey;
    if (!entryId || activeKeysById.has(entryId)) {
      return;
    }

    activeKeysById.set(entryId, { code, key: normalizedKey });
    if (code) {
      pressedCodes.add(code);
    }
    if (normalizedKey) {
      incrementCount(pressedKeyCounts, normalizedKey);
    }
  };

  const handleKeyUp = (event) => {
    if (!event) {
      return;
    }
    const code = typeof event.code === "string" ? event.code : "";
    const normalizedKey = normalizeKey(event.key);

    if (code && activeKeysById.has(code)) {
      removeKeyboardEntry(code);
      return;
    }

    if (normalizedKey) {
      for (const [entryId, entry] of activeKeysById.entries()) {
        if (entry.key === normalizedKey || entryId === normalizedKey) {
          removeKeyboardEntry(entryId);
        }
      }
    }
  };

  const handleCanvasPointerDown = (event) => {
    if (!event) {
      return;
    }
    const pointerId = typeof event.pointerId === "number" ? event.pointerId : 0;
    const button = typeof event.button === "number" ? event.button : 0;
    const pointerType = typeof event.pointerType === "string" ? event.pointerType : "mouse";

    updatePointerPosition(event);
    pointer.pointerId = pointerId;
    pointer.pointerType = pointerType;

    if (!activePointers.has(pointerId)) {
      activePointers.set(pointerId, { button, pointerType });
      incrementCount(pressedButtonCounts, button);
    }
  };

  const handleCanvasPointerMove = (event) => {
    if (!event) {
      return;
    }
    const pointerId = typeof event.pointerId === "number" ? event.pointerId : 0;
    updatePointerPosition(event);

    // Guard against missed pointerup if all buttons were released outside the viewport.
    if (activePointers.has(pointerId) && typeof event.buttons === "number" && event.buttons === 0) {
      releaseActivePointer(pointerId);
    }
  };

  const handleWindowPointerMove = (event) => {
    if (!event || activePointers.size === 0 || event.target === canvas) {
      return;
    }
    const pointerId = typeof event.pointerId === "number" ? event.pointerId : 0;
    if (!activePointers.has(pointerId)) {
      return;
    }
    updatePointerPosition(event);
    if (typeof event.buttons === "number" && event.buttons === 0) {
      releaseActivePointer(pointerId);
    }
  };

  const handleCanvasPointerEnter = (event) => {
    if (!event) {
      return;
    }
    updatePointerPosition(event, true);
  };

  const handleCanvasPointerLeave = (event) => {
    if (!event) {
      pointer.isInside = false;
      return;
    }
    updatePointerPosition(event, false);
  };

  const handlePointerUpOrCancel = (event) => {
    if (!event) {
      return;
    }
    const pointerId = typeof event.pointerId === "number" ? event.pointerId : 0;
    if (!activePointers.has(pointerId)) {
      return;
    }
    if (typeof event.clientX === "number" && typeof event.clientY === "number") {
      updatePointerPosition(event);
    }
    releaseActivePointer(pointerId);
  };

  const handleWindowBlur = () => {
    clear();
  };

  const handleVisibilityChange = () => {
    if (
      documentTarget &&
      (documentTarget.hidden === true || documentTarget.visibilityState === "hidden")
    ) {
      clear();
    }
  };

  /**
   * Attach keyboard, pointer, blur, and visibility listeners.
   */
  const init = () => {
    if (initialized) {
      return;
    }
    initialized = true;

    canvas.addEventListener("pointerdown", handleCanvasPointerDown);
    canvas.addEventListener("pointermove", handleCanvasPointerMove);
    canvas.addEventListener("pointerenter", handleCanvasPointerEnter);
    canvas.addEventListener("pointerleave", handleCanvasPointerLeave);
    canvas.addEventListener("pointerup", handlePointerUpOrCancel);
    canvas.addEventListener("pointercancel", handlePointerUpOrCancel);

    if (isEventTargetLike(windowTarget)) {
      windowTarget.addEventListener("keydown", handleKeyDown);
      windowTarget.addEventListener("keyup", handleKeyUp);
      windowTarget.addEventListener("blur", handleWindowBlur);
      windowTarget.addEventListener("pointermove", handleWindowPointerMove);
      windowTarget.addEventListener("pointerup", handlePointerUpOrCancel);
      windowTarget.addEventListener("pointercancel", handlePointerUpOrCancel);
    }

    if (isEventTargetLike(documentTarget)) {
      documentTarget.addEventListener("visibilitychange", handleVisibilityChange);
    }
  };

  /**
   * Remove all attached listeners and clear active input state.
   */
  const destroy = () => {
    if (!initialized) {
      return;
    }
    initialized = false;

    canvas.removeEventListener("pointerdown", handleCanvasPointerDown);
    canvas.removeEventListener("pointermove", handleCanvasPointerMove);
    canvas.removeEventListener("pointerenter", handleCanvasPointerEnter);
    canvas.removeEventListener("pointerleave", handleCanvasPointerLeave);
    canvas.removeEventListener("pointerup", handlePointerUpOrCancel);
    canvas.removeEventListener("pointercancel", handlePointerUpOrCancel);

    if (isEventTargetLike(windowTarget)) {
      windowTarget.removeEventListener("keydown", handleKeyDown);
      windowTarget.removeEventListener("keyup", handleKeyUp);
      windowTarget.removeEventListener("blur", handleWindowBlur);
      windowTarget.removeEventListener("pointermove", handleWindowPointerMove);
      windowTarget.removeEventListener("pointerup", handlePointerUpOrCancel);
      windowTarget.removeEventListener("pointercancel", handlePointerUpOrCancel);
    }

    if (isEventTargetLike(documentTarget)) {
      documentTarget.removeEventListener("visibilitychange", handleVisibilityChange);
    }

    clear();
  };

  const isKeyDown = (keyOrCode) => {
    if (typeof keyOrCode !== "string" || keyOrCode.length === 0) {
      return false;
    }
    return pressedCodes.has(keyOrCode) || pressedKeyCounts.has(normalizeKey(keyOrCode));
  };

  const isAnyKeyDown = (keysOrCodes) => {
    if (!keysOrCodes) {
      return false;
    }
    for (const keyOrCode of keysOrCodes) {
      if (isKeyDown(keyOrCode)) {
        return true;
      }
    }
    return false;
  };

  const getPressedKeys = () => Array.from(pressedKeyCounts.keys());

  const getPressedCodes = () => Array.from(pressedCodes);

  const isPointerDown = (button = null) => {
    if (button === null || button === undefined) {
      return activePointers.size > 0;
    }
    return pressedButtonCounts.has(button);
  };

  const getPressedButtons = () => Array.from(pressedButtonCounts.keys());

  const getPointerPosition = () => ({
    x: pointer.x,
    y: pointer.y,
    hasPosition: pointer.hasPosition,
    isInside: pointer.isInside
  });

  const isPointerInside = () => pointer.isInside;

  const getPointerState = () => ({
    x: pointer.x,
    y: pointer.y,
    hasPosition: pointer.hasPosition,
    isInside: pointer.isInside,
    isDown: activePointers.size > 0,
    buttons: getPressedButtons(),
    pointerId: pointer.pointerId,
    pointerType: pointer.pointerType
  });

  const getSnapshot = () => ({
    initialized,
    keys: getPressedKeys(),
    codes: getPressedCodes(),
    pointer: getPointerState()
  });

  return {
    get isInitialized() {
      return initialized;
    },
    init,
    destroy,
    clear,
    isKeyDown,
    isAnyKeyDown,
    getPressedKeys,
    getPressedCodes,
    isPointerDown,
    getPressedButtons,
    getPointerPosition,
    isPointerInside,
    getPointerState,
    getSnapshot
  };
}
