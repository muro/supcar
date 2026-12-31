import { describe, expect, it, vi } from 'vitest';
import { iceConfig, selectedRemoteEndpoint, selectedRoute } from './ice.js';
import { packSdpSignal, unpackSdpSignal } from './p2p.js';

vi.mock('../../pairing/mode.js', () => ({ INTERNET_PLAY: true }));

describe('online and offline ICE paths', () => {
  it('uses STUN for the first attempt and TURN only for an explicit retry', () => {
    expect(iceConfig()).toEqual({iceServers:[]});
    expect(iceConfig({})).toEqual({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
    const relay = {urls:'turn:relay.example'};
    expect(iceConfig({relay})).toEqual({iceServers:[relay],iceTransportPolicy:'relay'});
  });

  it('exchanges public candidates only during online pairing', () => {
    const sdp = [
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 '+Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 12345 phone.local 3456 typ host',
      'a=candidate:2 1 udp 12222 192.0.2.1 4567 typ srflx raddr 10.0.0.1 rport 3456',
      'a=candidate:3 1 udp 11111 203.0.113.1 5678 typ relay raddr 192.0.2.1 rport 4567',
    ].join('\r\n');
    const offline = unpackSdpSignal(packSdpSignal('offer', sdp)).sdp;
    expect(offline).toContain('phone.local');
    expect(offline).not.toMatch(/srflx|relay/);
    const online = unpackSdpSignal(packSdpSignal('answer', sdp,true)).sdp;
    expect(online).toContain('192.0.2.1 4567 typ srflx');
    expect(online).toContain('203.0.113.1 5678 typ relay');
    expect(online).not.toContain('10.0.0.1');
  });

  it.each([['host','host','direct'],['host','srflx','direct'],['relay','host','relayed'],
    ['host','relay','relayed'],['relay','relay','relayed'],['', '', 'unknown']])(
    'identifies %s and %s as %s',async (local,remote,route)=>{
      const stats = new Map<string,object>([
        ['t',{type:'transport',selectedCandidatePairId:'pair'}],
        ['pair',{localCandidateId:'self',remoteCandidateId:'peer'}],
        ['self',{candidateType:local}],['peer',{candidateType:remote}],
      ]);
      const pc = {getStats:async()=>stats} as unknown as RTCPeerConnection;
      expect(await selectedRoute(pc)).toBe(route);
    });

  it('extracts the selected remote IP address and port from ICE stats', async () => {
    const makePc = (remote: object) => ({
      getStats: async () => new Map<string, object>([
        ['t', { type: 'transport', selectedCandidatePairId: 'pair' }],
        ['pair', { localCandidateId: 'self', remoteCandidateId: 'peer' }],
        ['peer', remote],
      ]),
    }) as unknown as RTCPeerConnection;
    expect(await selectedRemoteEndpoint(makePc({ address: '192.168.1.42', port: 54321 }))).toBe('192.168.1.42:54321');
    expect(await selectedRemoteEndpoint(makePc({ ip: 'fe80::1', port: 6000 }))).toBe('[fe80::1]:6000');
    expect(await selectedRemoteEndpoint(makePc({ address: '192.168.1.42' }))).toBeNull();
  });
});
