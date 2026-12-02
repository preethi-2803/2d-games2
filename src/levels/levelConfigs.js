import { TOTAL_LEVELS } from "../core/gameState.js";
import { RATIO_MODES } from "../entities/monochord.js";
import { BODY_TYPES } from "../physics/physicsBody.js";
import { SHAPE_TYPES } from "../physics/collision.js";
import { CONSTRAINT_TYPES } from "../physics/constraints.js";
import { normalizeTideConfig } from "../physics/tideSystem.js";

const SHARD_VISUALS = Object.freeze({
  RUBY: Object.freeze({
    fillColor: "rgba(196, 54, 88, 0.72)",
    strokeColor: "rgba(224, 190, 120, 0.85)",
    glowColor: "rgba(224, 190, 120, 0.42)",
    facetCount: 6,
    opacity: 1
  }),
  SAPPHIRE: Object.freeze({
    fillColor: "rgba(54, 118, 206, 0.72)",
    strokeColor: "rgba(224, 190, 120, 0.85)",
    glowColor: "rgba(140, 198, 255, 0.42)",
    facetCount: 6,
    opacity: 1
  }),
  GOLD: Object.freeze({
    fillColor: "rgba(222, 178, 86, 0.76)",
    strokeColor: "rgba(242, 236, 225, 0.88)",
    glowColor: "rgba(224, 190, 120, 0.48)",
    facetCount: 8,
    opacity: 1
  }),
  EMERALD: Object.freeze({
    fillColor: "rgba(42, 152, 126, 0.72)",
    strokeColor: "rgba(224, 190, 120, 0.85)",
    glowColor: "rgba(123, 224, 190, 0.4)",
    facetCount: 5,
    opacity: 1
  }),
  AMETHYST: Object.freeze({
    fillColor: "rgba(142, 82, 194, 0.72)",
    strokeColor: "rgba(224, 190, 120, 0.85)",
    glowColor: "rgba(189, 148, 240, 0.4)",
    facetCount: 6,
    opacity: 1
  }),
  AMBER: Object.freeze({
    fillColor: "rgba(208, 104, 64, 0.74)",
    strokeColor: "rgba(224, 190, 120, 0.85)",
    glowColor: "rgba(240, 168, 120, 0.4)",
    facetCount: 5,
    opacity: 1
  }),
  STATIC_LEAD: Object.freeze({
    fillColor: "rgba(26, 32, 48, 0.9)",
    strokeColor: "rgba(224, 190, 120, 0.72)",
    glowColor: "rgba(224, 190, 120, 0.18)",
    facetCount: 4,
    opacity: 0.95
  })
});

function createTargetDescriptor(id, numerator, denominator, tolerance) {
  const target = {
    id,
    numerator,
    denominator,
    mode: RATIO_MODES.PART_TO_WHOLE
  };
  if (tolerance !== undefined) {
    target.tolerance = tolerance;
  }
  return Object.freeze(target);
}

function createStringDescriptor({ id, x1, y1, x2, y2, tolerance, targets }) {
  return Object.freeze({
    id,
    start: Object.freeze({ x: x1, y: y1 }),
    end: Object.freeze({ x: x2, y: y2 }),
    tolerance,
    targets: Object.freeze(targets.slice())
  });
}

function horizontalConstraint(y, minX, maxX) {
  return Object.freeze({
    type: "horizontal",
    y,
    minX,
    maxX
  });
}

function verticalConstraint(x, minY, maxY) {
  return Object.freeze({
    type: "vertical",
    x,
    minY,
    maxY
  });
}

function lineConstraint(originX, originY, axisX, axisY, minExtent, maxExtent) {
  return Object.freeze({
    type: CONSTRAINT_TYPES.LINE,
    origin: Object.freeze({ x: originX, y: originY }),
    axis: Object.freeze({ x: axisX, y: axisY }),
    minExtent,
    maxExtent
  });
}

function boxConstraint(minX, maxX, minY, maxY) {
  return Object.freeze({
    type: CONSTRAINT_TYPES.BOX,
    minX,
    maxX,
    minY,
    maxY
  });
}

