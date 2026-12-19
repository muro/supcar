import { describe, expect, it } from 'vitest';
import { createCarState, createInitialGameState, createSimContext, TRACKS } from '@supcar/shared';
import { addCameraImpulse, createCamera, updateDynamicCamera } from './camera.js';
import { generateQrMatrix, renderQrSvg } from './qr.js';
import { packSdpSignal, unpackSdpSignal } from './p2p.js';

describe('SUPCAR client systems', () => {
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

    // Bring rival close & trigger explosion heat -> pulls out further
    p2.x = p1.x + 180;
    p2.y = p1.y + 40;
    const camAction = createCamera(p1.x, p1.y);
    addCameraImpulse(camAction, 10, 0.8);
    for (let i = 0; i < 40; i++) {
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
  });
});
