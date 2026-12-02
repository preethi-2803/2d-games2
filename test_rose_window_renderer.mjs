import test from "node:test";
import assert from "node:assert/strict";

import { createViewport } from "./src/render/viewport.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createShard } from "./src/entities/shard.js";
import { SHAPE_TYPES } from "./src/physics/collision.js";
import {
  DEFAULT_ROSE_WINDOW_LAYOUT,
  createRoseWindowRenderer
} from "./src/render/roseWindowRenderer.js";

function createMockContext({ includeRoundRect = true } = {}) {
  const ops = [];
  let saveDepth = 0;

  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    setTransform(...args) {
      ops.push({ op: "setTransform", args });
    },
    save() {
      saveDepth += 1;
      ops.push({ op: "save" });
    },
    restore() {
      saveDepth -= 1;
      ops.push({ op: "restore" });
    },
    clearRect(x, y, w, h) {
      ops.push({ op: "clearRect", args: [x, y, w, h] });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: "fillRect", args: [x, y, w, h] });
    },
    createRadialGradient(...args) {
      const stops = [];
      ops.push({ op: "createRadialGradient", args, stops });
      return {
        addColorStop(offset, color) {
          stops.push([offset, color]);
        }
      };
    },
    beginPath() {
      ops.push({ op: "beginPath" });
    },
    arc(...args) {
      ops.push({ op: "arc", args });
    },
    moveTo(x, y) {
      ops.push({ op: "moveTo", args: [x, y] });
    },
    lineTo(x, y) {
      ops.push({ op: "lineTo", args: [x, y] });
    },
    closePath() {
      ops.push({ op: "closePath" });
    },
    fill() {
      ops.push({ op: "fill", fillStyle: ctx.fillStyle });
    },
    stroke() {
      ops.push({ op: "stroke", strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth });
    },
    rect(x, y, w, h) {
      ops.push({ op: "rect", args: [x, y, w, h] });
    }
  };

  if (includeRoundRect) {
    ctx.roundRect = (x, y, w, h, r) => {
      ops.push({ op: "roundRect", args: [x, y, w, h, r] });
    };
  }

  return {
    ctx,
    ops,
    get saveDepth() {
      return saveDepth;
    }
  };
}

test("default layout and renderer creation match 1280x720 centered 12-sector design", () => {
  assert.deepEqual(DEFAULT_ROSE_WINDOW_LAYOUT.center, { x: 640, y: 360 });
  assert.equal(DEFAULT_ROSE_WINDOW_LAYOUT.sectorCount, 12);
  assert.ok(DEFAULT_ROSE_WINDOW_LAYOUT.outerRadius > DEFAULT_ROSE_WINDOW_LAYOUT.innerRadius);
  assert.equal(DEFAULT_ROSE_WINDOW_LAYOUT.palette.length, 6);
  assert.deepEqual(DEFAULT_ROSE_WINDOW_LAYOUT.channels, []);

  const renderer = createRoseWindowRenderer();
  const layout = renderer.getLayout();
  assert.deepEqual(layout.center, { x: 640, y: 360 });
  assert.equal(layout.sectorCount, 12);
  assert.deepEqual(layout.channels, []);
});

