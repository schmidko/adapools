import test from 'node:test';
import assert from 'node:assert/strict';
import { registerPoolHistoryRoutes } from '../server/poolHistoryModule.js';

const invoke = async (data, now) => {
  let handler;
  registerPoolHistoryRoutes({ app: { get: (_, fn) => { handler = fn; } }, cacheMeta: { findOne: async (filter, options) => {
    assert.deepEqual(filter, { key: 'adapools-pool-network-history', version: 2 });
    assert.equal(options.projection.history, 1);
    assert.equal(options.projection.updates, undefined);
    return data;
  } }, now: () => now });
  let status = 200;
  let body;
  const res = { status: (value) => { status = value; return res; }, json: (value) => { body = value; } };
  await handler({}, res);
  return { status, body };
};

test('serves precomputed history and marks old data stale', async () => {
  const time = Date.parse('2026-01-01T00:00:00Z');
  const data = { as_of: new Date(time), updated_at: new Date(time), history: [{ epoch: 1, active_pools: 3 }], new_pools: 2, retired_pools: 1 };
  assert.equal((await invoke(data, time)).body.stale, false);
  assert.equal((await invoke(data, time + 7200001)).body.stale, true);
});

test('reports unavailable until the worker has published a complete result', async () => {
  assert.deepEqual(await invoke(null, 0), { status: 503, body: { error: 'pool_history_unavailable' } });
});
