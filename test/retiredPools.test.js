import assert from 'node:assert/strict';
import test from 'node:test';
import { registerPoolRoutes } from '../server/poolModule.js';

const loadRetiredPools = async (rows, refresh) => {
  const routes = new Map();
  registerPoolRoutes({
    app: { get: (name, handler) => routes.set(name, handler) },
    collections: {
      retiredPoolMetrics: { find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => rows }) }) }) },
      poolCache: { find: () => ({ toArray: async () => [] }) },
      cacheMeta: { findOne: async (filter) => {
        assert.deepEqual(filter, { key: 'adapools-retired-pool-metrics' });
        return refresh;
      } }
    }
  });
  let result;
  await routes.get('/api/pools/retired')({}, { json: (body) => { result = body; } });
  return result;
};

test('reports the scheduler interval and last completed refresh even for an empty list', async () => {
  const last = new Date('2026-12-07T04:20:05Z');
  const result = await loadRetiredPools([], { refresh_interval_hours: 2, last_refreshed_at: last });
  assert.equal(result.refresh_interval_hours, 2);
  assert.deepEqual(result.last_refreshed_at, last);
  assert.deepEqual(result.retirements, []);
});

test('falls back to the latest valid data timestamp for a legacy daily cache', async () => {
  const last = new Date('2026-12-07T00:20:05Z');
  const result = await loadRetiredPools([
    { bech32_pool_id: 'older', updated_at: new Date('2026-12-06T00:20:05Z') },
    { bech32_pool_id: 'unknown', updated_at: null },
    { bech32_pool_id: 'latest', updated_at: last }
  ], null);
  assert.equal(result.refresh_interval_hours, 24);
  assert.deepEqual(result.last_refreshed_at, last);
  assert.equal((await loadRetiredPools([], null)).last_refreshed_at, null);
});
