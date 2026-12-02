import { TOTAL_LEVELS } from "../core/gameState.js";

const COLORS = Object.freeze({
  RUBY: "rgba(196, 54, 88, 0.62)",
  SAPPHIRE: "rgba(54, 118, 206, 0.62)",
  GOLD: "rgba(222, 178, 86, 0.62)",
  EMERALD: "rgba(42, 152, 126, 0.62)",
  AMETHYST: "rgba(142, 82, 194, 0.62)",
  AMBER: "rgba(208, 104, 64, 0.62)"
});

const DEFAULT_CENTER = Object.freeze({ x: 640, y: 360 });
const DEFAULT_RING_FACTORS = Object.freeze([1.06, 1, 0.72, 0.42, 0.16]);
const FULL_PALETTE = Object.freeze([
  COLORS.RUBY,
  COLORS.SAPPHIRE,
  COLORS.GOLD,
  COLORS.EMERALD,
  COLORS.AMETHYST,
  COLORS.AMBER
]);

function lineChannel(x1, y1, x2, y2, width = 36) {
  return Object.freeze({
    kind: "line",
    start: Object.freeze({ x: x1, y: y1 }),
    end: Object.freeze({ x: x2, y: y2 }),
    width
  });
}

function boxChannel(minX, maxX, minY, maxY, cornerRadius = 12) {
  return Object.freeze({
    kind: "box",
    minX,
    maxX,
    minY,
    maxY,
    cornerRadius
  });
}

function createLevelLayout({
  center = DEFAULT_CENTER,
  outerRadius = 270,
  innerRadius = 104,
  sectorCount = 12,
  rotationOffset = -Math.PI / 2,
  ringFactors = DEFAULT_RING_FACTORS,
  palette = FULL_PALETTE,
  channels = []
}) {
  return Object.freeze({
    center: Object.freeze({ x: center.x, y: center.y }),
    outerRadius,
    innerRadius,
    sectorCount,
    rotationOffset,
    ringFactors: Object.freeze(ringFactors.slice()),
    palette: Object.freeze(palette.slice()),
    channels: Object.freeze(channels.slice())
  });
}

function cloneLayout(layout) {
  return {
    center: { x: layout.center.x, y: layout.center.y },
    outerRadius: layout.outerRadius,
    innerRadius: layout.innerRadius,
    sectorCount: layout.sectorCount,
    rotationOffset: layout.rotationOffset,
    ringFactors: layout.ringFactors.slice(),
    palette: layout.palette.slice(),
    channels: layout.channels.map((channel) =>
      channel.kind === "line"
        ? {
            kind: "line",
            start: { x: channel.start.x, y: channel.start.y },
            end: { x: channel.end.x, y: channel.end.y },
            width: channel.width
          }
        : {
            kind: "box",
            minX: channel.minX,
            maxX: channel.maxX,
            minY: channel.minY,
            maxY: channel.maxY,
            cornerRadius: channel.cornerRadius
          }
    )
  };
}

/**
 * Declarative rose-window layouts for the 7 planned playable levels in
 * 1280x720 logical world coordinates:
 * 1. First Resonance
 * 2. Twin Frequencies
 * 3. Broken Symmetry
 * 4. Tidal Labyrinth
 * 5. Harmonic Convergence
 * 6. The Reversing Axis
 * 7. Kaleido Monochord
 */
