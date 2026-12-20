import { PHONE_CODE } from './pairing.js';

export const PUBLIC_GAME = 'https://aidistillery.dev/supcar/';
const LAN_CODE = /^[A-Z0-9]{4}$/;

// Keep short-lived phone codes out of web requests and the offline cache key.
export function inviteUrl(code: string, base: string): string {
  const url = new URL('./', base);
  if (PHONE_CODE.test(code)) url.hash = 'room=' + code;
  else if (LAN_CODE.test(code)) url.searchParams.set('room', code);
  else throw new Error('Invalid lobby code');
  return url.href;
}

export function roomParam(url: URL): string | null {
  const codes = [...url.searchParams.getAll('room'), ...new URLSearchParams(url.hash.slice(1)).getAll('room')];
  if (!codes.length) return null;
  return codes.length === 1 ? codes[0].trim().toUpperCase() : '';
}

function isLanAddress(url: URL): boolean {
  return url.pathname === '/' && /^(?:localhost|[a-z0-9.-]+\.local|(?:10|127)\.\d+\.\d+\.\d+|(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+)$/i.test(url.hostname);
}

export type Invite =
  | { kind: 'offline'; signal: string }
  | { kind: 'phone' | 'lan'; code: string; external?: string };

export function readInvite(raw: string, page: string): Invite | null {
  const text = raw.trim();
  if (text.startsWith('SC1.')) return { kind: 'offline', signal: text };
  let code = text.toUpperCase();
  let external: string | undefined;
  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try { url = new URL(text); } catch { return null; }
    if (url.username || url.password) return null;
    code = roomParam(url) ?? '';
    const app = new URL('./', page);
    const same = url.origin === app.origin && (url.pathname === app.pathname || url.pathname === app.pathname + 'index.html');
    if (!same) {
      // Only offer a cross-site jump for SUPCAR itself or a local game server.
      if (PHONE_CODE.test(code) && url.origin + url.pathname === PUBLIC_GAME) external = inviteUrl(code, PUBLIC_GAME);
      else if (LAN_CODE.test(code) && isLanAddress(url)) external = inviteUrl(code, url.origin);
      else return null;
    }
  }
  if (PHONE_CODE.test(code)) return { kind: 'phone', code, external };
  if (LAN_CODE.test(code)) return { kind: 'lan', code, external };
  return null;
}