test("layout validation and render argument validation reject invalid inputs", () => {
  assert.throws(() => createRoseWindowRenderer({ layout: null }), TypeError);
  assert.throws(() => createRoseWindowRenderer({ layout: [] }), TypeError);
  assert.throws(
    () => createRoseWindowRenderer({ layout: { center: { x: Number.NaN, y: 360 } } }),
    TypeError
  );
  assert.throws(() => createRoseWindowRenderer({ layout: { outerRadius: 0 } }), RangeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { outerRadius: -100 } }), RangeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { innerRadius: -1 } }), RangeError);
  assert.throws(
    () => createRoseWindowRenderer({ layout: { outerRadius: 100, innerRadius: 100 } }),
    RangeError
  );
  assert.throws(() => createRoseWindowRenderer({ layout: { sectorCount: 2 } }), RangeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { sectorCount: 6.5 } }), RangeError);
  assert.throws(
    () => createRoseWindowRenderer({ layout: { rotationOffset: Number.POSITIVE_INFINITY } }),
    TypeError
  );
  assert.throws(() => createRoseWindowRenderer({ layout: { ringFactors: [] } }), TypeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { ringFactors: [1, 0] } }), RangeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { palette: [] } }), TypeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { palette: [""] } }), TypeError);
  assert.throws(() => createRoseWindowRenderer({ layout: { channels: "bad" } }), TypeError);
  assert.throws(
    () => createRoseWindowRenderer({ layout: { channels: [{ kind: "polygon" }] } }),
    RangeError
  );
  assert.throws(
    () =>
      createRoseWindowRenderer({
        layout: {
          channels: [{ kind: "line", start: { x: 100, y: 100 }, end: { x: 100, y: 100 } }]
        }
      }),
    RangeError
  );
  assert.throws(
    () =>
      createRoseWindowRenderer({
        layout: {
          channels: [{ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, width: 0 }]
        }
      }),
    RangeError
  );
  assert.throws(
    () =>
      createRoseWindowRenderer({
        layout: {
          channels: [{ kind: "box", minX: 100, maxX: 50, minY: 0, maxY: 100 }]
        }
      }),
    RangeError
  );
  assert.throws(
    () =>
      createRoseWindowRenderer({
        layout: {
          channels: [{ kind: "box", minX: 0, maxX: 100, minY: 0, maxY: 100, cornerRadius: -2 }]
        }
      }),
    RangeError
  );

  const renderer = createRoseWindowRenderer();
  const viewport = createViewport();
  const { ctx } = createMockContext();
  assert.throws(() => renderer.render(null, viewport), TypeError);
  assert.throws(() => renderer.render({}, viewport), TypeError);
  assert.throws(() => renderer.render(ctx, null), TypeError);
  assert.throws(() => renderer.render(ctx, {}), TypeError);
});

test("defensive cloning protects internal renderer state across constructor, setLayout, and getLayout", () => {
  const inputLayout = {
    center: { x: 640, y: 360 },
    outerRadius: 240,
    innerRadius: 80,
    sectorCount: 8,
    ringFactors: [1, 0.5],
    palette: ["rgba(196, 54, 88, 0.62)", "rgba(54, 118, 206, 0.62)"],
    channels: [
      { kind: "line", start: { x: 240, y: 360 }, end: { x: 1040, y: 360 }, width: 24 },
      { kind: "box", minX: 540, maxX: 740, minY: 180, maxY: 260, cornerRadius: 8 }
    ]
  };

  const renderer = createRoseWindowRenderer({ layout: inputLayout });

  // Mutate original input references
  inputLayout.center.x = -999;
  inputLayout.ringFactors.push(0.1);
  inputLayout.palette[0] = "mutated";
  inputLayout.channels[0].start.x = -500;
  inputLayout.channels[1].minX = -500;

  const returned = renderer.getLayout();
  assert.equal(returned.center.x, 640);
  assert.equal(returned.ringFactors.length, 2);
  assert.equal(returned.palette[0], "rgba(196, 54, 88, 0.62)");
  assert.equal(returned.channels[0].start.x, 240);
  assert.equal(returned.channels[1].minX, 540);

  // Mutate returned getLayout() object
  returned.center.y = 9999;
  returned.channels[0].end.x = 0;
  assert.equal(renderer.getLayout().center.y, 360);
  assert.equal(renderer.getLayout().channels[0].end.x, 1040);

  // Mutate object passed to / returned by setLayout()
  const next = {
    sectorCount: 6,
    channels: [{ kind: "line", start: { x: 300, y: 360 }, end: { x: 980, y: 360 } }]
  };
  const setOut = renderer.setLayout(next);
  next.channels[0].start.x = 0;
  setOut.channels[0].end.x = 0;
  assert.equal(renderer.getLayout().channels[0].start.x, 300);
  assert.equal(renderer.getLayout().channels[0].end.x, 980);
});

