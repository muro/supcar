const GB = 1_000_000_000;
const reportURL = 'https://aidistillery.dev/supcar/api/pair/usage';
const levels = [500, 800, 900];

export function budget(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) throw new Error('Invalid usage');
  const gb = bytes / GB;
  return {
    level: levels.filter(limit => gb >= limit).at(-1) ?? 0,
    allowed: gb < 900,
    remainingGB: Math.max(0, 1000 - gb),
    estimatedCostUSD: Math.max(0, gb - 1000) * 0.05,
  };
}

async function analytics(env, fields) {
  const query = `{viewer{accounts(filter:{accountTag:"${env.ACCOUNT_ID}"}){${fields}}}}`;
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.ANALYTICS_TOKEN },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(5000),
  });
  const { data, errors } = await response.json();
  if (!response.ok || errors?.length || data?.viewer?.accounts?.length !== 1) {
    throw new Error('Cloudflare usage unavailable');
  }
  return data.viewer.accounts[0];
}

function bytes(rows, key = 'egressBytes') {
  if (!Array.isArray(rows)) throw new Error('Missing usage');
  return rows.reduce((sum, row) => {
    const n = row?.sum?.[key];
    if (!Number.isFinite(n) || n < 0) throw new Error('Invalid usage');
    return sum + n;
  }, 0);
}

const date = ms => new Date(ms).toISOString().slice(0, 10);
const range = day => `date_geq:"${day.slice(0, 7)}-01" date_leq:"${day}"`;

// Use independent account totals, never the sampled per-lobby breakdown, for the cutoff.
export async function totals(env, now, previous) {
  const day = date(now);
  const month = day.slice(0, 7);
  const filter = range(day);
  const result = await analytics(env, `
    turn:callsTurnUsageAdaptiveGroups(limit:1 filter:{${filter}}){sum{egressBytes}}
    sfu:callsUsageAdaptiveGroups(limit:1 filter:{${filter}}){sum{egressBytes}}`);
  const turnBytes = bytes(result.turn);
  const sfuBytes = bytes(result.sfu);
  // A delayed or sampled result must not turn the relay back on during the same month.
  const usedBytes = Math.max(turnBytes + sfuBytes, previous?.month === month ? previous.usedBytes : 0);
  return { month, checkedAt: now, turnBytes, sfuBytes, usedBytes, ...budget(usedBytes) };
}

export async function breakdown(env, day) {
  // Group first. Filtering keyId inside the API can return an empty set for an active key.
  const filter = range(day);
  const sums = 'sum{egressBytes ingressBytes}';
  const data = await analytics(env, `
    game:callsTurnUsageAdaptiveGroups(limit:10000 filter:{${filter}}){dimensions{keyId} ${sums}}
    daily:callsTurnUsageAdaptiveGroups(limit:10000 filter:{${filter}}){dimensions{keyId date} ${sums}}
    rooms:callsTurnUsageAdaptiveGroups(limit:10000 filter:{${filter}} orderBy:[sum_egressBytes_DESC]){
      dimensions{keyId customIdentifier} ${sums}
    }`);
  const ours = rows => rows.filter(row => row.dimensions.keyId === env.TURN_ID);
  const traffic = rows => ({ out: bytes(rows), in: bytes(rows, 'ingressBytes') });
  return {
    game: traffic(ours(data.game)),
    daily: ours(data.daily).map(row => ({ day: row.dimensions.date, ...traffic([row]) })),
    rooms: ours(data.rooms).slice(0, 1000).map(row => ({ id: row.dimensions.customIdentifier, ...traffic([row]) })),
  };
}

