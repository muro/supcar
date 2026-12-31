import { describe, expect, it, vi } from 'vitest';
import {
  createCarState, createInitialGameState, createSimContext, DT, RACE_STREAM, stepSingleCarMovement, TRACKS,
} from '@supcar/shared';
import { NetworkClient } from './network.js';
import { cameraBounds, createCamera, updateDynamicCamera } from './camera.js';
import { RaceResolution } from './resolution.js';
import { generateQrMatrix, renderQrSvg } from './qr.js';
import { packSdpSignal, PhoneHostEngine, unpackSdpSignal } from './p2p.js';

describe('SUPCAR client systems', () => {
  it('follows the local driver immediately when they respawn across the map', () => {
    const track = TRACKS.amiga_circuit;
    const state = createInitialGameState('CAM', 'p1', {
      trackId: track.id, mode: 'race', weather: 'clear', botCount: 0, isPublic: false,
    }, createSimContext(7));
    state.phase = 'racing';
    const car = createCarState({ id: 'p1', name: 'ME', color: '#ef251b', isBot: false, slotIndex: 0, track });
    state.cars = [car];
    const camera = createCamera(car.x, car.y);
    Object.assign(car, { alive: false, deaths: 1 });
    updateDynamicCamera(camera, state, car, 390, 844, DT);
    Object.assign(car, { alive: true, x: 3440, y: 1100, shieldTimer: 2 });
    updateDynamicCamera(camera, state, car, 390, 844, DT);
    expect(Math.hypot(camera.x - car.x, camera.y - car.y)).toBeLessThan(5);
  });

  it('never replays already simulated time during a long held throttle', () => {
    let socket: EventTarget;
    class Socket extends EventTarget {
      constructor() { super(); socket = this; }
    }
    vi.stubGlobal('WebSocket', Socket);
    vi.stubGlobal('window', { location: new URL('http://localhost/') });
    try {
      const net = new NetworkClient({
        onRoomList: vi.fn(), onRoomJoined: vi.fn(), onServerStatus: vi.fn(), onPeerCountChange: vi.fn(),
        onPhoneCode: vi.fn(), onPairingStatus: vi.fn(), onError: vi.fn(), onState: vi.fn(),
      });
      net.connect();
      const state = createInitialGameState('WIFI', 'p1', {
        trackId: 'amiga_circuit', mode: 'race', botCount: 0, weather: 'clear', isPublic: false,
      }, createSimContext(4519));
      const track = TRACKS[state.config.trackId];
      const car = createCarState({ id: 'p1', name: 'A', color: '#fff', isBot: false, slotIndex: 0, track });
      state.cars.push(car);
      state.phase = 'racing';
      const receive = (type: string) => socket.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ type, state, playerId: 'p1', roomCode: state.roomCode }),
      }));
      receive('room_joined');
      receive('state');
      for (let seq = 1; seq <= 120; seq++) {
        const input = { seq, steer: 0, throttle: 1, boost: false, fire: false };
        net.predictLocalStep(input, DT);
        stepSingleCarMovement(car, input, track, DT);
        state.tick++;
        if (seq % 12 === 0) car.lastInputSeq = seq;
        if (seq % 3 === 0) {
          receive('state');
          expect(net.predictedCar?.x).toBeCloseTo(car.x, 6);
          expect(net.predictedCar?.y).toBeCloseTo(car.y, 6);
          expect(net.predictedCar?.vx).toBeCloseTo(car.vx, 6);
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps all four screen corners inside the world bounds on portrait phones', () => {
    const camera = { ...createCamera(640, 420), zoom: 0.64 };
    const bounds = cameraBounds(camera, 390, 844);
    for (const x of [-195, 195]) {
      for (const y of [-422, 422]) {
        const wx = camera.x + x / camera.zoom;
        const wy = camera.y + y / camera.zoom;
        expect(wx).toBeGreaterThan(bounds.left);
        expect(wx).toBeLessThan(bounds.right);
        expect(wy).toBeGreaterThan(bounds.top);
        expect(wy).toBeLessThan(bounds.bottom);
      }
    }
  });

  it('keeps full detail during smooth racing and isolated stalls', () => {
    const resolution = new RaceResolution();
    for (let frame = 0; frame < 180; frame++) {
      expect(resolution.sample(2, frame === 5 ? 2 : 1 / 60)).toBe(2);
    }
    expect(resolution.sample(1, 1 / 60)).toBe(1);
  });

  it('reduces high-density rendering after sustained slow frames and resets for the next race', () => {
    const resolution = new RaceResolution();
    for (let i = 0; i < 30; i++) resolution.sample(2, 1 / 30);
    expect(resolution.sample(2, 1 / 60)).toBe(1.5);
    for (let i = 0; i < 120; i++) resolution.sample(2, 1 / 30);
    expect(resolution.sample(2, 1 / 60)).toBe(1);
    resolution.reset();
    expect(resolution.sample(2, 1 / 60)).toBe(2);
  });

  it.each([[390, 844], [568, 320]])('keeps the driver clear of the edges at speed on %i × %i', (width, height) => {
    const state = createInitialGameState('CAM', 'p1', {
      trackId: 'amiga_circuit', mode: 'race', weather: 'clear', botCount: 0, isPublic: false,
    }, createSimContext(7));
    state.phase = 'racing';
    const car = createCarState({
      id: 'p1', name: 'P1', color: '#ef251b', carClass: 'light', isBot: false, slotIndex: 0, track: TRACKS.amiga_circuit,
    });
    state.cars.push(car);
    const camera = createCamera(car.x, car.y);
    // Approach along the short axis, then spin after a hit.
    car.speed = 470;
    car.boosting = true;
    for (const direction of [1, -1]) {
      car.vx = width < height ? direction * car.speed : 0;
      car.vy = height < width ? direction * car.speed : 0;
      for (let i = 0; i < 55; i++) {
        car.x += car.vx / 60;
        car.y += car.vy / 60;
        updateDynamicCamera(camera, state, car, width, height, 1 / 60);
        expect(Math.abs(camera.x - car.x) * camera.zoom).toBeLessThan(width * 0.35);
        expect(Math.abs(camera.y - car.y) * camera.zoom).toBeLessThan(height * 0.35);
      }
    }
  });

  it('zooms out dynamically at high speed and during nearby combat', () => {
    const ctx = createSimContext(7);
    const state = createInitialGameState(
      'CAM',
      'p1',
      { trackId: 'amiga_circuit', mode: 'race', weather: 'clear', botCount: 0, isPublic: true },
      ctx
    );
    state.phase = 'racing';
    const track = TRACKS.amiga_circuit;
    const p1 = createCarState({ id: 'p1', name: 'P1', color: '#ff3b30', isBot: false, slotIndex: 0, track });
    const p2 = createCarState({ id: 'p2', name: 'P2', color: '#00d4ff', isBot: false, slotIndex: 1, track });
    p1.x = 1200;
    p1.y = 420;
    p2.x = 2600;
    p2.y = 1800; // far away
    state.cars.push(p1, p2);

    // Low speed, no nearby combat -> zoomed in
    const camSlow = createCamera(p1.x, p1.y);
    p1.speed = 40;
    p1.vx = 40;
    p1.vy = 0;
    for (let i = 0; i < 120; i++) {
      updateDynamicCamera(camSlow, state, p1, 1000, 700, 1 / 60);
    }

    // High speed + nitro -> zoomed out + velocity look-ahead
    const camFast = createCamera(p1.x, p1.y);
    p1.speed = 450;
    p1.vx = 450;
    p1.vy = 0;
    p1.boosting = true;
    for (let i = 0; i < 120; i++) {
      updateDynamicCamera(camFast, state, p1, 1000, 700, 1 / 60);
    }

    expect(camFast.zoom).toBeLessThan(camSlow.zoom * 0.78);
    expect(camFast.x).toBeGreaterThan(p1.x + 120);

    // Keep a nearby rival in view.
    p2.x = p1.x + 180;
    p2.y = p1.y + 40;
    const camAction = createCamera(p1.x, p1.y);
    for (let i = 0; i < 120; i++) {
      updateDynamicCamera(camAction, state, p1, 1000, 700, 1 / 60);
    }
    expect(camAction.zoom).toBeLessThan(camFast.zoom);
  });

  it('generates valid offline QR matrices and SVGs for both short LAN URLs and long P2P codes', () => {
    const shortMatrix = generateQrMatrix('http://192.168.1.42:3000/?room=K7MP');
    expect(shortMatrix.length).toBeGreaterThanOrEqual(25);
    expect(shortMatrix.length).toBe(shortMatrix[0].length);
    // Top-left finder pattern center (3,3) is dark and ring around it (1,1) is light
    expect(shortMatrix[3][3]).toBe(true);
    expect(shortMatrix[1][1]).toBe(false);

    const longPayload = `SC1.${'A'.repeat(240)}`;
    const longMatrix = generateQrMatrix(longPayload);
    expect(longMatrix.length).toBeGreaterThanOrEqual(57); // V10+
    expect(longMatrix[3][3]).toBe(true);
    expect(renderQrSvg(longPayload)).toContain('<svg');
  });

  it('packs and unpacks LAN-only WebRTC SDP offers and answers compactly', () => {
    const sampleSdp = [
      'v=0',
      'o=- 12345 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'a=ice-ufrag:AbCd12',
      'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:01:23:45:67:89:AB:CD:EF:10:20:30:40:50:60:70:80',
      'a=setup:actpass',
      'a=candidate:1 1 udp 2122260223 192.168.1.55 54321 typ host',
      'a=candidate:2 1 udp 2122260222 phone-local.local 54322 typ host',
      '',
    ].join('\r\n');

    const packed = packSdpSignal('offer', sampleSdp);
    expect(packed.startsWith('SC1.')).toBe(true);
    expect(packed.length).toBeLessThan(260); // Easily fits in a clean scannable QR code!

    const unpacked = unpackSdpSignal(packed);
    expect(unpacked.type).toBe('offer');
    expect(unpacked.sdp).toContain('a=ice-ufrag:AbCd12');
    expect(unpacked.sdp).toContain('a=ice-pwd:superSecretIcePassword1234');
    expect(unpacked.sdp).toContain('192.168.1.55 54321 typ host');
    expect(unpacked.sdp).toContain('phone-local.local 54322 typ host');
    expect(unpacked.sdp).toContain('a=setup:actpass');
    expect(unpacked.endpoints).toEqual(['192.168.1.55:54321', 'phone-local.local:54322']);
  });

  it('orders host endpoints with IPv4 first, brackets IPv6, and skips loopback when LAN addresses exist', () => {
    const sdp = [
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 100 127.0.0.1 5000 typ host',
      'a=candidate:2 1 udp 100 phone.local 5001 typ host',
      'a=candidate:3 1 udp 100 fe80::1 5002 typ host',
      'a=candidate:4 1 udp 100 192.168.1.42 5003 typ host',
    ].join('\r\n');
    expect(unpackSdpSignal(packSdpSignal('offer', sdp, false, 'code')).endpoints).toEqual([
      '192.168.1.42:5003',
      '[fe80::1]:5002',
      'phone.local:5001',
    ]);
    const loopbackOnly = [
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 100 127.0.0.1 5000 typ host',
    ].join('\r\n');
    expect(unpackSdpSignal(packSdpSignal('offer', loopbackOnly)).endpoints).toEqual(['127.0.0.1:5000']);
  });

  it('rejects malformed pairing fields before building the remote description', () => {
    const base = { t: 'a', u: 'AbCd', p: 'abc123', f: 'a'.repeat(43), c: ['phone.local:5000'] };
    const pack = (override: object) => 'SC1.' + btoa(JSON.stringify({ ...base, ...override }))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(unpackSdpSignal(pack({ c: ['fe80::1:5432'] })).sdp).toContain('fe80::1 5432 typ host');
    for (const invalid of [
      { u: 'foo\r\na=extra' }, { p: ['abc'] }, { f: 'short' }, { c: null },
      { c: ['phone.local:65536'] }, { c: ['invalid address:1234'] }, { c: Array(4).fill('a:1') },
      { extra: 'not a list' }, { extra: [123] }, { extra: ['phone.local:0'] },
      { extra: ['phone.local:5000\r\na=extra'] },
    ]) expect(() => unpackSdpSignal(pack(invalid))).toThrow();
  });

  it('keeps the browser’s chosen connection role in a phone reply', () => {
    for (const role of ['active', 'passive']) {
      const sdp = [
        'a=ice-ufrag:AbCd', 'a=ice-pwd:superSecretIcePassword1234',
        'a=fingerprint:sha-256 ' + Array(32).fill('11').join(':'),
        'a=setup:' + role,
      ].join('\r\n');
      const answer = unpackSdpSignal(packSdpSignal('answer', sdp));
      expect(answer.sdp).toContain('a=setup:' + role);
    }
  });

  function phoneLobby() {
    const channels: EventTarget[] = [];
    const sent: (string | ArrayBuffer)[][] = [];
    const peers: Peer[] = [];
    class Peer extends EventTarget {
      constructor() { super(); peers.push(this); }
      iceGatheringState = 'complete';
      localDescription = { sdp: [
        'a=ice-ufrag:AbCd',
        'a=ice-pwd:superSecretIcePassword1234',
        'a=fingerprint:sha-256 ' + Array(32).fill('11').join(':'),
        'a=candidate:1 1 udp 2122260223 phone.local 54321 typ host',
      ].join('\r\n') };
      createDataChannel() {
        const messages: (string | ArrayBuffer)[] = [];
        sent.push(messages);
        const channel = Object.assign(new EventTarget(), {
          readyState: 'open', bufferedAmount: 0,
          send: (message: string | ArrayBuffer) => messages.push(message), close: vi.fn(),
        });
        channels.push(channel);
        return channel;
      }
      createOffer() { return this.localDescription; }
      setLocalDescription() {}
      setRemoteDescription() {}
      close = vi.fn();
    }
    vi.stubGlobal('RTCPeerConnection', Peer);
    const joining = vi.fn();
    const host = new PhoneHostEngine({
      hostName: 'Host', hostColor: '#ff3b30',
      config: { mode: 'race', trackId: 'amiga_circuit', weather: 'clear', botCount: 0, isPublic: false },
      onLocalUpdate: vi.fn(), onJoiningChange: joining,
    });
    return { host, channels, sent, peers, joining };
  }

  it('shows a joining guest until they enter the grid, excluding unused offline codes', async () => {
    const { host, channels, joining } = phoneLobby();
    try {
      await host.createInviteCode();
      expect(joining).toHaveBeenLastCalledWith(0);
      await host.createInviteCode('guest');
      await host.createInviteCode('cancelled');
      expect(joining).toHaveBeenLastCalledWith(2);
      host.cancelInvite('cancelled');
      channels[1].dispatchEvent(new Event('open'));
      expect(joining).toHaveBeenLastCalledWith(1);
      const data = JSON.stringify({ type: 'join_room', code: 'WIFI', name: 'Guest', color: '#ff3b30' });
      channels[1].dispatchEvent(new MessageEvent('message', { data }));
      expect(joining).toHaveBeenLastCalledWith(0);
    } finally {
      host.stop();
      vi.unstubAllGlobals();
    }
  });

  it.each(['qr', 'code'])('accepts the last player while a %s invite is unused, without admitting a seventh', async unused => {
    const { host, channels, sent, peers } = phoneLobby();
    try {
      const open = (i: number) => {
        channels[i].dispatchEvent(new Event('open'));
        const data = JSON.stringify({ type: 'join_room', code: 'WIFI', name: 'Guest ' + i, color: '#ff3b30' });
        channels[i].dispatchEvent(new MessageEvent('message', { data }));
      };
      for (let i = 0; i < 4; i++) {
        await host.createInviteCode('guest' + i);
        open(i);
      }
      await host.createInviteCode(unused);
      await host.createInviteCode(unused === 'qr' ? 'code' : 'qr');
      open(5);
      expect(host.state.cars).toHaveLength(6);
      expect(host.state.cars.at(-1)?.name).toBe('GUEST 5');
      open(4); // A late channel cannot claim the same seat.
      expect(host.connectedPeerCount).toBe(5);
      expect(peers[4].close).toHaveBeenCalledOnce();
      expect(sent[4]).toHaveLength(0);
      await expect(host.createInviteCode('extra')).rejects.toThrow(/Lobby full/);
      channels[5].dispatchEvent(new Event('close'));
      await host.createInviteCode('replacement');
      open(6);
      expect(host.state.cars).toHaveLength(6);
      expect(host.state.cars.at(-1)?.name).toBe('GUEST 6');
    } finally {
      host.stop();
      vi.unstubAllGlobals();
    }
  });

  it('starts a five-player race after four overlapping phone invites, with no bots', async () => {
    const { host, channels, sent } = phoneLobby();
    try {
      const guests = ['Anna', 'Ben', 'Cleo', 'Dan'];
      const offers = await Promise.all(guests.map(name => host.createInviteCode(name)));
      for (const [i, name] of [...guests.entries()].reverse()) {
        const answer = packSdpSignal('answer', unpackSdpSignal(offers[i]).sdp);
        await host.acceptAnswerCode(answer, name);
        channels[i].dispatchEvent(new Event('open'));
        const data = JSON.stringify({ type: 'join_room', stream: i ? RACE_STREAM : undefined, code: 'WIFI', name, color: '#ff3b30' });
        channels[i].dispatchEvent(new MessageEvent('message', { data }));
      }
      vi.useFakeTimers();
      host.startMatch();
      expect(host.connectedPeerCount).toBe(4);
      expect(host.state.cars.map(car => car.name).sort()).toEqual(['ANNA', 'BEN', 'CLEO', 'DAN', 'HOST']);
      expect(host.state.cars.some(car => car.isBot)).toBe(false);
      vi.advanceTimersByTime(3300);
      expect(host.state.phase).toBe('racing');
      channels[1].dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'return_to_lobby' }) }));
      expect(host.state.phase).toBe('racing');
      expect(typeof sent[0].at(-1)).toBe('string');
      for (const messages of sent.slice(1)) expect(messages.at(-1)).toBeInstanceOf(ArrayBuffer);
      host.state.phaseTimer = 0;
      host.state.cars[0].score = 500;
      host.state.cars[0].lap = 2;
      vi.advanceTimersByTime(20);
      expect(host.state.phase).toBe('finished');
      const counts = sent.map(messages => messages.length);
      vi.advanceTimersByTime(10000);
      expect(sent.map(messages => messages.length)).toEqual(counts);
    } finally {
      host.stop();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
