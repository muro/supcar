import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { generateQrMatrix } from './qr.js';
import { inviteUrl, PUBLIC_GAME, readInvite, roomParam } from './invites.js';
import { packSdpSignal, unpackSdpSignal } from './p2p.js';

const lan = 'http://192.168.1.25:3000/';

// Render the same modules as the lobby into a small camera frame, then read them
// with an independent decoder. Checking the finder squares alone misses long codes.
function scan(text: string) {
  const matrix = generateQrMatrix(text);
  const width = (matrix.length + 8) * 5;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let n = 0; n < width * width; n++) {
    const row = Math.floor(n / width / 5) - 4;
    const col = Math.floor((n % width) / 5) - 4;
    if (matrix[row]?.[col]) pixels.fill(0, n * 4, n * 4 + 3);
  }
  return jsQR(pixels, width, width)?.data;
}

describe('Lobby invitations', () => {
  const signals = (hosts: string[]) => [
    'a=ice-ufrag:AbCd', 'a=ice-pwd:superSecretIcePassword1234',
    'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
    ...hosts.map((host, i) => `a=candidate:${i + 1} 1 udp 100 ${host} 54321 typ host`),
  ].join('\r\n');

  it.each(['offer', 'answer'] as const)('retains late Wi-Fi addresses in a local %s for both types of invite', type => {
    const hosts = ['10.1.0.2', '10.1.0.3', '10.1.0.4', '192.168.1.15', 'fe80::1', 'phone.local'];
    const sdp = signals([...hosts, '192.168.1.15', '203.0.113.4', '2001:db8::1']);
    for (const via of ['code', 'qr'] as const) {
      const signal = packSdpSignal(type, sdp, false, via);
      const unpacked = unpackSdpSignal(signal);
      expect(unpacked.type).toBe(type);
      for (const host of hosts) expect(unpacked.sdp).toContain(` ${host} 54321 typ host`);
      expect(unpacked.sdp.match(/a=candidate:/g)).toHaveLength(hosts.length);
      const legacy = JSON.parse(Buffer.from(signal.slice(4), 'base64url').toString());
      expect(legacy.c.length).toBeLessThanOrEqual(3);
      expect(legacy.c).toContain('192.168.1.15:54321');
      if (via === 'qr') expect(scan(signal)).toBe(signal);
    }
  });

  it('uses the larger lobby code budget and keeps the offline QR scannable', () => {
    const names = Array.from({ length: 24 }, (_, i) => `ab98fc43-5193-42f2-92ba-${String(i).padStart(12, '0')}.local`);
    const sdp = signals([...names, '192.168.1.15', 'fd01::42']);
    const code = packSdpSignal('answer', sdp, false, 'code');
    const qr = packSdpSignal('answer', sdp, false, 'qr');
    expect(code.length).toBeGreaterThan(qr.length);
    expect(code.slice(4).length).toBeLessThanOrEqual(1024);
    expect(scan(qr)).toBe(qr);
    for (const signal of [code, qr]) {
      const { sdp } = unpackSdpSignal(signal);
      expect(sdp).toContain('192.168.1.15 54321');
      expect(sdp).toContain('fd01::42 54321');
      expect(sdp).toContain(names[0]);
    }
  });

  it('uses one six-character code across QR, link and keyboard without sending it in the URL query', () => {
    const url = inviteUrl('A2B3C4', PUBLIC_GAME + '?old=true#before');
    expect(url).toBe(PUBLIC_GAME + '#room=A2B3C4');
    expect(scan(url)).toBe(url);
    for (const raw of [url, '  a2b3c4 ', PUBLIC_GAME + '?room=a2b3c4']) {
      expect(readInvite(raw, PUBLIC_GAME)).toMatchObject({ kind: 'phone', code: 'A2B3C4' });
    }
    expect(roomParam(new URL(url))).toBe('A2B3C4');
  });

  it('preserves LAN links and identifies links for another game server', () => {
    const url = inviteUrl('AX09', lan);
    expect(url).toBe(lan + '?room=AX09');
    expect(scan(url)).toBe(url);
    expect(readInvite(url, lan)).toMatchObject({ kind: 'lan', code: 'AX09', external: undefined });
    expect(readInvite(url, PUBLIC_GAME)).toMatchObject({ kind: 'lan', external: url });
    const phone = inviteUrl('XY2345', PUBLIC_GAME);
    expect(readInvite(phone, lan)).toMatchObject({ kind: 'phone', external: phone });
  });

  it('rejects ambiguous or incomplete codes and unrelated URLs', () => {
    for (const text of ['A2B3C', 'IO1234', '1234567', 'https://example.org/?room=ABC234',
      PUBLIC_GAME + '?room=AX09#room=XY2345', PUBLIC_GAME + '?room=ABC234&room=ABC234',
      'https://aidistillery.dev/other/#room=ABC234', 'http://test@192.168.1.2/?room=ABCD',
      'javascript:alert(1)', 'https://example.org/?room=ABCD']) {
      expect(readInvite(text, PUBLIC_GAME)).toBeNull();
    }
  });

  it('reads offline signals without changing their case, including every large QR version', () => {
    for (const length of [125, 149, 180, 213, 240, 300, 358, 410, 455]) {
      const signal = 'SC1.' + 'mLJVIJr-9_2'.repeat(45).slice(0, length - 4);
      expect(scan(signal)).toBe(signal);
      expect(readInvite(signal, PUBLIC_GAME)).toEqual({ kind: 'offline', signal });
    }
  });
});
