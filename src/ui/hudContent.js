import { GAME_STATES, TOTAL_LEVELS } from "../core/gameState.js";

export const LEVEL_GUIDANCE = Object.freeze({
  1: Object.freeze({
    title: "First Resonance",
    objective: "Align the ruby shard to the 1:2 midpoint to sound the octave.",
    hint: "Drag the shard onto the golden ring and hold until resonance fills."
  }),
  2: Object.freeze({
    title: "Twin Frequencies",
    objective: "Tune both parallel strings to 1:3 and 2:3.",
    hint: "Upper and lower lanes are independent—align each shard to its ratio marker."
  }),
  3: Object.freeze({
    title: "Broken Symmetry",
    objective: "Balance diagonal shards around the central lead barrier.",
    hint: "Use the angled channels to settle each shard without colliding off-target."
  }),
  4: Object.freeze({
    title: "Tidal Labyrinth",
    objective: "Counter the horizontal ebb-and-flood tide across three coupled strings.",
    hint: "Watch the outer tide ring—amber warns before reversal, slack water calms the drift."
  }),
  5: Object.freeze({
    title: "Harmonic Convergence",
    objective: "Stabilize four shards across three intersecting, coupled strings.",
    hint: "Use slack water to lock distant targets while guarding harmonic integrity."
  }),
  6: Object.freeze({
    title: "The Reversing Axis",
    objective: "Calibrate five targets along asymmetrical and reversed channels.",
    hint: "Watch reversed ratio directions and anchor shards before the tide reverses."
  }),
  7: Object.freeze({
    title: "Kaleido Monochord",
    objective: "Harmonize all four rose-window axes against peak tidal currents.",
    hint: "All four strings share resonance—stabilize dissonant shards before integrity drains."
  })
});

export const TUTORIAL_ITEMS = Object.freeze([
  Object.freeze({
    label: "Strings & Ratios",
    text: "Each monochord string divides space into musical ratios (1:2, 1:3, 2:3)."
  }),
  Object.freeze({
    label: "Move & Align",
    text: "Click and drag stained-glass shards along their channels onto target rings."
  }),
  Object.freeze({
    label: "Resonance",
    text: "Aligned shards build standing waves—hold full alignment to harmonize the window."
  }),
  Object.freeze({
    label: "Tides (Levels 4–7)",
    text: "Later windows introduce ebb/flood currents with slack water and amber reversal warnings."
  })
]);

export const CONTROLS_SUMMARY = "Drag shards · R Restart · M Mute · Enter Continue";

export function getLevelGuidance(level) {
  return (
    LEVEL_GUIDANCE[level] || {
      title: `Window ${level}`,
      objective: "Align every shard with its target ratio.",
      hint: "Hold full resonance to complete the window."
    }
  );
}

/**
 * Build a pure, DOM-free view model for the gameplay HUD, tutorial, and screen overlays.
 */
export function buildHudViewModel({
  snapshot,
  levelConfig = null,
  evaluationState = null,
  audioState = null,
  tutorialDismissed = false
}) {
  const { state, level, totalLevels = TOTAL_LEVELS, attempt = 1, runtime = {} } = snapshot;
  const guidance = getLevelGuidance(level);
  const title = levelConfig?.name || guidance.title;
  const matched = evaluationState?.matchedTargets ?? 0;
  const totalTargets = evaluationState?.totalTargets ?? 0;
  const integrityPct = Math.round(
    Math.min(1, Math.max(0, typeof runtime.harmonicIntegrity === "number" ? runtime.harmonicIntegrity : 1)) *
      100
  );
  const tide = runtime.tide;
  const tidePhase = tide && tide.enabled ? String(tide.phase || "calm").toUpperCase() : "CALM";
  const tideWarning = Boolean(tide && tide.enabled && tide.isWarning);
  const muted = Boolean(audioState && audioState.muted);

  const showTutorial = state === GAME_STATES.PLAYING && level === 1 && !tutorialDismissed;

  let bannerHeading = "KALEIDO MONOCHORD";
  let bannerDetail = `${totalLevels} Rose Windows · Press Start Game or Enter`;

  if (state === GAME_STATES.PLAYING) {
    const tideText = tideWarning
      ? `${tidePhase} · REVERSING ${tide.secondsToReversal.toFixed(1)}s`
      : tidePhase;
    bannerHeading = `LEVEL ${level}/${totalLevels}: ${title} · ${tideText}`;
    bannerDetail = `Targets ${matched}/${totalTargets} · Integrity ${integrityPct}% · ${(runtime.elapsedTime || 0).toFixed(1)}s`;
  } else if (state === GAME_STATES.WON) {
    bannerHeading = `LEVEL ${level}/${totalLevels} HARMONIZED`;
    bannerDetail = `Time ${(runtime.elapsedTime || 0).toFixed(1)}s · Attempt ${attempt} · Integrity ${integrityPct}%`;
  } else if (state === GAME_STATES.LOST) {
    bannerHeading = `LEVEL ${level}/${totalLevels} DISSONANCE`;
    bannerDetail = `Integrity depleted after ${(runtime.elapsedTime || 0).toFixed(1)}s · Press Restart or R`;
  } else if (state === GAME_STATES.CAMPAIGN_DONE) {
    bannerHeading = "CAMPAIGN COMPLETE";
    bannerDetail = `All ${totalLevels} rose windows harmonized · Return to Menu to replay`;
  }

  return {
    state,
    level,
    totalLevels,
    title,
    objective: guidance.objective,
    hint: guidance.hint,
    controls: CONTROLS_SUMMARY,
    matchedTargets: matched,
    totalTargets,
    integrityPct,
    tideEnabled: Boolean(tide && tide.enabled),
    tidePhase,
    tideWarning,
    muted,
    showTutorial,
    tutorialItems: TUTORIAL_ITEMS,
    bannerHeading,
    bannerDetail
  };
}
