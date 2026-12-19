// IFund coordination Durable Objects (SQLite-backed, Workers Free plan).
// Supabase remains canonical for all product data; these objects hold only
// ephemeral coordination state: burst rate-limit windows and a short-lived
// agent-activity ring buffer. No ledger, payment, or donor data ever enters
// a Durable Object. Free-plan limits (Cloudflare docs, verified 2026-12-17):
// 100k requests/day, 13k GB-s/day, 5M rows read/day, 100k rows written/day,
// 5 GB stored total; exceeding a limit fails operations until 00:00 UTC,
// so every caller must fail open (rate limit) or degrade (activity feed).

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

/** Pure fixed-window decision, unit-tested without the Workers runtime. */
export function windowDecision(state, nowMs, limit, windowMs) {
  const windowStart = Math.floor(nowMs / windowMs) * windowMs;
  const count = state && state.windowStart === windowStart ? state.count : 0;
  const allowed = count < limit;
  return {
    allowed,
    count: allowed ? count + 1 : count,
    limit,
    remaining: Math.max(0, limit - (allowed ? count + 1 : count)),
    resetAt: new Date(windowStart + windowMs).toISOString(),
    windowStart,
  };
}

/**
 * One object per rate-limit key (e.g. "nexus-maps:<userId>"). Single-threaded
 * execution makes the read-modify-write atomic without a database round trip,
 * which is exactly what Supabase RPC counters cannot do for burst windows
 * without a row per request.
 */
export class RateLimiter {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS windows (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL
    )`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/check' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const limit = Math.min(10000, Math.max(1, Number(body.limit) || 60));
      const windowMs = Math.min(3600000, Math.max(1000, Number(body.windowMs) || 60000));
      const row = [...this.sql.exec('SELECT window_start, count FROM windows WHERE id = 1')][0];
      const decision = windowDecision(
        row ? { windowStart: row.window_start, count: row.count } : null,
        Date.now(), limit, windowMs);
      if (decision.allowed) {
        this.sql.exec(
          'INSERT INTO windows (id, window_start, count) VALUES (1, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET window_start = excluded.window_start, count = excluded.count',
          decision.windowStart, decision.count);
        // Alarm prunes stale state so idle keys do not accumulate storage.
        await this.ctx.storage.setAlarm(decision.windowStart + windowMs * 2);
      }
      return json(decision.allowed ? 200 : 429, decision);
    }
    if (url.pathname === '/peek') {
      const row = [...this.sql.exec('SELECT window_start, count FROM windows WHERE id = 1')][0];
      return json(200, { windowStart: row?.window_start ?? null, count: row?.count ?? 0 });
    }
    return json(404, { error: 'Not found.' });
  }

  async alarm() {
    this.sql.exec('DELETE FROM windows');
  }
}

const MAX_EVENTS = 100;
const EVENT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * One object per activity room (e.g. "user:<userId>" or "campaign:<id>").
 * Publishers POST real execution events; subscribers hold a hibernating
 * WebSocket (idle sockets are not billed duration on the free plan) and
 * receive events as they happen, replacing client polling of Supabase.
 * Events are ephemeral: ring buffer of the last 100, alarm-pruned after 24h.
 */
export class ActivityRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      payload TEXT NOT NULL
    )`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/publish' && request.method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return json(400, { error: 'Event object required.' });
      // Bound payload size; activity events are status lines, not documents.
      const payload = JSON.stringify(body).slice(0, 4096);
      const at = Date.now();
      this.sql.exec('INSERT INTO events (at, payload) VALUES (?, ?)', at, payload);
      this.sql.exec(
        'DELETE FROM events WHERE seq NOT IN (SELECT seq FROM events ORDER BY seq DESC LIMIT ?)',
        MAX_EVENTS);
      await this.ctx.storage.setAlarm(at + EVENT_TTL_MS);
      for (const ws of this.ctx.getWebSockets()) {
        try { ws.send(payload); } catch { /* socket closing; hibernation reaps it */ }
      }
      return json(200, { published: true, subscribers: this.ctx.getWebSockets().length });
    }
    if (url.pathname === '/recent') {
      const rows = [...this.sql.exec(
        'SELECT payload FROM events ORDER BY seq DESC LIMIT ?', MAX_EVENTS)];
      return json(200, { events: rows.map(r => JSON.parse(r.payload)).reverse() });
    }
    if (url.pathname === '/subscribe') {
      if (request.headers.get('upgrade') !== 'websocket')
        return json(426, { error: 'WebSocket upgrade required.' });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      const rows = [...this.sql.exec(
        'SELECT payload FROM events ORDER BY seq DESC LIMIT 20')];
      for (const row of rows.reverse()) {
        try { pair[1].send(row.payload); } catch { break; }
      }
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return json(404, { error: 'Not found.' });
  }

  webSocketMessage(ws) {
    // Subscribers are read-only; publishing goes through the authenticated
    // Pages gateway, never directly from a browser socket.
    try { ws.send(JSON.stringify({ status: 'read_only' })); } catch { /* closing */ }
  }

  async alarm() {
    this.sql.exec('DELETE FROM events WHERE at < ?', Date.now() - EVENT_TTL_MS);
    const row = [...this.sql.exec('SELECT MIN(at) AS oldest FROM events')][0];
    if (row?.oldest) await this.ctx.storage.setAlarm(row.oldest + EVENT_TTL_MS);
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return json(200, { ok: true, service: 'ifund-coordination', classes: ['RateLimiter', 'ActivityRoom'] });
    // No public surface: objects are reached only through bindings from
    // authenticated IFund Workers/Pages Functions.
    return json(404, { error: 'Not found.' });
  },
};
