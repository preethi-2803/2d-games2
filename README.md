# G1648 – Kaleido Monochord

A hard 2D physics puzzle game inspired by stained-glass cathedral rose windows, monochord acoustic strings, symmetry shards, and tidal currents.

## Game Overview

- **Title:** G1648 – Kaleido Monochord
- **Genre:** Hard Physics Puzzle
- **Target Scope:** 7 handcrafted playable levels
- **Input:** Keyboard and mouse
- **Audio:** Procedural Web Audio with mute support
- **Theme:** Stained-glass rose windows, monochord strings, symmetry shards, and tidal currents

## Technology Stack

- HTML5 (`index.html`)
- CSS3 (`styles/main.css`)
- Vanilla JavaScript with native ES modules (`src/main.js`)
- HTML5 2D Canvas API
- Zero external libraries, bundlers, or runtime dependencies

## Folder Structure

```text
2d games2/
├── index.html
├── README.md
├── styles/
│   └── main.css
└── src/
    ├── main.js
    ├── core/
    ├── physics/
    ├── levels/
    ├── render/
    └── audio/
```

## How to Run Locally

Because `index.html` loads `src/main.js` as a native ES module (`<script type="module">`), serve the workspace root (`2d games2/`) over HTTP rather than opening `index.html` directly via `file://`.

### Option 1: VS Code Live Server

1. Open the `2d games2` workspace folder in VS Code.
2. Click **Go Live** (Live Server extension) on `index.html`.

### Option 2: Local HTTP Server (Node.js or Python)

From inside `2d games2/`:

- **Node.js (`npx serve`):**
  ```sh
  npx serve .
  ```
- **Python 3:**
  ```sh
  python -m http.server 8080
  ```
  Then open `http://localhost:8080/` in your browser.

## Current Implementation Status

- **Phase 1 (Complete):** Workspace inspection and foundation setup directly inside `2d games2/`.
  - Responsive stained-glass cathedral HTML/CSS shell (`index.html`, `styles/main.css`).
  - Native ES module entry point (`src/main.js`).
  - `ResizeObserver`-driven Canvas sizing with `devicePixelRatio` scaling (`ctx.setTransform`).
  - Static rose-window calibration frame confirming Canvas rendering and HiDPI clarity.
- **Upcoming Phases:** Core game loop, physics/tide simulation, symmetry and ratio validation, procedural Web Audio, and 7 handcrafted levels are not yet implemented.