function createShardDescriptor({
  id,
  shape,
  x,
  y,
  mass,
  linearDamping,
  isStatic = false,
  restitution = 0.1,
  visual,
  constraint
}) {
  const descriptor = {
    id,
    shape: Object.freeze(shape),
    position: Object.freeze({ x, y }),
    velocity: Object.freeze({ x: 0, y: 0 }),
    acceleration: Object.freeze({ x: 0, y: 0 }),
    type: isStatic ? BODY_TYPES.STATIC : BODY_TYPES.DYNAMIC,
    isStatic,
    linearDamping: isStatic ? 0 : linearDamping,
    offset: Object.freeze({ x: 0, y: 0 }),
    restitution,
    visual: Object.freeze({ ...visual })
  };
  if (!isStatic) {
    descriptor.mass = mass;
    if (constraint !== undefined) {
      descriptor.constraint = constraint;
    }
  }
  return Object.freeze(descriptor);
}

function createCircleShardDescriptor({
  id,
  x,
  y,
  radius = 16,
  mass = 1,
  linearDamping = 6,
  isStatic = false,
  restitution = 0.1,
  visual = SHARD_VISUALS.RUBY,
  constraint
}) {
  return createShardDescriptor({
    id,
    shape: { type: SHAPE_TYPES.CIRCLE, radius },
    x,
    y,
    mass,
    linearDamping,
    isStatic,
    restitution,
    visual,
    constraint
  });
}

function createAabbShardDescriptor({
  id,
  x,
  y,
  width = 28,
  height = 28,
  mass = 1.2,
  linearDamping = 6.5,
  isStatic = false,
  restitution = 0.1,
  visual = SHARD_VISUALS.SAPPHIRE,
  constraint
}) {
  return createShardDescriptor({
    id,
    shape: { type: SHAPE_TYPES.AABB, width, height },
    x,
    y,
    mass,
    linearDamping,
    isStatic,
    restitution,
    visual,
    constraint
  });
}

function createCouplingDescriptor(fromStringId, toStringId, factor, bidirectional = true) {
  return Object.freeze({
    fromStringId,
    toStringId,
    factor,
    bidirectional
  });
}

/**
 * Validate declarative inter-string coupling descriptors against a level's strings.
 *
 * @param {unknown} couplings
 * @param {Array<{ id: string }>} strings
 * @returns {Array<{ fromStringId: string, toStringId: string, factor: number, bidirectional: boolean }>}
 */
export function validateLevelCouplings(couplings, strings) {
  if (!Array.isArray(strings)) {
    throw new TypeError("strings must be an array.");
  }
  const stringIds = new Set();
  for (let i = 0; i < strings.length; i += 1) {
    const str = strings[i];
    if (!str || typeof str !== "object" || typeof str.id !== "string" || str.id.trim().length === 0) {
      throw new TypeError(`strings[${i}] must expose a non-empty string id.`);
    }
    stringIds.add(str.id);
  }

  if (couplings === undefined) {
    return [];
  }
  if (!Array.isArray(couplings)) {
    throw new TypeError("couplings must be an array when provided.");
  }

  const seenDirectedPairs = new Set();
  const normalized = new Array(couplings.length);

  for (let i = 0; i < couplings.length; i += 1) {
    const entry = couplings[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError(`couplings[${i}] must be a plain coupling object.`);
    }

    const { fromStringId, toStringId, factor, bidirectional = true } = entry;
    if (typeof fromStringId !== "string" || fromStringId.trim().length === 0) {
      throw new TypeError(`couplings[${i}].fromStringId must be a non-empty string.`);
    }
    if (typeof toStringId !== "string" || toStringId.trim().length === 0) {
      throw new TypeError(`couplings[${i}].toStringId must be a non-empty string.`);
    }
    if (!stringIds.has(fromStringId)) {
      throw new RangeError(
        `couplings[${i}].fromStringId "${fromStringId}" does not match any string in this level.`
      );
    }
    if (!stringIds.has(toStringId)) {
      throw new RangeError(
        `couplings[${i}].toStringId "${toStringId}" does not match any string in this level.`
      );
    }
    if (fromStringId === toStringId) {
      throw new RangeError(
        `couplings[${i}] cannot self-connect string "${fromStringId}".`
      );
    }
    if (typeof factor !== "number" || !Number.isFinite(factor)) {
      throw new TypeError(`couplings[${i}].factor must be a finite number.`);
    }
    if (factor < 0 || factor > 1) {
      throw new RangeError(`couplings[${i}].factor must be in [0, 1].`);
    }
    if (typeof bidirectional !== "boolean") {
      throw new TypeError(`couplings[${i}].bidirectional must be a boolean.`);
    }

    const forwardKey = `${fromStringId}\0${toStringId}`;
    const reverseKey = `${toStringId}\0${fromStringId}`;
    if (seenDirectedPairs.has(forwardKey) || (bidirectional && seenDirectedPairs.has(reverseKey))) {
      throw new Error(
        `Duplicate coupling pair between "${fromStringId}" and "${toStringId}".`
      );
    }
    seenDirectedPairs.add(forwardKey);
    if (bidirectional) {
      seenDirectedPairs.add(reverseKey);
    }

    normalized[i] = Object.freeze({
      fromStringId,
      toStringId,
      factor,
      bidirectional
    });
  }

  return normalized;
}

