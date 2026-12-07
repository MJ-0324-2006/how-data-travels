# How Data Travels: A Live Network Simulator

An interactive, local-only network packet simulation for a school tech fair.

## Setup & Run

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Run tests:

```bash
npm test
```

## Controls

- **Click a link** (or focus the map with `Tab`, select with Arrow keys, press `Enter`/`Space`) to cycle: **Fast (0.5×)** → **Normal (1×)** → **Slow (3×)** → **Off (Cut)**.
- **Payloads**: **TEXT** (Short / Medium / Long or custom up to 60 chars), **PHOTO** (4 built-in 24×24 pixel-art images), **VIDEO** (6-frame 16×16 animations), **LIVE PHOTO** (webcam capture with `C` or image upload, pixelated in-memory to 16×16 / 32×32 / 48×48).
- **Send / Try Again** (`S`), **Pause / Resume**, **Reset** (`R`).
- **Scenarios**: **Storm** (cuts 2 random links), **Rush Hour** (slows 3 random links), **Normal Day** (resets all links).
- **Modes**: **Follow Packet** (zoom-tracks a packet), **Race Mode** (Normal vs Edited side-by-side), **Speed** (`0.25x` / `1x` / `2x`).
- **Reduce Motion**: disables pulsing/peeling animations (also respects `prefers-reduced-motion`).

## Limitations

- Purely a local visual simulation; no real network traffic, storage, backend, or user accounts.
- Auto-resets to the Welcome screen after 60 seconds of inactivity (Fair Mode).
