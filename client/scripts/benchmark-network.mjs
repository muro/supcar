// Play the same minute of a five-player race through both update formats.
// Count the game messages only. Browser, network and relay headers are extra.
import assert from 'node:assert/strict';
import {
  CAR_PALETTE, createCarState, createInitialGameState, createSimContext, computeBotInput,
  decodeInput, DT, encodeInput, InputSchedule, RaceReader, RaceStream, RemoteControls,
  resetCarsForMatch, TICK_RATE, TRACKS,
} from '../../shared/src/index.ts';

const ctx = createSimContext(4519);
const state = createInitialGameState('WIFI', 'phone_host', {
  mode: 'race', trackId: 'amiga_circuit', weather: 'dynamic', laps: 5, botCount: 0, isPublic: true,
}, ctx);
for (let i = 0; i < 5; i++) {
  state.cars.push(createCarState({
    id: i ? 'p2p_' + i : state.hostId, name: 'RACER' + i, color: CAR_PALETTE[i],
    isBot: false, slotIndex: i, track: TRACKS[state.config.trackId],
  }));
}

const inputs = new Map();
const schedules = state.cars.map(() => new InputSchedule());
const remotes = state.cars.map(() => new RemoteControls());
const stream = new RaceStream(state, inputs, ctx);
const guest = new RaceReader(() => assert.fail('Race diverged at frame ' + state.tick));
const start = { ...ctx };
resetCarsForMatch(state, ctx);
const grid = stream.announcement(start)({ compact: true }, 'p2p_1');
guest.receive(grid);

let frames = 0, bytes = 0, packets = 0, largest = 0, inputBytes = 0;
let inputMessages = 0, steeringMessages = 0;
let jsonBytes = 0, jsonPackets = 0, sinceJson = 0;
while (frames < TICK_RATE * 60) {
  const racing = state.phase === 'racing';
  if (racing) {
    frames++;
    for (const [i, car] of state.cars.entries()) {
      // Sample every frame. Each guest uses the same send policy as a phone.
      const input = { ...computeBotInput(state, { ...car }, DT), seq: state.tick, horn: false };
      if (i === 0) inputs.set(car.id, input);
      else {
        const route = schedules[i].next(input, state.tick * DT * 1000);
        if (route) {
          const raw = encodeInput(input);
          inputBytes += raw.byteLength;
          inputMessages++;
          if (route === 'steering') steeringMessages++;
          remotes[i].receive(decodeInput(new DataView(raw)), route);
        }
        const applied = remotes[i].take();
        if (applied) inputs.set(car.id, applied);
      }
    }
  }
  const packet = stream.step();
  // The original phone host sent a full snapshot every three frames or on any event.
  if (++sinceJson >= 3 || state.events.length) {
    sinceJson = 0;
    if (racing) {
      jsonBytes += Buffer.byteLength(JSON.stringify({ type: 'state', state }));
      jsonPackets++;
    }
  }
  state.events.length = 0;
  if (packet) {
    const message = guest.receive(packet);
    assert.equal(message.state.tick, state.tick);
    if (racing) {
      bytes += packet.byteLength;
      packets++;
      largest = Math.max(largest, packet.byteLength);
    }
  }
  assert.notEqual(state.phase, 'finished');
}

console.log('Five racers, 60 seconds of game data, excluding setup and network headers');
console.table([
  { format: 'Full JSON', packets: jsonPackets, bytes: jsonBytes, bytesPerFrame: jsonBytes / frames },
  { format: 'Binary', packets, bytes, bytesPerFrame: bytes / frames },
].map(row => ({ ...row, bytesPerFrame: +row.bytesPerFrame.toFixed(2), bytesPerPacket: +(row.bytes / row.packets).toFixed(2) })));
console.log('Largest binary update', largest, 'bytes');
console.log('Starting grid per guest', Buffer.byteLength(grid), 'bytes');
console.log('Host to all four guests', bytes * 4, 'bytes per minute');
console.log('One guest to host on average', inputBytes / 4, 'bytes per minute');
console.log('Guest messages', inputMessages, 'including', steeringMessages, 'on the steering channel');
console.log('Guest messages at a fixed 30 Hz', 4 * 30 * 60);