function createLevelConfig({
  level,
  name,
  strings,
  shards,
  couplings = [],
  tide = { enabled: false },
  evaluation
}) {
  const validatedCouplings = validateLevelCouplings(couplings, strings);
  const normalizedTide = normalizeTideConfig(tide);
  return Object.freeze({
    level,
    name,
    strings: Object.freeze(strings.slice()),
    shards: Object.freeze(shards.slice()),
    couplings: Object.freeze(validatedCouplings),
    tide: Object.freeze({
      ...normalizedTide,
      axis: Object.freeze({ ...normalizedTide.axis })
    }),
    evaluation: Object.freeze({
      contactPadding: evaluation.contactPadding,
      includeStatic: evaluation.includeStatic
    })
  });
}

function cloneTargetDescriptor(target) {
  const cloned = {
    id: target.id,
    numerator: target.numerator,
    denominator: target.denominator,
    mode: target.mode
  };
  if (target.tolerance !== undefined) {
    cloned.tolerance = target.tolerance;
  }
  return cloned;
}

function cloneConstraintDescriptor(constraint) {
  if (constraint.type === CONSTRAINT_TYPES.LINE) {
    return {
      type: CONSTRAINT_TYPES.LINE,
      origin: { x: constraint.origin.x, y: constraint.origin.y },
      axis: { x: constraint.axis.x, y: constraint.axis.y },
      minExtent: constraint.minExtent,
      maxExtent: constraint.maxExtent
    };
  }
  return { ...constraint };
}

function cloneShardDescriptor(shard) {
  const cloned = {
    id: shard.id,
    shape: { ...shard.shape },
    position: { x: shard.position.x, y: shard.position.y },
    velocity: { x: shard.velocity.x, y: shard.velocity.y },
    acceleration: { x: shard.acceleration.x, y: shard.acceleration.y },
    type: shard.type,
    isStatic: shard.isStatic,
    linearDamping: shard.linearDamping,
    offset: { x: shard.offset.x, y: shard.offset.y },
    restitution: shard.restitution,
    visual: { ...shard.visual }
  };
  if (shard.mass !== undefined) {
    cloned.mass = shard.mass;
  }
  if (shard.constraint !== undefined) {
    cloned.constraint = cloneConstraintDescriptor(shard.constraint);
  }
  return cloned;
}

function cloneCouplingDescriptor(coupling) {
  return {
    fromStringId: coupling.fromStringId,
    toStringId: coupling.toStringId,
    factor: coupling.factor,
    bidirectional: coupling.bidirectional
  };
}

function cloneTideDescriptor(tide) {
  return {
    enabled: tide.enabled,
    axis: { x: tide.axis.x, y: tide.axis.y },
    strength: tide.strength,
    periodSeconds: tide.periodSeconds,
    slackSeconds: tide.slackSeconds,
    warningSeconds: tide.warningSeconds
  };
}

