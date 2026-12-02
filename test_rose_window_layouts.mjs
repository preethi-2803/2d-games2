import test from "node:test";
import assert from "node:assert/strict";

import { TOTAL_LEVELS } from "./src/core/gameState.js";
import { DEFAULT_WORLD_HEIGHT, DEFAULT_WORLD_WIDTH } from "./src/render/viewport.js";
import { createRoseWindowRenderer } from "./src/render/roseWindowRenderer.js";
import {
  ROSE_WINDOW_LAYOUTS,
  getRoseWindowLayoutForLevel
} from "./src/levels/roseWindowLayouts.js";

test("exactly seven rose-window layouts exist matching TOTAL_LEVELS", () => {
  assert.equal(TOTAL_LEVELS, 7);
  assert.equal(Array.isArray(ROSE_WINDOW_LAYOUTS), true);
  assert.equal(ROSE_WINDOW_LAYOUTS.length, 7);
});

test("all seven layouts pass roseWindowRenderer validation and return matching lookups", () => {
  const renderer = createRoseWindowRenderer();

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const layout = getRoseWindowLayoutForLevel(level);
    const applied = renderer.setLayout(layout);

    assert.deepEqual(applied, layout);
    assert.deepEqual(renderer.getLayout(), layout);
    assert.deepEqual(layout, ROSE_WINDOW_LAYOUTS[level - 1]);
  }
});

test("all seven layouts are visually and geometrically distinct", () => {
  const signatures = new Set();

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const layout = getRoseWindowLayoutForLevel(level);
    signatures.add(JSON.stringify(layout));
  }

  assert.equal(signatures.size, 7);

  // Level 1 (First Resonance) starts simple with 12 sectors and 1 central channel
  const level1 = getRoseWindowLayoutForLevel(1);
  assert.equal(level1.sectorCount, 12);
  assert.equal(level1.channels.length, 1);

  // Finale (Level 7) combines radial symmetry and multiple channels
  const level7 = getRoseWindowLayoutForLevel(7);
  assert.ok(level7.channels.length >= 4);
});

test("invalid level numbers throw clear errors", () => {
  assert.throws(() => getRoseWindowLayoutForLevel(0), RangeError);
  assert.throws(() => getRoseWindowLayoutForLevel(8), RangeError);
  assert.throws(() => getRoseWindowLayoutForLevel(-1), RangeError);
  assert.throws(() => getRoseWindowLayoutForLevel(2.5), RangeError);
  assert.throws(() => getRoseWindowLayoutForLevel(Number.NaN), TypeError);
  assert.throws(() => getRoseWindowLayoutForLevel(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => getRoseWindowLayoutForLevel("1"), TypeError);
  assert.throws(() => getRoseWindowLayoutForLevel(null), TypeError);
  assert.throws(() => getRoseWindowLayoutForLevel(undefined), TypeError);
});

test("returned layouts are defensively cloned against external mutation", () => {
  const copyA = getRoseWindowLayoutForLevel(4);
  copyA.center.x = -999;
  copyA.ringFactors.push(0.05);
  copyA.palette[0] = "mutated";
  copyA.channels[0].start.x = -500;
  copyA.channels[1].minX = -500;

  const copyB = getRoseWindowLayoutForLevel(4);
  assert.equal(copyB.center.x, 640);
  assert.notEqual(copyB.palette[0], "mutated");
  assert.equal(copyB.channels[0].start.x, 350);
  assert.equal(copyB.channels[1].minX, 550);
  assert.deepEqual(copyB, ROSE_WINDOW_LAYOUTS[3]);
});

test("all channel coordinates and dimensions are finite, valid, and within 1280x720 world bounds", () => {
  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const layout = getRoseWindowLayoutForLevel(level);
    assert.ok(layout.channels.length >= 1, `Level ${level} should define at least one channel`);

    // Rose window outer ring fits inside 1280x720 logical world
    assert.ok(layout.center.x - layout.outerRadius >= 0);
    assert.ok(layout.center.x + layout.outerRadius <= DEFAULT_WORLD_WIDTH);
    assert.ok(layout.center.y - layout.outerRadius >= 0);
    assert.ok(layout.center.y + layout.outerRadius <= DEFAULT_WORLD_HEIGHT);

    for (const ch of layout.channels) {
      if (ch.kind === "line") {
        assert.ok(Number.isFinite(ch.start.x) && Number.isFinite(ch.start.y));
        assert.ok(Number.isFinite(ch.end.x) && Number.isFinite(ch.end.y));
        assert.ok(Number.isFinite(ch.width) && ch.width >= 30);
        const length = Math.hypot(ch.end.x - ch.start.x, ch.end.y - ch.start.y);
        assert.ok(length > 0);
        assert.ok(ch.start.x >= 0 && ch.start.x <= DEFAULT_WORLD_WIDTH);
        assert.ok(ch.end.x >= 0 && ch.end.x <= DEFAULT_WORLD_WIDTH);
        assert.ok(ch.start.y >= 0 && ch.start.y <= DEFAULT_WORLD_HEIGHT);
        assert.ok(ch.end.y >= 0 && ch.end.y <= DEFAULT_WORLD_HEIGHT);
      } else if (ch.kind === "box") {
        assert.ok(Number.isFinite(ch.minX) && Number.isFinite(ch.maxX));
        assert.ok(Number.isFinite(ch.minY) && Number.isFinite(ch.maxY));
        assert.ok(ch.minX < ch.maxX && ch.minY < ch.maxY);
        assert.ok(ch.maxX - ch.minX >= 60 && ch.maxY - ch.minY >= 60);
        assert.ok(ch.minX >= 0 && ch.maxX <= DEFAULT_WORLD_WIDTH);
        assert.ok(ch.minY >= 0 && ch.maxY <= DEFAULT_WORLD_HEIGHT);
      } else {
        assert.fail(`Unexpected channel kind: ${ch.kind}`);
      }
    }
  }
});
