import { meter } from './usage.mjs';

// Cloudflare's long-lived key stays here. Each endpoint gets its own short-lived password.
async function issue(env, lobbyId) {
  const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.TURN_SECRET, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 3600, customIdentifier: lobbyId }),
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw new Error('Relay credentials unavailable');
  const { iceServers } = await response.json();
  const { username, credential } = iceServers.find(server => server.username && server.credential);
  // UDP for mobile, TCP and TLS for networks that filter UDP.
  return { username, credential, urls: [
    'turn:turn.cloudflare.com:3478?transport=udp',
    'turn:turn.cloudflare.com:3478?transport=tcp',
    'turns:turn.cloudflare.com:443?transport=tcp',
  ] };
}

export async function relay(env, lobbyId, limiterKey) {
  if (!env.TURN_ID || !env.TURN_SECRET || !lobbyId) return null;
  const { success } = await env.RELAY_LIMIT.limit({ key: limiterKey });
  if (!success) return null;
  const status = await (await meter(env, '/check')).json();
  if (status.allowed !== true) return { status };
  const [host, guest] = await Promise.all([issue(env, lobbyId), issue(env, lobbyId)]);
  return { status, host, guest };
}
