import { INTERNET_PLAY } from '../../pairing/mode.js';

// Only online lobbies use public ICE servers. Offline QR pairing stays local.
export type LinkRoute = 'direct' | 'relayed' | 'unknown';
export type OnlineInvite = {
  relay?: RTCIceServer;
  onOpen?: (pc: RTCPeerConnection) => void;
};

export function iceConfig(online?: OnlineInvite): RTCConfiguration {
  if (!INTERNET_PLAY || !online) return { iceServers: [] };
  if (online.relay) return { iceServers: [online.relay], iceTransportPolicy: 'relay' };
  return { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] };
}

// Check the actual selected candidate pair once, outside the race loop.
export async function selectedRoute(pc: RTCPeerConnection): Promise<LinkRoute> {
  try {
    const stats = await pc.getStats();
    let pair: RTCIceCandidatePairStats | undefined;
    stats.forEach(stat => {
      if (stat.type === 'transport' && stat.selectedCandidatePairId) pair = stats.get(stat.selectedCandidatePairId);
      if (!pair && stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded') pair = stat;
    });
    if (pair) {
      const local = stats.get(pair.localCandidateId)?.candidateType;
      const remote = stats.get(pair.remoteCandidateId)?.candidateType;
      if (local === 'relay' || remote === 'relay') return 'relayed';
      if (local && remote) return 'direct';
    }
  } catch { /* Some browsers omit ICE statistics. */ }
  return 'unknown';
}
