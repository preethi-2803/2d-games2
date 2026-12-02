import test from "node:test";
import assert from "node:assert/strict";

import { createInputManager } from "./src/core/inputManager.js";
import { createViewport } from "./src/render/viewport.js";
import { BODY_TYPES, createPhysicsBody } from "./src/physics/physicsBody.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import {
  DEFAULT_DRAG_DAMPING,
  DEFAULT_DRAG_STIFFNESS,
  DEFAULT_MAX_DRAG_FORCE_PER_MASS,
  createShardDragController
} from "./src/entities/shardDragController.js";

class MockEventTarget {
  constructor() {
    this.listeners = new Map();
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type, event = {}) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(event);
    }
  }
}

class MockCanvas extends MockEventTarget {
  constructor(width = 1280, height = 720) {
    super();
    this.width = width;
    this.height = height;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.width, height: this.height };
  }
}

function createHarness(controllerOptions = {}) {
  const canvas = new MockCanvas(1280, 720);
  const windowTarget = new MockEventTarget();
  const documentTarget = new MockEventTarget();
  documentTarget.hidden = false;
  documentTarget.visibilityState = "visible";

  const inputManager = createInputManager({ canvas, windowTarget, documentTarget });
  inputManager.init();

  const viewport = createViewport({ worldWidth: 1280, worldHeight: 720 });
  viewport.resize(1280, 720, 1);

  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });

  const dragController = createShardDragController({
    shardManager,
    inputManager,
    viewport,
    ...controllerOptions
  });

  const stepBoth = (dt = 1 / 60) => {
    dragController.update(dt);
    return physicsWorld.step(dt);
  };

  return {
    canvas,
    windowTarget,
    documentTarget,
    inputManager,
    viewport,
    physicsWorld,
    shardManager,
    dragController,
    stepBoth
  };
}

test("constructor validation and default tuning constants", () => {
  const { shardManager, inputManager, viewport } = createHarness();

  assert.throws(() => createShardDragController(), TypeError);
  assert.throws(() => createShardDragController({ shardManager: {}, inputManager, viewport }), TypeError);
  assert.throws(() => createShardDragController({ shardManager, inputManager: {}, viewport }), TypeError);
  assert.throws(() => createShardDragController({ shardManager, inputManager, viewport: {} }), TypeError);
  assert.throws(
    () => createShardDragController({ shardManager, inputManager, viewport, stiffness: 0 }),
    RangeError
  );
  assert.throws(
    () => createShardDragController({ shardManager, inputManager, viewport, damping: -1 }),
    RangeError
  );
  assert.throws(
    () => createShardDragController({ shardManager, inputManager, viewport, maxForcePerMass: 0 }),
    RangeError
  );
  assert.throws(
    () => createShardDragController({ shardManager, inputManager, viewport, clampToWorldBounds: "yes" }),
    TypeError
  );

  const ctrl = createShardDragController({ shardManager, inputManager, viewport });
  assert.equal(ctrl.stiffness, DEFAULT_DRAG_STIFFNESS);
  assert.equal(ctrl.damping, DEFAULT_DRAG_DAMPING);
  assert.equal(ctrl.maxForcePerMass, DEFAULT_MAX_DRAG_FORCE_PER_MASS);
});