test("render executes screen -> world -> screen transforms and updates geometry on setLayout", () => {
  const viewport = createViewport({ worldWidth: 1280, worldHeight: 720 });
  viewport.resize(640, 640, 2); // scale = 0.5, dpr = 2, offsetY = 140

  const renderer = createRoseWindowRenderer({
    layout: {
      sectorCount: 6,
      ringFactors: [1, 0.5],
      channels: [
        { kind: "line", start: { x: 240, y: 360 }, end: { x: 1040, y: 360 }, width: 28 },
        { kind: "box", minX: 590, maxX: 690, minY: 160, maxY: 240, cornerRadius: 8 }
      ]
    }
  });

  const mock = createMockContext({ includeRoundRect: true });
  renderer.render(mock.ctx, viewport);

  assert.equal(mock.saveDepth, 0);

  const transforms = mock.ops.filter((op) => op.op === "setTransform").map((op) => op.args);
  assert.equal(transforms.length, 3);
  // 1. Screen transform: [dpr, 0, 0, dpr, 0, 0]
  assert.deepEqual(transforms[0], [2, 0, 0, 2, 0, 0]);
  // 2. World transform: [dpr * scale, 0, 0, dpr * scale, translateX, translateY]
  assert.deepEqual(transforms[1], [1, 0, 0, 1, 0, 280]);
  // 3. Restored screen transform
  assert.deepEqual(transforms[2], [2, 0, 0, 2, 0, 0]);

  // Screen pass cleared & filled full CSS viewport
  const clearOp = mock.ops.find((op) => op.op === "clearRect");
  const fillRectOp = mock.ops.find((op) => op.op === "fillRect");
  assert.deepEqual(clearOp.args, [0, 0, 640, 640]);
  assert.deepEqual(fillRectOp.args, [0, 0, 640, 640]);

  // Channels drew roundRect and line endpoint arcs
  const roundRectOps = mock.ops.filter((op) => op.op === "roundRect");
  assert.equal(roundRectOps.length, 1);
  assert.deepEqual(roundRectOps[0].args, [590, 160, 100, 80, 8]);

  // Update layout via setLayout to 16 sectors and no roundRect fallback
  renderer.setLayout({
    center: { x: 500, y: 300 },
    outerRadius: 200,
    innerRadius: 0,
    sectorCount: 16,
    ringFactors: [1, 0.6, 0.25],
    channels: [{ kind: "box", minX: 400, maxX: 600, minY: 250, maxY: 350, cornerRadius: 0 }]
  });

  const fallbackMock = createMockContext({ includeRoundRect: false });
  renderer.render(fallbackMock.ctx, viewport);
  assert.equal(fallbackMock.saveDepth, 0);

  // 1 medallion + 16 sectors (innerRadius=0 -> 1 arc each) + 3 rings = 20 arcs total
  const arcOps = fallbackMock.ops.filter((op) => op.op === "arc");
  assert.equal(arcOps.length, 20);
  // First arc is medallion centered at updated (500, 300)
  assert.equal(arcOps[0].args[0], 500);
  assert.equal(arcOps[0].args[1], 300);

  const rectOps = fallbackMock.ops.filter((op) => op.op === "rect");
  assert.equal(rectOps.length, 1);
  assert.deepEqual(rectOps[0].args, [400, 250, 200, 100]);
});

test("renders consistently across differing viewport sizes/DPR without mutating gameplay state", () => {
  const renderer = createRoseWindowRenderer({
    layout: {
      channels: [{ kind: "line", start: { x: 300, y: 360 }, end: { x: 980, y: 360 } }]
    }
  });
  const viewport = createViewport({ worldWidth: 1280, worldHeight: 720 });

  const physicsWorld = createPhysicsWorld();
  const shardManager = createShardManager({ physicsWorld });
  const shard = createShard({
    id: "test-shard",
    shape: { type: SHAPE_TYPES.CIRCLE, radius: 18 },
    position: { x: 640, y: 360 }
  });
  shardManager.addShard(shard);
  const shardSnapBefore = shard.getSnapshot();

  const configs = [
    { cssWidth: 1280, cssHeight: 720, dpr: 1 },
    { cssWidth: 1920, cssHeight: 900, dpr: 1.5 },
    { cssWidth: 800, cssHeight: 600, dpr: 2 }
  ];

  for (const cfg of configs) {
    viewport.resize(cfg.cssWidth, cfg.cssHeight, cfg.dpr);
    const mock = createMockContext();
    renderer.render(mock.ctx, viewport);

    assert.equal(mock.saveDepth, 0);
    const clearOp = mock.ops.find((op) => op.op === "clearRect");
    assert.deepEqual(clearOp.args, [0, 0, cfg.cssWidth, cfg.cssHeight]);

    const transforms = mock.ops.filter((op) => op.op === "setTransform").map((op) => op.args);
    assert.deepEqual(transforms[0], [cfg.dpr, 0, 0, cfg.dpr, 0, 0]);
    assert.deepEqual(transforms[2], [cfg.dpr, 0, 0, cfg.dpr, 0, 0]);
  }

  // Gameplay objects untouched
  assert.deepEqual(shard.getSnapshot(), shardSnapBefore);
  assert.equal(physicsWorld.getBodyCount(), 1);
});
