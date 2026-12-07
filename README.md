# How Data Travels: A Live Network Simulator

An interactive visual simulation that shows how data moves across a network, and what happens when the network changes.

Send a text, a pixel-art photo, a short video, or a live webcam photo across a 9-node network. Watch it break into packets, travel, reroute, get stuck, and rebuild at the destination.

**Simulation only.** No real data is sent, and your network is never touched. Webcam photos stay in memory and are never saved or uploaded.

## Features
- Four payloads: text, photo, video, live webcam photo
- Pixel-by-pixel packets that carry real pixels or letters
- Live rebuild screen with missing packets shown as gaps
- Click any link to set Fast, Normal, Slow, or Off
- Dijkstra routing with automatic rerouting
- Packet queues, loss, and out-of-order reassembly
- Scenarios: Storm, Rush Hour, Normal Day
- Reduce Motion, Pause, keyboard controls, auto-reset for fairs

## Run locally
```
npm install
npm run dev
```

## Test and build
```
npm test
npm run build
```

## Controls
- S: send
- R: reset
- C: capture photo
- Tab, Enter, Space: navigate and select

## Tech
Vite, TypeScript, HTML Canvas 2D, Vitest

## Limitations
- A simplified model, not real internet routing
- Times shown are simulated
- Fixed network map

## Live demo
https://how-data-travels-nine.vercel.app/