test("hover transitions, reverse-insertion topmost hit testing, and static shard rejection", () => {
  const { canvas, shardManager, dragController, stepBoth, inputManager } = createHarness();

  const bottom = createShard({
    id: "bottom",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 30 },
    position: { x: 200, y: 200 }
  });
  const top = createShard({
    id: "top",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 30 },
    position: { x: 220, y: 200 }
  });
  const staticShard = createShard({
    id: "wall-shard",
    type: BODY_TYPES.STATIC,
    shape: { type: SHAPE_TYPES.AABB, width: 80, height: 40 },
    position: { x: 400, y: 200 }
  });

  shardManager.addShard(bottom);
  shardManager.addShard(top);
  shardManager.addShard(staticShard);

  // Move onto overlap area -> top wins
  canvas.dispatch("pointermove", { clientX: 210, clientY: 200, pointerId: 1 });
  stepBoth();
  assert.equal(dragController.hoveredShard, top);
  assert.equal(top.isHovered, true);
  assert.equal(bottom.isHovered, false);

  // Move to bottom-only area
  canvas.dispatch("pointermove", { clientX: 180, clientY: 200, pointerId: 1 });
  stepBoth();
  assert.equal(dragController.hoveredShard, bottom);
  assert.equal(top.isHovered, false);
  assert.equal(bottom.isHovered, true);

  // Move over static shard -> not hoverable or draggable
  canvas.dispatch("pointermove", { clientX: 400, clientY: 200, pointerId: 1 });
  stepBoth();
  assert.equal(dragController.hoveredShard, null);
  assert.equal(staticShard.isHovered, false);

  canvas.dispatch("pointerdown", { clientX: 400, clientY: 200, button: 0, pointerId: 1 });
  stepBoth();
  assert.equal(dragController.draggedShard, null);
  assert.equal(staticShard.isDragging, false);
  assert.equal(staticShard.isSelected, false);

  canvas.dispatch("pointerup", { clientX: 400, clientY: 200, button: 0, pointerId: 1 });

  // Leave canvas clears hover
  canvas.dispatch("pointermove", { clientX: 220, clientY: 200, pointerId: 1 });
  stepBoth();
  assert.equal(top.isHovered, true);

  canvas.dispatch("pointerleave", { clientX: -10, clientY: 200, pointerId: 1 });
  stepBoth();
  assert.equal(top.isHovered, false);
  assert.equal(dragController.hoveredShard, null);

  inputManager.destroy();
});

