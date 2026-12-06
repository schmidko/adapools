import assert from 'node:assert/strict';
import test from 'node:test';
import { registerMetricsRoutes } from '../server/metricsModule.js';
import { createPoolBalanceReader, readLiveSnapshotPreview } from '../server/poolSnapshot.js';

const poolId = 'pool1example';
const versionId = 'd74f1550-cf4b-4ac5-b311-c30cac16a1f2';
const checkpointTime = new Date('2026-12-06T08:30:00Z');
const rewardTime = new Date('2026-12-06T08:28:00Z');
const observationTime = new Date('2026-12-06T08:30:10Z');
const now = () => Date.parse('2026-12-06T08:31:00Z');
const snapshot = {
  lovelace: '1000001', delegators: 2, version_id: versionId,
  anchor_height: '14288443', anchor_hash: 'anchor',
  block_height: '14292812', block_hash: 'confirmed', observed_at: observationTime,
  reward_height: '14292804', reward_hash: 'reward', reward_observed_at: new Date('2026-12-06T08:28:30Z')
};
const checkpoints = [
  { height: '14288443', hash: 'anchor', time: new Date('2026-12-05T07:05:35Z') },
  { height: '14292812', hash: 'confirmed', time: checkpointTime },
  { height: '14292804', hash: 'reward', time: rewardTime }
];
const verified = {
  versionId, lovelace: snapshot.lovelace, delegators: 2, blockHeight: snapshot.block_height,
  blockHash: snapshot.block_hash, rewardHash: snapshot.reward_hash, observedAt: observationTime,
  updatedAt: rewardTime, blockTime: checkpointTime, rewardTime
};

const reader = (snapshotRows = [snapshot], blocks = checkpoints, options = {}) => createPoolBalanceReader({
  target: { query: async (query, values) => {
    assert.match(query, /pool_snapshot\.calculated_pool_balances/);
    assert.deepEqual(values, [poolId, versionId]);
    return { rows: snapshotRows };
  } },
  chain: { query: async (_query, values) => {
    const heights = snapshotRows[0];
    assert.deepEqual(values, [[...new Set([heights.anchor_height, heights.block_height, heights.reward_height])]]);
    return { rows: blocks };
  } },
  poolMetrics: { updateOne: async () => {} }, versionId,
  maxAgeMs: 300_000, now, ...options
});

const fetchMetrics = async (metrics, readPoolBalance) => {
  const handlers = {};
  registerMetricsRoutes({
    app: { get: (route, handler) => { handlers[route] = handler; } },
    collections: {
      poolMetrics: { findOne: async () => metrics },
      blocks: { countDocuments: async () => 3 }
    },
    readPoolBalance
  });
  let response;
  await handlers['/api/pools/:poolId/metrics']({ params: { poolId } }, {
    json: (body) => { response = body; }
  });
  return response;
};

test('serves calculated balances and saves both verified checkpoints with a monotonic Mongo write', async () => {
  const writes = [];
  const read = reader(undefined, undefined, { poolMetrics: { updateOne: async (...args) => { writes.push(args); } } });
  assert.deepEqual(await read(poolId), {
    current_balance_lovelace: '1000001',
    current_balance_numeric: 1000001,
    current_balance_delegators: 2,
    current_balance_updated_at: rewardTime,
    current_balance_snapshot_version: versionId,
    current_balance_snapshot_block: '14292812',
    current_balance_status: 'fresh'
  });
  assert.deepEqual(writes, [[
    { bech32_pool_id: poolId, $or: [
      { 'verified_snapshot_balance.observedAt': { $exists: false } },
      { 'verified_snapshot_balance.observedAt': { $lt: observationTime } }
    ] },
    { $set: { verified_snapshot_balance: verified } },
    { timeoutMS: 1000 }
  ]]);
  assert.equal((await read(poolId, verified)).current_balance_status, 'fresh');
  assert.equal(writes.length, 1);
});

