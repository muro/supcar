# SUPCAR

Top-down combat racing game inspired by **Death Rally** and **Super Cars II**, built for local Wi-Fi play on phones, tablets, laptops, and game controllers — with no online server required.

## Ways to Play

### 1. Phones Only on Local Wi-Fi (No Desktop or Server Needed)
Once loaded or installed via **Add to Home Screen** (PWA):
1. Tap **Quick Play** to race against bots, or tap **Host Lobby** to start a local room.
2. Tap **+ Pair Nearby Phone** on the host phone to display a local Wi-Fi QR code (or tap **Share / AirDrop**).
3. On each friend's phone, open **Join Lobby**, tap **Join a phone with a pairing code**, scan or paste the invite code, and show the reply QR back to the host phone.
4. Both phones connect directly over local Wi-Fi via WebRTC DataChannels (`iceServers: []`) with zero cloud server.

### 2. Optional Local Wi-Fi Host (1-Scan Join for Everyone)
If you want one laptop or Raspberry Pi on your Wi-Fi to host rooms for instant 1-scan phone joining:

```bash
npm install
npm run build
npm start
```

Open the printed `http://<your-wifi-ip>:3000` URL or tap **Wi-Fi QR** inside the lobby so phones on the same Wi-Fi join in one scan.

For local development with hot reload:

```bash
npm run dev
```

## Toybox Diorama

Use the arrows on the home screen to browse the five vehicles. Drag a vehicle to turn it, double-click to reset the view, and pick a paint color. Choose a mode and track along the bottom of the screen.

The Toybox style uses Three.js for live vehicles and renders the miniature scenery once for the top-down track. Browsers without WebGL 2 use still previews and the canvas racers. The models live in `client/src/toybox`.

## Gameplay — Checkpoint Brawl
- **Score points** by passing checkpoints (+25, +10 leader bonus), completing laps (+75), and wrecking rivals (+60, +20 assist).
- **Launch a rival** with a hard hit that leaves them at 60% hull or less. Lighter and more damaged vehicles fly farther. If you're tumbling, tap **Nitro** (`Shift`) in midair to spend 14 nitro and regain control. A regular ramp jump doesn't need recovery.
- **Dynamic overhead camera**: Zooms out smoothly at high speed, during jumps, and when nearby rivals or explosions heat up; zooms in closer on tight slow corners.
- **Weapons & pickups**:
  - **Auto Machine Gun** (always enabled, unlimited ammo): Locks onto rivals straight ahead after a brief aim delay and fires automatically.
  - **Mines**: Drop behind your car; arm after 0.5s and blast tailgaters (jump ramps vault over mines).
  - **Track-Following Missiles**: Curve along the track around corners and home onto rivals ahead.
  - **Orbiting Missiles**: Three missiles orbit your car, damaging close rivals and intercepting incoming enemy missiles and mines.
  - **Repair (+45 HP) & Nitro (+70 boost)**: Spawn on track pads and drop from wrecked cars.

## Controls
- **Phone Touch**: Drag left steering pad (auto-gas on by default, pull down to brake), one big **FIRE** button on the right, plus **NITRO**.
- **Phone Tilt (Accelerometer)**: Switch to **Tilt Phone** in the lobby or Controls menu, hold phone comfortably, and tap **Zero Tilt** to calibrate.
- **Game Controller (Bluetooth / USB)**: Stick or D-Pad steer, RT gas, LT brake, A / X / RB fire, B / Y / LB nitro.
- **Keyboard**: `WASD` or Arrow keys drive, `Space` or Left Click fire, `Shift` nitro, `M` mute audio.

## Scripts
- `npm run dev` — Run server and Vite client together for development
- `npm run build` — Build `shared`, `server`, and `client`
- `npm run export:toybox` — Export and verify ten separate GLB files in `dist/toybox/`
- `npm start` — Run the self-contained local Wi-Fi production server
- `npm run typecheck` — Typecheck all workspaces
- `npm test` — Run unit and integration tests