test("selection, grab-offset preservation, and mass-normalized force movement without teleportation", () => {
  const { canvas, shardManager, dragController, stepBoth, inputManager } = createHarness();

  const lightShard = createShard({
    id: "light",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 25 },
    position: { x: 200, y: 200 },
    mass: 1,
    linearDamping: 0.2
  });
  const heavyShard = createShard({
    id: "heavy",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 25 },
    position: { x: 200, y: 400 },
    mass: 8,
    linearDamping: 0.2
  });

  shardManager.addShard(lightShard);

  // Grab 15px to the right of lightShard center -> dragOffset = (-15, 0)
  canvas.dispatch("pointerdown", { clientX: 215, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);

  assert.equal(dragController.selectedShard, lightShard);
  assert.equal(dragController.draggedShard, lightShard);
  assert.equal(lightShard.isSelected, true);
  assert.equal(lightShard.isDragging, true);
  assert.deepEqual(lightShard.dragOffset, { x: -15, y: 0 });
  // Target equals starting position -> no snapping/teleportation
  assert.deepEqual(lightShard.body.position, { x: 200, y: 200 });

  // Move pointer 120px right to (335, 200): target center is (320, 200)
  canvas.dispatch("pointermove", { clientX: 335, clientY: 200, pointerId: 1 });
  stepBoth(1 / 60);

  // Moved partially via physical force, NOT teleported to 320 in a single 1/60s step
  assert.ok(lightShard.body.position.x > 200 && lightShard.body.position.x < 320);
  assert.ok(lightShard.body.velocity.x > 0);
  const lightFirstStepX = lightShard.body.position.x;

  // Settle toward target over 60 steps
  for (let i = 0; i < 60; i += 1) {
    stepBoth(1 / 60);
  }
  assert.ok(Math.abs(lightShard.body.position.x - 320) < 1.5);
  assert.ok(Math.abs(lightShard.body.position.y - 200) < 0.5);

  canvas.dispatch("pointerup", { clientX: 335, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);

  // Compare mass-normalized acceleration on heavyShard
  shardManager.clear();
  shardManager.addShard(heavyShard);
  canvas.dispatch("pointerdown", { clientX: 215, clientY: 400, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  canvas.dispatch("pointermove", { clientX: 335, clientY: 400, pointerId: 1 });
  stepBoth(1 / 60);
  assert.ok(Math.abs(heavyShard.body.position.x - lightFirstStepX) < 1e-9);

  inputManager.destroy();
});

test("dragged shard collides physically with a static wall instead of passing through", () => {
  const { canvas, physicsWorld, shardManager, stepBoth, inputManager } = createHarness();

  const shard = createShard({
    id: "mover",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 200, y: 200 }
  });
  shardManager.addShard(shard);

  // Static wall centered at x = 300, width = 40 -> left edge at x = 280
  const wall = createPhysicsBody({ type: BODY_TYPES.STATIC, position: { x: 300, y: 200 } });
  physicsWorld.addBody(wall, { shape: { type: SHAPE_TYPES.AABB, width: 40, height: 200 } });

  canvas.dispatch("pointerdown", { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);

  // Pull far past the wall to x = 500
  canvas.dispatch("pointermove", { clientX: 500, clientY: 200, pointerId: 1 });
  for (let i = 0; i < 60; i += 1) {
    stepBoth(1 / 60);
  }

  // Circle radius 20 is physically blocked against the wall face (x = 260, within
  // PhysicsWorld's 0.8 positional-correction equilibrium) rather than passing to 500.
  assert.ok(
    shard.body.position.x >= 259 && shard.body.position.x <= 261,
    `Expected shard blocked near wall face x=260, got ${shard.body.position.x}`
  );

  inputManager.destroy();
});

test("release preserves velocity so shard coasts naturally under damping", () => {
  const { canvas, shardManager, dragController, stepBoth, inputManager } = createHarness();

  const shard = createShard({
    id: "coaster",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 100, y: 200 },
    linearDamping: 1.5
  });
  shardManager.addShard(shard);

  canvas.dispatch("pointerdown", { clientX: 100, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);

  canvas.dispatch("pointermove", { clientX: 300, clientY: 200, pointerId: 1 });
  for (let i = 0; i < 5; i += 1) {
    stepBoth(1 / 60);
  }

  const velocityBeforeRelease = shard.body.velocity.x;
  assert.ok(velocityBeforeRelease > 50);

  // Release pointer
  canvas.dispatch("pointerup", { clientX: 300, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);

  assert.equal(dragController.draggedShard, null);
  assert.equal(shard.isDragging, false);
  // Coasting forward with damping applied, not stopped abruptly
  assert.ok(shard.body.velocity.x > 0 && shard.body.velocity.x < velocityBeforeRelease);
  const posAfterRelease = shard.body.position.x;
  stepBoth(1 / 60);
  assert.ok(shard.body.position.x > posAfterRelease);

  inputManager.destroy();
});

test("pointercancel, window blur, hidden visibilitychange, and reset clear active drag safely", () => {
  const { canvas, windowTarget, documentTarget, shardManager, dragController, stepBoth, inputManager } =
    createHarness();

  const shard = createShard({
    id: "s1",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 200, y: 200 }
  });
  shardManager.addShard(shard);

  // 1. pointercancel ends drag
  canvas.dispatch("pointerdown", { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, true);

  canvas.dispatch("pointercancel", { pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, false);
  assert.equal(dragController.draggedShard, null);

  // 2. window blur clears drag and hover
  canvas.dispatch("pointerdown", { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, true);
  assert.equal(shard.isHovered, true);

  windowTarget.dispatch("blur");
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, false);
  assert.equal(shard.isHovered, false);
  assert.equal(dragController.draggedShard, null);

  // 3. hidden visibilitychange clears drag and hover
  canvas.dispatch("pointerdown", { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, true);

  documentTarget.hidden = true;
  documentTarget.visibilityState = "hidden";
  documentTarget.dispatch("visibilitychange");
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, false);
  assert.equal(shard.isHovered, false);

  documentTarget.hidden = false;
  documentTarget.visibilityState = "visible";

  // 4. controller reset() clears hover, selection, and dragging
  canvas.dispatch("pointerdown", { clientX: 200, clientY: 200, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isSelected, true);
  assert.equal(shard.isDragging, true);

  dragController.reset();
  assert.equal(shard.isHovered, false);
  assert.equal(shard.isSelected, false);
  assert.equal(shard.isDragging, false);
  assert.deepEqual(dragController.getSnapshot(), {
    hoveredShardId: null,
    selectedShardId: null,
    draggedShardId: null,
    isDragging: false
  });

  inputManager.destroy();
});

test("pointer already held before PLAYING cannot grab until released and pressed again", () => {
  const { canvas, shardManager, dragController, stepBoth, inputManager } = createHarness();

  const shard = createShard({
    id: "guard-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 25 },
    position: { x: 300, y: 300 }
  });
  shardManager.addShard(shard);

  // Pointer pressed while not in PLAYING (before reset on entering PLAYING)
  canvas.dispatch("pointerdown", { clientX: 300, clientY: 300, button: 0, pointerId: 1 });
  dragController.reset();

  // Subsequent PLAYING steps while button remains held must NOT grab
  stepBoth(1 / 60);
  assert.equal(dragController.draggedShard, null);
  assert.equal(shard.isDragging, false);
  assert.equal(shard.isSelected, false);

  // Releasing then pressing fresh inside PLAYING grabs normally
  canvas.dispatch("pointerup", { clientX: 300, clientY: 300, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(dragController.draggedShard, null);

  canvas.dispatch("pointerdown", { clientX: 300, clientY: 300, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(dragController.draggedShard, shard);
  assert.equal(shard.isDragging, true);

  inputManager.destroy();
});

test("active shard removed from shardManager mid-drag cleans up safely", () => {
  const { canvas, shardManager, dragController, stepBoth, inputManager } = createHarness();

  const shard = createShard({
    id: "ephemeral",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 250, y: 250 }
  });
  shardManager.addShard(shard);

  canvas.dispatch("pointerdown", { clientX: 250, clientY: 250, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(dragController.draggedShard, shard);

  // Remove shard mid-drag
  shardManager.removeShard(shard);
  stepBoth(1 / 60);

  assert.equal(dragController.draggedShard, null);
  assert.equal(dragController.selectedShard, null);
  assert.equal(dragController.hoveredShard, null);
  assert.equal(shard.isDragging, false);

  inputManager.destroy();
});

test("dragging outside canvas bounds continues drag with target clamped to world bounds and clears hover", () => {
  const { canvas, windowTarget, shardManager, dragController, stepBoth, inputManager } =
    createHarness();

  const shard = createShard({
    id: "boundary-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 20 },
    position: { x: 1100, y: 360 }
  });
  shardManager.addShard(shard);

  canvas.dispatch("pointerdown", { clientX: 1100, clientY: 360, button: 0, pointerId: 1 });
  stepBoth(1 / 60);
  assert.equal(shard.isDragging, true);
  assert.equal(shard.isHovered, true);

  // Move pointer outside canvas bounds to the right and bottom (2000, 1200)
  canvas.dispatch("pointerleave", { clientX: 1290, clientY: 360, pointerId: 1 });
  windowTarget.dispatch("pointermove", {
    target: windowTarget,
    clientX: 2000,
    clientY: 1200,
    buttons: 1,
    pointerId: 1
  });

  for (let i = 0; i < 80; i += 1) {
    stepBoth(1 / 60);
  }

  // Hover clears outside canvas, but drag stays active and settles clamped at (1280, 720)
  assert.equal(shard.isHovered, false);
  assert.equal(dragController.hoveredShard, null);
  assert.equal(dragController.draggedShard, shard);
  assert.equal(shard.isDragging, true);
  assert.ok(shard.body.position.x <= 1281 && shard.body.position.x >= 1275);
  assert.ok(shard.body.position.y <= 721 && shard.body.position.y >= 715);

  inputManager.destroy();
});
