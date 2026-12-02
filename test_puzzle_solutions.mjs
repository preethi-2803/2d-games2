import test from "node:test";
import assert from "node:assert/strict";

import { TOTAL_LEVELS } from "./src/core/gameState.js";
import { getLevelConfigForLevel } from "./src/levels/levelConfigs.js";
import { createPhysicsWorld } from "./src/physics/physicsWorld.js";
import {
  CONSTRAINT_TYPES,
  createBoxConstraint,
  createConstraintRegistry,
  createHorizontalConstraint,
  createLineConstraint,
  createVerticalConstraint
} from "./src/physics/constraints.js";
import { createShard } from "./src/entities/shard.js";
import { createShardManager } from "./src/entities/shardManager.js";
import { createMonochordString } from "./src/entities/monochord.js";
import { createMonochordSystem } from "./src/entities/monochordSystem.js";
import { createResonanceSystem } from "./src/physics/resonanceSystem.js";
import { createTideSystem } from "./src/physics/tideSystem.js";

function buildConstraint(descriptor) {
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
      throw new RangeError(`Unsupported constraint type: ${descriptor.type}`);
  }
}

const LEVEL_SOLUTIONS = Object.freeze({
  1: [{ shardId: "l1-shard-1", stringId: "l1-string-main", ratio: 1 / 2 }],
  2: [
    { shardId: "l2-shard-1", stringId: "l2-string-upper", ratio: 1 / 3 },
    { shardId: "l2-shard-2", stringId: "l2-string-lower", ratio: 2 / 3 }
  ],
  3: [{ shardId: "l3-shard-1", stringId: "l3-string-diagonal", ratio: 1 / 3 }],
  4: [
    { shardId: "l4-shard-1", stringId: "l4-string-west", ratio: 1 / 2 },
    { shardId: "l4-shard-2", stringId: "l4-string-north-branch", ratio: 1 / 4 },
    { shardId: "l4-shard-3", stringId: "l4-string-south-branch", ratio: 3 / 4 }
  ],
  5: [
    { shardId: "l5-shard-1", stringId: "l5-string-horizontal", ratio: 1 / 3 },
    { shardId: "l5-shard-2", stringId: "l5-string-horizontal", ratio: 2 / 3 },
    { shardId: "l5-shard-3", stringId: "l5-string-ascending", ratio: 2 / 5 },
    { shardId: "l5-shard-4", stringId: "l5-string-descending", ratio: 3 / 5 }
  ],
  6: [
    { shardId: "l6-shard-1", stringId: "l6-string-reversed", ratio: 1 / 4 },
    { shardId: "l6-shard-2", stringId: "l6-string-reversed", ratio: 3 / 4 },
    { shardId: "l6-shard-3", stringId: "l6-string-vertical", ratio: 2 / 5 },
    { shardId: "l6-shard-4", stringId: "l6-string-baseline", ratio: 3 / 8 },
    { shardId: "l6-shard-5", stringId: "l6-string-baseline", ratio: 5 / 8 }
  ],
  7: [
    { shardId: "l7-shard-1", stringId: "l7-string-horizontal", ratio: 1 / 3 },
    { shardId: "l7-shard-2", stringId: "l7-string-horizontal", ratio: 2 / 3 },
    { shardId: "l7-shard-3", stringId: "l7-string-vertical", ratio: 1 / 4 },
    { shardId: "l7-shard-4", stringId: "l7-string-vertical", ratio: 3 / 4 },
    { shardId: "l7-shard-5", stringId: "l7-string-diag-nw-se", ratio: 2 / 5 },
    { shardId: "l7-shard-6", stringId: "l7-string-diag-sw-ne", ratio: 3 / 5 }
  ]
});