test('flags old block and reward times separately, even with a recent observation', async () => {
  const oldBlock = await reader(undefined, undefined, { maxAgeMs: 59_000, rewardMaxAgeMs: 300_000 })(poolId);
  const oldReward = await reader(undefined, undefined, { rewardMaxAgeMs: 179_000 })(poolId);
  for (const balance of [oldBlock, oldReward]) {
    assert.equal(balance.current_balance_status, 'stale');
    assert.equal(balance.current_balance_lovelace, '1000001');
    assert.deepEqual(balance.current_balance_updated_at, rewardTime);
  }
  const future = { ...snapshot, observed_at: new Date(now() + 1_000) };
  assert.equal((await reader([future])(poolId, verified)).current_balance_status, 'stale');
});

test('falls back to the same-rule balance for a replaced, missing, or duplicate chain checkpoint', async () => {
  const changedReward = checkpoints.map((row) => row.height === snapshot.reward_height ? { ...row, hash: 'replaced' } : row);
  const changedAnchor = checkpoints.map((row) => row.height === snapshot.anchor_height ? { ...row, hash: 'replaced' } : row);
  for (const blocks of [[], checkpoints.slice(1), [...checkpoints, checkpoints[1]], changedReward, changedAnchor]) {
    const result = await reader([snapshot], blocks)(poolId, verified);
    assert.equal(result.current_balance_status, 'stale');
    assert.equal(result.current_balance_lovelace, '1000001');
  }
  const newer = { ...verified, lovelace: '77', observedAt: new Date(now()) };
  assert.equal((await reader()(poolId, newer)).current_balance_lovelace, '77');
  assert.equal((await reader([], [])(poolId, { ...verified, versionId: 'old-version' })).current_balance_status, 'unavailable');
});

test('retains the epoch delegator count and keeps internal snapshot data out of the API', async () => {
  const result = await fetchMetrics({
    current_balance_lovelace: '100', current_balance_delegators: 200,
    current_balance_updated_at: new Date(now()), active_stake_lovelace: '900',
    lifetime_blocks: 3, delegators: 5, verified_snapshot_balance: verified
  }, reader());
  assert.equal(result.current_balance_lovelace, '1000001');
  assert.equal(result.current_balance_delegators, 2);
  assert.equal(result.current_balance_updated_at, rewardTime.toISOString());
  assert.equal(result.active_stake_lovelace, '900');
  assert.equal(result.lifetime_blocks, 3);
  assert.equal(result.delegators, 5);
  assert.equal(Object.hasOwn(result, 'verified_snapshot_balance'), false);
});

test('masks legacy balance fields during an outage and uses the persisted value after restart', async () => {
  let attempts = 0;
  const target = { query: async () => { attempts++; throw new Error('connection failed'); } };
  const makeReader = () => reader(undefined, undefined, { target });
  const mongoMetrics = {
    current_balance_lovelace: '9999', current_balance_delegators: 123,
    current_balance_numeric: 9999, current_balance_updated_at: new Date(now()),
    active_stake_lovelace: '900'
  };
  const firstReader = makeReader();
  const unavailable = await fetchMetrics(mongoMetrics, firstReader);
  assert.equal(unavailable.current_balance_status, 'unavailable');
  assert.equal(unavailable.current_balance_lovelace, null);
  assert.equal(unavailable.current_balance_numeric, null);
  assert.equal(unavailable.current_balance_delegators, null);
  assert.equal(unavailable.current_balance_updated_at, null);
  assert.equal(unavailable.active_stake_lovelace, '900');
  const persisted = await fetchMetrics({ ...mongoMetrics, verified_snapshot_balance: verified }, firstReader);
  assert.equal(persisted.current_balance_status, 'stale');
  assert.equal(persisted.current_balance_lovelace, '1000001');
  assert.equal(attempts, 1);
  assert.deepEqual(await fetchMetrics({ ...mongoMetrics, verified_snapshot_balance: verified }, makeReader()), persisted);
  assert.equal((await fetchMetrics(mongoMetrics)).current_balance_lovelace, '9999');
});

test('preview requires an explicit snapshot version', async () => {
  const target = { query: async (_query, values) => {
    assert.deepEqual(values, [poolId, versionId]);
    return { rows: [snapshot] };
  } };
  assert.deepEqual(await readLiveSnapshotPreview(target, versionId, poolId), snapshot);
  await assert.rejects(readLiveSnapshotPreview(target, 'invalid', poolId), /invalid_snapshot_version/);
});
