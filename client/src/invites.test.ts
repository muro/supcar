import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { generateQrMatrix } from './qr.js';
import { inviteUrl, PUBLIC_GAME, readInvite, roomParam } from './invites.js';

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