export const ROSE_WINDOW_LAYOUTS = Object.freeze([
  // 1. First Resonance — simple 12-sector design, one straight central channel
  createLevelLayout({
    outerRadius: 270,
    innerRadius: 112,
    sectorCount: 12,
    rotationOffset: -Math.PI / 2,
    channels: [lineChannel(340, 360, 940, 360, 40)]
  }),

  // 2. Twin Frequencies — symmetrical split channels and dual-lane arrangement
  createLevelLayout({
    outerRadius: 275,
    innerRadius: 96,
    sectorCount: 8,
    rotationOffset: -Math.PI / 8,
    ringFactors: [1.06, 1, 0.78, 0.5, 0.22],
    palette: [COLORS.SAPPHIRE, COLORS.EMERALD, COLORS.GOLD, COLORS.AMETHYST],
    channels: [
      lineChannel(380, 270, 900, 270, 38),
      lineChannel(380, 450, 900, 450, 38)
    ]
  }),

  // 3. Broken Symmetry — deliberately rotated and asymmetrical design
  createLevelLayout({
    center: { x: 620, y: 360 },
    outerRadius: 265,
    innerRadius: 88,
    sectorCount: 9,
    rotationOffset: -Math.PI / 2 + Math.PI / 9,
    ringFactors: [1.05, 1, 0.68, 0.34],
    palette: [COLORS.RUBY, COLORS.AMBER, COLORS.GOLD, COLORS.AMETHYST],
    channels: [
      lineChannel(380, 260, 760, 480, 36),
      lineChannel(830, 190, 830, 530, 36)
    ]
  }),

  // 4. Tidal Labyrinth — branching channel arrangement with space for future gates
  createLevelLayout({
    outerRadius: 280,
    innerRadius: 108,
    sectorCount: 16,
    rotationOffset: -Math.PI / 2,
    ringFactors: [1.06, 1, 0.76, 0.54, 0.28],
    palette: [COLORS.SAPPHIRE, COLORS.EMERALD, COLORS.GOLD],
    channels: [
      lineChannel(350, 360, 535, 360, 36),
      boxChannel(550, 730, 270, 450, 14),
      lineChannel(745, 300, 930, 230, 34),
      lineChannel(745, 420, 930, 490, 34)
    ]
  }),

  // 5. Harmonic Convergence — intersecting and converging channels
  createLevelLayout({
    outerRadius: 275,
    innerRadius: 90,
    sectorCount: 6,
    rotationOffset: -Math.PI / 2,
    ringFactors: [1.07, 1, 0.66, 0.33],
    palette: [COLORS.GOLD, COLORS.RUBY, COLORS.SAPPHIRE],
    channels: [
      lineChannel(370, 360, 910, 360, 34),
      lineChannel(510, 585, 770, 135, 34),
      lineChannel(510, 135, 770, 585, 34)
    ]
  }),

  // 6. The Reversing Axis — multiple differently oriented channels and asymmetric geometry
  createLevelLayout({
    center: { x: 660, y: 360 },
    outerRadius: 270,
    innerRadius: 92,
    sectorCount: 10,
    rotationOffset: -Math.PI / 5,
    ringFactors: [1.05, 1, 0.74, 0.46, 0.2],
    palette: [COLORS.AMETHYST, COLORS.AMBER, COLORS.EMERALD, COLORS.RUBY],
    channels: [
      lineChannel(420, 490, 860, 210, 34),
      lineChannel(650, 150, 650, 570, 34),
      lineChannel(430, 520, 880, 520, 34),
      boxChannel(410, 520, 190, 290, 10)
    ]
  }),

  // 7. Kaleido Monochord — complex finale combining radial symmetry and multiple channels
  createLevelLayout({
    outerRadius: 288,
    innerRadius: 104,
    sectorCount: 12,
    rotationOffset: -Math.PI / 2,
    ringFactors: [1.08, 1, 0.82, 0.58, 0.36, 0.15],
    palette: FULL_PALETTE,
    channels: [
      boxChannel(585, 695, 305, 415, 16),
      lineChannel(350, 360, 930, 360, 36),
      lineChannel(640, 110, 640, 610, 34),
      lineChannel(445, 165, 835, 555, 32),
      lineChannel(445, 555, 835, 165, 32)
    ]
  })
]);

/**
 * Return a defensive copy of the rose-window layout for a 1-based campaign level (1..7).
 *
 * @param {number} level Integer level number in [1, TOTAL_LEVELS]
 */
export function getRoseWindowLayoutForLevel(level) {
  if (typeof level !== "number" || !Number.isFinite(level)) {
    throw new TypeError("level must be a finite number.");
  }
  if (!Number.isInteger(level) || level < 1 || level > TOTAL_LEVELS) {
    throw new RangeError(`level must be an integer between 1 and ${TOTAL_LEVELS}.`);
  }
  return cloneLayout(ROSE_WINDOW_LAYOUTS[level - 1]);
}