function cloneLevelConfig(config) {
  return {
    level: config.level,
    name: config.name,
    strings: config.strings.map((str) => ({
      id: str.id,
      start: { x: str.start.x, y: str.start.y },
      end: { x: str.end.x, y: str.end.y },
      tolerance: str.tolerance,
      targets: str.targets.map(cloneTargetDescriptor)
    })),
    shards: config.shards.map(cloneShardDescriptor),
    couplings: config.couplings.map(cloneCouplingDescriptor),
    tide: cloneTideDescriptor(config.tide),
    evaluation: {
      contactPadding: config.evaluation.contactPadding,
      includeStatic: config.evaluation.includeStatic
    }
  };
}

/**
 * Declarative gameplay configurations for all 7 campaign levels in
 * 1280x720 world coordinates, aligned with ROSE_WINDOW_LAYOUTS.
 */
export const LEVEL_CONFIGS = Object.freeze([
  // Level 1: First Resonance — one shard, one 1:2 target
  createLevelConfig({
    level: 1,
    name: "First Resonance",
    strings: [
      createStringDescriptor({
        id: "l1-string-main",
        x1: 340,
        y1: 360,
        x2: 940,
        y2: 360,
        tolerance: 0.025,
        targets: [createTargetDescriptor("l1-target-half", 1, 2)]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l1-shard-1",
        x: 440,
        y: 360,
        radius: 18,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.RUBY,
        constraint: horizontalConstraint(360, 358, 922)
      })
    ],
    evaluation: {
      contactPadding: 4,
      includeStatic: false
    }
  }),

  // Level 2: Twin Frequencies — two shards, two simultaneous targets
  createLevelConfig({
    level: 2,
    name: "Twin Frequencies",
    strings: [
      createStringDescriptor({
        id: "l2-string-upper",
        x1: 380,
        y1: 270,
        x2: 900,
        y2: 270,
        tolerance: 0.022,
        targets: [createTargetDescriptor("l2-target-upper-third", 1, 3)]
      }),
      createStringDescriptor({
        id: "l2-string-lower",
        x1: 380,
        y1: 450,
        x2: 900,
        y2: 450,
        tolerance: 0.022,
        targets: [createTargetDescriptor("l2-target-lower-two-thirds", 2, 3)]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l2-shard-1",
        x: 450,
        y: 270,
        radius: 17,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.SAPPHIRE,
        constraint: horizontalConstraint(270, 397, 883)
      }),
      createCircleShardDescriptor({
        id: "l2-shard-2",
        x: 830,
        y: 450,
        radius: 17,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.EMERALD,
        constraint: horizontalConstraint(450, 397, 883)
      })
    ],
    evaluation: {
      contactPadding: 4,
      includeStatic: false
    }
  }),

  // Level 3: Broken Symmetry — angled asymmetrical channel, one 1:3 target
  createLevelConfig({
    level: 3,
    name: "Broken Symmetry",
    strings: [
      createStringDescriptor({
        id: "l3-string-diagonal",
        x1: 380,
        y1: 260,
        x2: 760,
        y2: 480,
        tolerance: 0.02,
        targets: [createTargetDescriptor("l3-target-third", 1, 3)]
      })
    ],
    shards: [
      createAabbShardDescriptor({
        id: "l3-shard-1",
        x: 690,
        y: 440,
        width: 30,
        height: 30,
        mass: 1.2,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.AMBER,
        constraint: lineConstraint(380, 260, 380, 220, 30, 409)
      }),
      createCircleShardDescriptor({
        id: "l3-shard-anchor",
        x: 830,
        y: 360,
        radius: 16,
        isStatic: true,
        visual: SHARD_VISUALS.STATIC_LEAD
      })
    ],
    evaluation: {
      contactPadding: 3,
      includeStatic: false
    }
  }),

  // Level 4: Tidal Labyrinth — 3 strings across branching channels + static center gate
  createLevelConfig({
    level: 4,
    name: "Tidal Labyrinth",
    strings: [
      createStringDescriptor({
        id: "l4-string-west",
        x1: 350,
        y1: 360,
        x2: 535,
        y2: 360,
        tolerance: 0.02,
        targets: [createTargetDescriptor("l4-target-west-half", 1, 2)]
      }),
      createStringDescriptor({
        id: "l4-string-north-branch",
        x1: 745,
        y1: 300,
        x2: 930,
        y2: 230,
        tolerance: 0.02,
        targets: [createTargetDescriptor("l4-target-north-quarter", 1, 4)]
      }),
      createStringDescriptor({
        id: "l4-string-south-branch",
        x1: 745,
        y1: 420,
        x2: 930,
        y2: 490,
        tolerance: 0.02,
        targets: [createTargetDescriptor("l4-target-south-three-quarters", 3, 4)]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l4-shard-1",
        x: 385,
        y: 360,
        radius: 16,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.SAPPHIRE,
        constraint: horizontalConstraint(360, 366, 519)
      }),
      createAabbShardDescriptor({
        id: "l4-shard-2",
        x: 640,
        y: 305,
        width: 28,
        height: 28,
        mass: 1.15,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.EMERALD,
        constraint: boxConstraint(564, 916, 244, 346)
      }),
      createCircleShardDescriptor({
        id: "l4-shard-3",
        x: 640,
        y: 415,
        radius: 16,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.GOLD,
        constraint: boxConstraint(566, 914, 376, 474)
      }),
      createAabbShardDescriptor({
        id: "l4-shard-gate",
        x: 640,
        y: 360,
        width: 34,
        height: 34,
        isStatic: true,
        visual: SHARD_VISUALS.STATIC_LEAD
      })
    ],
    couplings: [
      createCouplingDescriptor("l4-string-west", "l4-string-north-branch", 0.35, true),
      createCouplingDescriptor("l4-string-west", "l4-string-south-branch", 0.35, true)
    ],
    tide: {
      enabled: true,
      axis: { x: 1, y: 0 },
      strength: 130,
      periodSeconds: 16,
      slackSeconds: 2,
      warningSeconds: 2
    },
    evaluation: {
      contactPadding: 3,
      includeStatic: false
    }
  }),

  // Level 5: Harmonic Convergence — 3 intersecting strings, 4 targets, 4 dynamic shards
  createLevelConfig({
    level: 5,
    name: "Harmonic Convergence",
    strings: [
      createStringDescriptor({
        id: "l5-string-horizontal",
        x1: 370,
        y1: 360,
        x2: 910,
        y2: 360,
        tolerance: 0.018,
        targets: [
          createTargetDescriptor("l5-target-horiz-one-third", 1, 3),
          createTargetDescriptor("l5-target-horiz-two-thirds", 2, 3)
        ]
      }),
      createStringDescriptor({
        id: "l5-string-ascending",
        x1: 510,
        y1: 585,
        x2: 770,
        y2: 135,
        tolerance: 0.018,
        targets: [createTargetDescriptor("l5-target-asc-two-fifths", 2, 5)]
      }),
      createStringDescriptor({
        id: "l5-string-descending",
        x1: 510,
        y1: 135,
        x2: 770,
        y2: 585,
        tolerance: 0.018,
        targets: [createTargetDescriptor("l5-target-desc-three-fifths", 3, 5)]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l5-shard-1",
        x: 420,
        y: 360,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.GOLD,
        constraint: horizontalConstraint(360, 385, 895)
      }),
      createCircleShardDescriptor({
        id: "l5-shard-2",
        x: 860,
        y: 360,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.RUBY,
        constraint: horizontalConstraint(360, 385, 895)
      }),
      createAabbShardDescriptor({
        id: "l5-shard-3",
        x: 540,
        y: 533,
        width: 28,
        height: 28,
        mass: 1.2,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.SAPPHIRE,
        constraint: lineConstraint(510, 585, 260, -450, 28, 491)
      }),
      createAabbShardDescriptor({
        id: "l5-shard-4",
        x: 540,
        y: 187,
        width: 28,
        height: 28,
        mass: 1.2,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.GOLD,
        constraint: lineConstraint(510, 135, 260, 450, 28, 491)
      })
    ],
    couplings: [
      createCouplingDescriptor("l5-string-horizontal", "l5-string-ascending", 0.32, true),
      createCouplingDescriptor("l5-string-horizontal", "l5-string-descending", 0.32, true),
      createCouplingDescriptor("l5-string-ascending", "l5-string-descending", 0.32, true)
    ],
    tide: {
      enabled: true,
      axis: { x: 0.866, y: 0.5 },
      strength: 170,
      periodSeconds: 14,
      slackSeconds: 1.8,
      warningSeconds: 2
    },
    evaluation: {
      contactPadding: 2,
      includeStatic: false
    }
  }),

  // Level 6: The Reversing Axis — 3 asymmetrically oriented strings (one reversed), 5 targets
  createLevelConfig({
    level: 6,
    name: "The Reversing Axis",
    strings: [
      createStringDescriptor({
        id: "l6-string-reversed",
        x1: 860,
        y1: 210,
        x2: 420,
        y2: 490,
        tolerance: 0.016,
        targets: [
          createTargetDescriptor("l6-target-rev-quarter", 1, 4),
          createTargetDescriptor("l6-target-rev-three-quarters", 3, 4)
        ]
      }),
      createStringDescriptor({
        id: "l6-string-vertical",
        x1: 650,
        y1: 150,
        x2: 650,
        y2: 570,
        tolerance: 0.016,
        targets: [createTargetDescriptor("l6-target-vert-two-fifths", 2, 5)]
      }),
      createStringDescriptor({
        id: "l6-string-baseline",
        x1: 430,
        y1: 520,
        x2: 880,
        y2: 520,
        tolerance: 0.016,
        targets: [
          createTargetDescriptor("l6-target-base-three-eighths", 3, 8),
          createTargetDescriptor("l6-target-base-five-eighths", 5, 8)
        ]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l6-shard-1",
        x: 816,
        y: 238,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.AMETHYST,
        constraint: lineConstraint(860, 210, -440, 280, 15, 506)
      }),
      createCircleShardDescriptor({
        id: "l6-shard-2",
        x: 464,
        y: 462,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.AMBER,
        constraint: lineConstraint(860, 210, -440, 280, 15, 506)
      }),
      createAabbShardDescriptor({
        id: "l6-shard-3",
        x: 650,
        y: 192,
        width: 26,
        height: 26,
        mass: 1.25,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.EMERALD,
        constraint: verticalConstraint(650, 163, 557)
      }),
      createCircleShardDescriptor({
        id: "l6-shard-4",
        x: 475,
        y: 520,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.RUBY,
        constraint: horizontalConstraint(520, 445, 865)
      }),
      createCircleShardDescriptor({
        id: "l6-shard-5",
        x: 835,
        y: 520,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.AMETHYST,
        constraint: horizontalConstraint(520, 445, 865)
      }),
      createAabbShardDescriptor({
        id: "l6-shard-anchor",
        x: 465,
        y: 240,
        width: 32,
        height: 32,
        isStatic: true,
        visual: SHARD_VISUALS.STATIC_LEAD
      })
    ],
    couplings: [
      createCouplingDescriptor("l6-string-reversed", "l6-string-vertical", 0.38, true),
      createCouplingDescriptor("l6-string-vertical", "l6-string-baseline", 0.38, true)
    ],
    tide: {
      enabled: true,
      axis: { x: -0.78, y: 0.62 },
      strength: 210,
      periodSeconds: 12,
      slackSeconds: 1.6,
      warningSeconds: 2
    },
    evaluation: {
      contactPadding: 2,
      includeStatic: false
    }
  }),

  // Level 7: Kaleido Monochord — 4-string radial finale, 6 targets, precision tolerance
  createLevelConfig({
    level: 7,
    name: "Kaleido Monochord",
    strings: [
      createStringDescriptor({
        id: "l7-string-horizontal",
        x1: 350,
        y1: 360,
        x2: 930,
        y2: 360,
        tolerance: 0.015,
        targets: [
          createTargetDescriptor("l7-target-horiz-one-third", 1, 3),
          createTargetDescriptor("l7-target-horiz-two-thirds", 2, 3)
        ]
      }),
      createStringDescriptor({
        id: "l7-string-vertical",
        x1: 640,
        y1: 110,
        x2: 640,
        y2: 610,
        tolerance: 0.015,
        targets: [
          createTargetDescriptor("l7-target-vert-quarter", 1, 4),
          createTargetDescriptor("l7-target-vert-three-quarters", 3, 4)
        ]
      }),
      createStringDescriptor({
        id: "l7-string-diag-nw-se",
        x1: 445,
        y1: 165,
        x2: 835,
        y2: 555,
        tolerance: 0.015,
        targets: [createTargetDescriptor("l7-target-diag1-two-fifths", 2, 5)]
      }),
      createStringDescriptor({
        id: "l7-string-diag-sw-ne",
        x1: 445,
        y1: 555,
        x2: 835,
        y2: 165,
        tolerance: 0.015,
        targets: [createTargetDescriptor("l7-target-diag2-three-fifths", 3, 5)]
      })
    ],
    shards: [
      createCircleShardDescriptor({
        id: "l7-shard-1",
        x: 390,
        y: 360,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.RUBY,
        constraint: horizontalConstraint(360, 365, 915)
      }),
      createCircleShardDescriptor({
        id: "l7-shard-2",
        x: 890,
        y: 360,
        radius: 15,
        mass: 1,
        linearDamping: 6,
        visual: SHARD_VISUALS.SAPPHIRE,
        constraint: horizontalConstraint(360, 365, 915)
      }),
      createAabbShardDescriptor({
        id: "l7-shard-3",
        x: 640,
        y: 155,
        width: 26,
        height: 26,
        mass: 1.2,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.GOLD,
        constraint: verticalConstraint(640, 123, 597)
      }),
      createAabbShardDescriptor({
        id: "l7-shard-4",
        x: 640,
        y: 565,
        width: 26,
        height: 26,
        mass: 1.2,
        linearDamping: 6.5,
        visual: SHARD_VISUALS.EMERALD,
        constraint: verticalConstraint(640, 123, 597)
      }),
      createCircleShardDescriptor({
        id: "l7-shard-5",
        x: 484,
        y: 204,
        radius: 14,
        mass: 1.1,
        linearDamping: 6.2,
        visual: SHARD_VISUALS.AMETHYST,
        constraint: lineConstraint(445, 165, 390, 390, 14, 537)
      }),
      createCircleShardDescriptor({
        id: "l7-shard-6",
        x: 796,
        y: 204,
        radius: 14,
        mass: 1.1,
        linearDamping: 6.2,
        visual: SHARD_VISUALS.AMBER,
        constraint: lineConstraint(445, 555, 390, -390, 14, 537)
      }),
      createAabbShardDescriptor({
        id: "l7-shard-core",
        x: 640,
        y: 360,
        width: 32,
        height: 32,
        isStatic: true,
        visual: SHARD_VISUALS.STATIC_LEAD
      })
    ],
    couplings: [
      createCouplingDescriptor("l7-string-horizontal", "l7-string-vertical", 0.2, true),
      createCouplingDescriptor("l7-string-horizontal", "l7-string-diag-nw-se", 0.2, true),
      createCouplingDescriptor("l7-string-horizontal", "l7-string-diag-sw-ne", 0.2, true),
      createCouplingDescriptor("l7-string-vertical", "l7-string-diag-nw-se", 0.2, true),
      createCouplingDescriptor("l7-string-vertical", "l7-string-diag-sw-ne", 0.2, true),
      createCouplingDescriptor("l7-string-diag-nw-se", "l7-string-diag-sw-ne", 0.2, true)
    ],
    tide: {
      enabled: true,
      axis: { x: 0.707, y: 0.707 },
      strength: 240,
      periodSeconds: 11,
      slackSeconds: 1.5,
      warningSeconds: 2
    },
    evaluation: {
      contactPadding: 0,
      includeStatic: false
    }
  })
]);

/**
 * Return a defensive copy of the declarative gameplay configuration for a 1-based level (1..7).
 *
 * @param {number} level Integer level number in [1, TOTAL_LEVELS]
 */
export function getLevelConfigForLevel(level) {
  if (typeof level !== "number" || !Number.isFinite(level)) {
    throw new TypeError("level must be a finite number.");
  }
  if (!Number.isInteger(level) || level < 1 || level > TOTAL_LEVELS) {
    throw new RangeError(`level must be an integer between 1 and ${TOTAL_LEVELS}.`);
  }
  return cloneLevelConfig(LEVEL_CONFIGS[level - 1]);
}
