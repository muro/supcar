# SUPCAR

Top-down combat racing game inspired by **Death Rally** and **Super Cars II**, built for local Wi-Fi play on phones, tablets, laptops, and game controllers — with no online server required.

## Ways to Play

### 1. Play on up to six phones

Connect all phones to the same Wi-Fi network and open the game. The host phone also races. Keep the game open on that phone.

1. On one phone, tap **Host Lobby**. The lobby starts with zero bots. Use **Quick Play** for a solo race against bots.
2. On a site with the pairing service enabled, the host sees a six-character code. For five players, have the other four tap **Join Lobby** and enter that same code.
3. Check the list of racers, tap **Ready Up** on each phone, then tap **Start Race** on the host.

The code needs internet access to connect the phones. It expires after ten minutes or when the race starts. Once connected, the phones send race data directly over Wi-Fi. Returning to the lobby gives the host a new code.

**Offline pairing** works once the game has loaded. The host taps **Offline QR**. One guest at a time taps **Join Lobby** and **Pair offline with QR**, scans the host's invite, then shows the reply QR to the host to scan. If a phone can't scan, share the invite or reply and paste it on the receiving phone. Repeat with a fresh invite for each guest.

### 2. Optional Local Wi-Fi Host (1-Scan Join for Everyone)
If you want one laptop or Raspberry Pi on your Wi-Fi to host rooms for instant 1-scan phone joining:

```bash
npm install
npm run build
npm start
```

Open the printed `http://<your-wifi-ip>:3000` address and tap **Host Lobby**. Other players on the same Wi-Fi can scan the lobby QR or open that address and enter the four-character code in **Join Lobby**. This works without internet access.

For local development with hot reload:

```bash
npm run dev
```

### Phone pairing service

The optional Cloudflare Worker at `/supcar/api/pair` exchanges WebRTC connection details while players join. It uses one Durable Object per code. Test the service and built client together on localhost with

```bash
npm run build
npx wrangler dev --local --config pairing/wrangler.jsonc --assets ./client/dist
```

To publish the pairing endpoint, run `npx wrangler deploy --config pairing/wrangler.jsonc` with access to the site's Cloudflare account. The static game files deploy separately.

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