test("all 7 levels start unsolved, have no accidental idle win, and are physically solvable via forces and constraints", () => {
  const dt = 1 / 60;

  for (let level = 1; level <= TOTAL_LEVELS; level += 1) {
    const config = getLevelConfigForLevel(level);
    const physicsWorld = createPhysicsWorld();
    const constraintRegistry = createConstraintRegistry();
    const shardManager = createShardManager({ physicsWorld });
    const monochordSystem = createMonochordSystem();
    const resonanceSystem = createResonanceSystem();
    const tideSystem = createTideSystem();

    for (const s of config.shards) {
      const shard = createShard(s);
      shardManager.addShard(shard);
      if (s.constraint) {
        constraintRegistry.bindBody(shard.body, buildConstraint(s.constraint));
      }
    }
    for (const str of config.strings) {
      monochordSystem.addString(createMonochordString(str));
    }
    resonanceSystem.loadStrings(monochordSystem);
    resonanceSystem.setExplicitCouplings(config.couplings);
    tideSystem.configure(config.tide);

    // 1. Verify initial state is NOT pre-solved and idle simulation for 1s never wins
    const initEval = monochordSystem.evaluate(shardManager, config.evaluation);
    assert.equal(initEval.allMatched, false, `Level ${level} must not start pre-solved`);

    for (let i = 0; i < 60; i += 1) {
      tideSystem.update(dt, shardManager);
      const stepRes = physicsWorld.step(dt);
      const conRes = constraintRegistry.applyAll();
      const ev = monochordSystem.evaluate(shardManager, config.evaluation);
      resonanceSystem.update(dt, {
        shardsOrManager: shardManager,
        evaluationResult: ev,
        contactPadding: config.evaluation.contactPadding,
        includeStatic: config.evaluation.includeStatic,
        collisions: stepRes.collisions,
        constraintResults: conRes.results
      });
      assert.equal(ev.allMatched, false, `Level ${level} must not solve itself from idle`);
    }

    // 2. Drive each shard using real spring-damper forces (like player drag) under live tide & collisions
    const assignments = LEVEL_SOLUTIONS[level].map((entry) => ({
      shard: shardManager.getShard(entry.shardId),
      target: monochordSystem.getString(entry.stringId).getPointAtRatio(entry.ratio)
    }));

    let sustainTime = 0;
    let won = false;
    for (let frame = 0; frame < 600; frame += 1) {
      for (const { shard, target } of assignments) {
        const dx = target.x - shard.body.position.x;
        const dy = target.y - shard.body.position.y;
        const m = shard.body.mass;
        shard.body.applyForce({
          x: (dx * 180 - shard.body.velocity.x * 26) * m,
          y: (dy * 180 - shard.body.velocity.y * 26) * m
        });
      }

      tideSystem.update(dt, shardManager);
      const stepRes = physicsWorld.step(dt);
      const conRes = constraintRegistry.applyAll();
      const ev = monochordSystem.evaluate(shardManager, config.evaluation);
      resonanceSystem.update(dt, {
        shardsOrManager: shardManager,
        evaluationResult: ev,
        contactPadding: config.evaluation.contactPadding,
        includeStatic: config.evaluation.includeStatic,
        collisions: stepRes.collisions,
        constraintResults: conRes.results
      });

      const sb = resonanceSystem.getSoundboardState();
      if (ev.allMatched && sb.isResonant) {
        sustainTime += dt;
        if (sustainTime >= 0.6) {
          won = true;
          break;
        }
      } else {
        sustainTime = 0;
      }
    }

    assert.equal(
      won,
      true,
      `Level ${level} (${config.name}) must be physically solvable and reach 0.6s resonant victory`
    );
  }
});

test("campaign difficulty progresses monotonically in target count, tolerance precision, and tidal/coupling complexity", () => {
  const configs = Array.from({ length: TOTAL_LEVELS }, (_, i) => getLevelConfigForLevel(i + 1));
  const tolerances = configs.map((c) => c.strings[0].tolerance);

  // Tolerances tighten progressively from Level 1 (0.025) to Level 7 (0.015)
  for (let i = 1; i < tolerances.length; i += 1) {
    assert.ok(
      tolerances[i] <= tolerances[i - 1],
      `Level ${i + 1} tolerance (${tolerances[i]}) should be <= Level ${i} (${tolerances[i - 1]})`
    );
  }
  assert.ok(tolerances[6] < tolerances[0]);

  // Tide strength increases monotonically from Level 4 to Level 7
  for (let i = 4; i < 7; i += 1) {
    assert.ok(configs[i].tide.strength > configs[i - 1].tide.strength);
  }

  // Level 7 has the most couplings and targets
  assert.equal(configs[6].couplings.length, 6);
  const totalTargetsL7 = configs[6].strings.reduce((sum, s) => sum + s.targets.length, 0);
  assert.equal(totalTargetsL7, 6);
});
