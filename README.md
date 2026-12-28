# SUPCAR

Top-down combat racing game inspired by **Death Rally** and **Super Cars II**. Multiplayer is temporarily limited to devices on the same Wi-Fi. Local play also works offline.

## Ways to Play

### 1. Play on up to six phones

Open [SUPCAR](https://aidistillery.dev/supcar/) on each phone. The host phone also races. Keep the game open on that phone.

1. On one phone, tap **Host Lobby**. The lobby starts with zero bots. Use **Quick Play** for a solo race against bots.
2. Connect everyone to the same Wi-Fi. Guests can scan the host's QR with their phone camera, open the shared link, or enter the six-character code in **Join Lobby**. Tap the QR to enlarge it. **Share link** opens the phone's share menu, or **Copy link** copies the invite.
3. Check the list of racers, tap **Ready Up** on each phone, then tap **Start Race** on the host.

Opening the link joins with the driver's saved name and vehicle. Guests who already have the game open can paste a link into the code field or use **Join Lobby → Scan QR or paste invite**. The QR, link and code need internet access only for joining. They expire after ten minutes or when the race starts. Returning to the lobby generates a fresh invite. Race traffic goes directly between phones over Wi-Fi.

**Without internet**, load the game on each phone ahead of time and connect everyone to the same Wi-Fi. The six-character code needs the online pairing service. The host taps **Offline QR**. One guest at a time taps **Join Lobby → Scan QR or paste invite → Scan invite**, scans the host's invite, then shows the reply QR to the host to scan in the game. If a phone can't scan, share the invite or reply and paste it on the receiving phone. Repeat with a fresh invite for each guest.

### 2. Optional Local Wi-Fi Host (1-Scan Join for Everyone)
If you want one laptop or Raspberry Pi on your Wi-Fi to host rooms for instant 1-scan phone joining:

```bash
npm install
npm run build
npm start
```

Open the printed `http://<your-wifi-ip>:3000` address and tap **Host Lobby**. Other players on the same Wi-Fi can scan the lobby QR or open that address and enter the four-character code in **Join Lobby**. This works without internet access.

On a local server, **Quick Play** can group players starting Rally Brawl on Iron Crossing GP with dynamic weather. It leaves host-created lobbies alone. If Wi-Fi drops, keep the tab open. The game tries to reconnect for 15 seconds and restores the same car, score and host role if successful. The race keeps running during that time.

For local development with hot reload:

```bash
npm run dev
```

### Shared race rules

Phone and desktop hosts use the same race engine in `shared/src/hostedRace.ts`. It handles players, bots, settings, controls, match transitions and race updates. The phone uses WebRTC and the desktop uses WebSockets.

Only the host can end an active race for everyone. Guests can quit individually. After the finish, anyone can request a rematch or return the group to the lobby. Sumo uses Quarry Bowl so every driver starts inside the ring.

### How much data does a race use?

Run `npm run benchmark:network` to compare both formats over the same minute of five-player racing. The host averaged 7.6 bytes per physics frame per guest, or 22.9 bytes per update at 20 updates per second. Each guest sent 7 bytes per control message. That adds up to about 110 KB sent by the host and 9 KB sent by each guest per minute in this test. These numbers count game messages only. Setup, recovery, network headers and retransmissions add to mobile data use.

Guests send changes to steering and throttle up to about 30 times a second. Holding the same controls sends a refresh every 200 ms. The host releases the controls after 750 ms of simulation time without a new input. When both phones support it, steering uses a second WebRTC channel where newer readings can overtake older ones. Each reading includes both axes. Button presses, releases, refreshes and host race updates always use reliable delivery.

The host decides which inputs apply each frame. Each phone starts with the same grid and random seed, then runs the same physics and bot decisions. Every 30 physics frames and at the finish, the host includes a four-byte checksum covering the world, including car positions, headings, velocities and speeds. Guests check it at the matching frame, even when updates arrive late. If a guest misses a race update or gets a different result, the host sends that guest a fresh copy of the race. Updates stop at the results screen.

Reload every phone before joining. Older clients can still play using larger JSON messages. When changing the simulation or message format, bump `RACE_STREAM` in `shared/src/raceStream.ts` so incompatible versions use that fallback.

### Phone pairing service

`INTERNET_PLAY` in [pairing/mode.ts](pairing/mode.ts) is temporarily `false`. This keeps lobby codes working and disables public STUN servers and TURN relays. To restore play across networks, set it to `true`, rebuild the game and deploy both the Worker and the game.

The optional Cloudflare Worker at `/supcar/api/pair` exchanges WebRTC connection details while players join. It uses one Durable Object per code. Test the service and built client together on localhost with

```bash
npm run build
npx wrangler dev --local --config pairing/wrangler.jsonc --assets ./client/dist
```

To publish the pairing endpoint, run `npx wrangler deploy --config pairing/wrangler.jsonc` with access to the site's Cloudflare account. The static game files deploy separately.

### Monitor relay traffic when internet play is enabled

The [private usage report](https://aidistillery.dev/supcar/api/pair/usage) accepts the owner key saved locally in `pairing/.usage-key`. Keep it private. The browser keeps it in memory until you lock or reload the page. On the host phone, expand **Connection details** to match the lobby's anonymous usage ID to its report row. Each new code starts a new row. Counts reflect successful joins reported by the host for that code, including repeat joins. Offline QR and LAN sessions stay outside the report.

The Worker checks account-wide TURN and SFU outbound traffic every five minutes and before issuing credentials, with a 30-second cache. Cloudflare analytics can take several minutes to update. The report uses the highest monthly total observed, with a fresh count each UTC calendar month. At 500 and 800 GB the host sees warnings and the owner receives email. At 900 GB the Worker sends a final alert and stops new relay sessions. It also pauses new relays when it cannot verify usage. Direct connections remain available.

The 100 GB buffer reduces the risk of overage charges. Existing credentials last up to an hour and reporting can lag, so this is not a guaranteed spending cap. Rejoin with a fresh code if a long relay session expires. See [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) for the shared allowance and rates.

For a new deployment, store these as Wrangler secrets on the pairing Worker. Keep all six values out of the client and Git.

- `TURN_ID` and `TURN_SECRET` come from a dedicated Realtime TURN key.
- `ACCOUNT_ID` and `ANALYTICS_TOKEN` provide Account Analytics Read access on the same account.
- `REPORT_KEY` is a random 32-byte owner password encoded as base64url. Save a private copy when creating or rotating it.
- `ALERT_TO` is the verified owner email address. Configure an allowed sender on the domain in the Worker and Wrangler configuration.

## 70s Rally

Use the arrows on the home screen to browse the five vehicles. Drag a vehicle to turn it, double-click to reset the view, and pick a paint color. Choose a mode and track along the bottom of the screen.

New drivers start with the red No. 17 Interceptor. The blue Vagabond is one step to the right. Open **Track** to choose from five road courses and the Quarry Bowl arena, then pick Sun, Dynamic, Rain, Snow or Night. The [illustrated course guide](docs/courses/README.md) shows all six maps, how to use the shortcuts and which surfaces need earlier braking.

Three.js renders the cars, villas, timber lodges, mills and vegetation. Trees and grass use curved surfaces with transparent textures. Gusts travel through the olive rows and bend the grass. Rain strengthens the wind, softens shadows and leaves slippery puddles. Windows light up at dusk, and snow settles on roofs and branches. Spruce Pass keeps its ice and deep snow even when the sun comes out. Slag Foundry runs its changing weather at night.

See Quick Play on [Spruce Pass in snow](docs/screenshots/roadside-snow.jpg), [Drawbridge Gorge in rain](docs/screenshots/roadside-rain.jpg) and [Slag Foundry at night](docs/screenshots/roadside-night.jpg). The [Orchard Crossroads close-up](docs/screenshots/roadside-villa.jpg) uses a staged camera to show the villa and garden.

The original [nine-second weather study](docs/screenshots/rally-weather.mp4) uses a staged camera and a shorter weather cycle. Compare the same bend in [sunshine](docs/screenshots/rally-sun.jpg) and [rain](docs/screenshots/rally-rain.jpg).

The system setting for reduced motion stops the wind animation. Browsers without WebGL 2 use painted scenery, still previews and overhead sprites, with canvas animation for the chariot blades. Rain and grip changes still work. The models live in `client/src/toybox`, the placement rules in `client/src/scenery.ts` and the ground artwork in `client/src/rally.ts`. See the [garage](docs/screenshots/rally-menu.jpg), [race](docs/screenshots/rally-race.jpg) and [touch controls](docs/screenshots/rally-mobile.jpg).

## Gameplay — Rally Brawl
- **Score points** as you cover each sector (+25, +10 for first), complete laps (+75), and wreck rivals (+60, +20 assist). Any driving line counts, including both open shortcuts.
- **Collect a case** by driving over it. [Weapon cases](docs/screenshots/rally-pickups.jpg) use the same symbols as the dashboard. Cases appear at random spots across the road or arena. Untouched cases start moving to new spots one at a time, about 1.8 seconds apart. A case stays put while a driver is close. Collected cases reappear elsewhere after four seconds. Overdrive doubles both rates.
- **Launch a rival** with a hard hit that leaves them at 60% hull or less. Lighter and more damaged vehicles fly farther. If you're tumbling, tap **Nitro** (`Shift`) in midair to spend 14 nitro and regain control. A regular ramp jump doesn't need recovery.
- **Dynamic overhead camera**: Zooms out smoothly at high speed, during jumps, and when nearby rivals or explosions heat up; zooms in closer on tight slow corners.
- **Weapons & pickups**:
  - **Auto Machine Gun** (always enabled, unlimited ammo): Locks onto rivals straight ahead after a brief aim delay and fires automatically.
  - **Mines**: Drop behind your car; arm after 0.5s and blast tailgaters (jump ramps vault over mines).
  - **Track-Following Missiles**: Curve along the track around corners and home onto rivals ahead.
  - **Orbiting Missiles**: Three missiles orbit your car, damaging close rivals and intercepting incoming enemy missiles and mines.
  - **Repair (+45 HP) and nitro (+70 boost)** appear in cases and drop from wrecked cars.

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
