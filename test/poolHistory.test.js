import test from 'node:test';
import assert from 'node:assert/strict';
import { registerPoolHistoryRoutes } from '../server/poolHistoryModule.js';

test('caches pool history and serves stale data if refresh fails', async () => {
  let handler;
  let clock = 0;
  let calls = 0;
  let fail = false;
  registerPoolHistoryRoutes({
    app: { get: (_, fn) => { handler = fn; } },
    postgres: { query: async () => { calls++; if (fail) throw new Error('unavailable'); return { rows: [{ new_pools: 8, retired_pools: 13, history: [] }] }; } },
    now: () => clock
  });
  const request = async () => { let body; const res = { json: (value) => { body = value; }, status: () => res }; await handler({}, res); return body; };
  assert.equal((await request()).new_pools, 8);
  assert.equal((await request()).stale, false);
  assert.equal(calls, 1);
  clock = 3600001;
  fail = true;
  assert.equal((await request()).stale, true);
  assert.equal(calls, 2);
});

test('returns unavailable without a previously cached result', async () => {
  let handler;
  registerPoolHistoryRoutes({ app: { get: (_, fn) => { handler = fn; } }, postgres: { query: async () => { throw new Error('unavailable'); } } });
  let status;
  let body;
  const res = { status: (value) => { status = value; return res; }, json: (value) => { body = value; } };
  await handler({}, res);
  assert.equal(status, 503);
  assert.equal(body.error, 'pool_history_unavailable');
});
