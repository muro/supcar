import os from 'node:os';
import type { LanInfo } from '@supcar/shared';

function isPrivateLanIpv4(address: string): boolean {
  if (address.startsWith('192.168.')) return true;
  if (address.startsWith('10.')) return true;
  const match = /^172\.(\d+)\./.exec(address);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export function getLanInfo(port: number): LanInfo {
  const interfaces = os.networkInterfaces();
  const privateIps: string[] = [];
  const otherIps: string[] = [];

  for (const [ifName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue; // link-local fallback

      // Prioritize Wi-Fi / Ethernet adapters (en0, wlan0, etc.) over VPN/bridge tunnels
      const isPreferredIf = /^(en|eth|wlan|wi-fi)/i.test(ifName);
      if (isPrivateLanIpv4(entry.address)) {
        if (isPreferredIf) {
          privateIps.unshift(entry.address);
        } else {
          privateIps.push(entry.address);
        }
      } else {
        otherIps.push(entry.address);
      }
    }
  }

  const dedupedIps = Array.from(new Set([...privateIps, ...otherIps]));
  const rawHost = os.hostname().replace(/\.local$/i, '');
  const mdnsHost = `${rawHost}.local`;

  const urls = dedupedIps.map((ip) => `http://${ip}:${port}`);
  if (rawHost && rawHost !== 'localhost') {
    urls.push(`http://${mdnsHost}:${port}`);
  }
  if (urls.length === 0) {
    urls.push(`http://localhost:${port}`);
  }

  return {
    port,
    urls,
    primaryUrl: urls[0],
    hostname: mdnsHost,
  };
}