export async function notify(env, usage, storage, now) {
  if (!usage.level || !env.ALERT_TO || !env.EMAIL) return;
  const key = 'email-' + usage.month;
  const last = await storage.get(key);
  if (last?.sent >= usage.level || (last?.attempt === usage.level && now - last.at < 3600_000)) return;
  const attempt = { sent: last?.sent ?? 0, at: now, attempt: usage.level };
  await storage.put(key, attempt);
  const action = usage.allowed
    ? 'SUPCAR stops new relay connections at 900 GB. Direct connections stay available.'
    : 'SUPCAR paused new relay connections. Existing races and direct connections can continue.';
  try {
    await env.EMAIL.send({
      from: 'supcar@aidistillery.dev', to: env.ALERT_TO,
      subject: `SUPCAR reached the ${usage.level} GB relay warning`,
      text: `Cloudflare Realtime usage reached ${(usage.usedBytes / GB).toFixed(2)} GB this month across your account. The shared allowance is 1,000 GB.\n\n${action}\n\nView the private usage report at ${reportURL}`,
    });
    await storage.put(key, { ...attempt, sent: usage.level });
  } catch {
    console.warn('SUPCAR usage alert could not be sent. Will retry in one hour.');
  }
}

export class RelayMeter {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS links (
      id TEXT PRIMARY KEY, day TEXT, connected INTEGER, direct INTEGER DEFAULT 0,
      relayed INTEGER DEFAULT 0, unknown INTEGER DEFAULT 0)`);
  }

  async usage() {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.refresh().finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  async refresh() {
    const now = Date.now();
    const storage = this.ctx.storage;
    const previous = await storage.get('usage');
    if (previous?.month === date(now).slice(0, 7) && now - previous.checkedAt < 30_000) return previous;
    try {
      const value = await totals(this.env, now, previous);
      await storage.put('usage', value);
      if (value.level) await notify(this.env, value, storage, now);
      return value;
    } catch {
      console.warn('SUPCAR could not verify usage. New relay sessions paused.');
      return { ...previous, unavailable: true, allowed: false };
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    const day = date(now);
    if (url.pathname === '/link') {
      const { id, route } = await request.json();
      if (!/^[a-f0-9]{32}$/.test(id) || !['direct', 'relayed', 'unknown'].includes(route)) return new Response(null, { status: 400 });
      this.sql.exec(`INSERT INTO links (id,day,connected,${route}) VALUES (?,?,?,1)
        ON CONFLICT(id) DO UPDATE SET ${route}=${route}+1`, id, day, now);
      return new Response(null, { status: 204 });
    }
    const usage = await this.usage();
    if (url.pathname === '/check') {
      return Response.json({ allowed: usage.allowed, level: usage.level ?? 0, unavailable: !!usage.unavailable });
    }
    if (url.pathname === '/refresh') {
      this.sql.exec('DELETE FROM links WHERE day < ?', date(now - 32 * 86400_000));
      return new Response(null, { status: 204 });
    }
    const start = day.slice(0, 7) + '-01';
    const links = this.sql.exec('SELECT * FROM links WHERE day >= ? ORDER BY connected DESC LIMIT 1000', start).toArray();
    const dailyLinks = this.sql.exec(`SELECT day, SUM(direct) AS direct, SUM(relayed) AS relayed, SUM(unknown) AS unknown
      FROM links WHERE day >= ? GROUP BY day`, start).toArray();
    let traffic;
    try {
      traffic = await breakdown(this.env, day);
    } catch {
      traffic = { unavailable: true };
    }
    const email = await this.ctx.storage.get('email-' + day.slice(0, 7));
    return Response.json({ usage, traffic, links, dailyLinks, email: {
      configured: !!(this.env.ALERT_TO && this.env.EMAIL), lastSent: email?.sent ?? 0,
      retrying: !!email && email.sent < email.attempt,
    } }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
}

export function meter(env, path, body) {
  const obj = env.METER.get(env.METER.idFromName('account'));
  return obj.fetch('https://meter' + path, body ? { method: 'POST', body: JSON.stringify(body) } : {});
}

export async function report(request, env) {
  if (!env.REPORT_KEY || request.headers.get('Authorization') !== 'Bearer ' + env.REPORT_KEY) {
    return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  return meter(env, '/report');
}
