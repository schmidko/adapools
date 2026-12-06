import pg from 'pg';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const balanceColumns = `(p.utxo_lovelace + p.rewards_lovelace)::text AS lovelace,
  p.addresses_with_utxo::int AS delegators, v.id AS version_id,
  v.checkpoint_height::text AS block_height, v.checkpoint_hash AS block_hash`;

export const isPoolSnapshotVersion = (value) => uuid.test(value || '');

const checkpointColumns = `v.anchor_height::text, v.anchor_hash, p.block_height::text, p.block_hash, p.observed_at,
  d.reward_height::text, d.reward_hash, d.reward_observed_at`;

const verifiedPoolSql = `
  FROM pool_snapshot.calculated_pool_balances p
  JOIN pool_snapshot.versions v ON v.id = p.version_id
  JOIN pool_snapshot.delta_checkpoints d ON d.version_id = p.version_id
  WHERE p.pool_id = $1 AND p.version_id = $2
    AND v.schema_version = 1 AND v.rule_version = 'pool-balance-v1'
    AND v.checks @> '{"source_mode":"live","live_build_complete":true,"live_anchor_confirmed":true}'
    AND v.checkpoint_height = v.anchor_height AND v.checkpoint_hash = v.anchor_hash
    AND p.block_height >= v.anchor_height AND d.reward_height >= v.anchor_height
    AND d.reward_epoch IS NOT NULL AND d.reward_hash IS NOT NULL
    AND d.reward_window_checkpoint_at = p.observed_at
    AND d.reward_observed_at <= p.observed_at
    AND p.utxo_lovelace >= 0 AND p.addresses_with_utxo BETWEEN 0 AND p.delegated_addresses
    AND 5 = (SELECT COUNT(*) FROM pool_snapshot.build_progress b
      WHERE b.version_id = v.id AND b.sealed
        AND b.phase IN ('addresses', 'utxos', 'balances', 'pools', 'aggregates'))`;

const calculatedBalanceSql = `
  SELECT (p.utxo_lovelace + p.rewards_lovelace)::text AS lovelace, p.addresses_with_utxo::int AS delegators,
    p.utxo_lovelace::text, p.rewards_lovelace::text, ${checkpointColumns}
  ${verifiedPoolSql}`;

const currentDelegatorsSql = `
  WITH pool AS (
    SELECT p.delegated_addresses::int AS total,
      (p.utxo_lovelace + p.rewards_lovelace) AS total_lovelace, ${checkpointColumns}
    ${verifiedPoolSql}
  ),
  candidates AS (
    (SELECT stake_address, balance_lovelace
     FROM pool_snapshot.calculated_pool_delegators
     WHERE version_id = $2 AND pool_id = $1 AND NOT from_delta
     ORDER BY balance_lovelace DESC, stake_address COLLATE "C"
     LIMIT ($3::int + $4::int))
    UNION ALL
    (SELECT stake_address, balance_lovelace
     FROM pool_snapshot.calculated_pool_delegators
     WHERE version_id = $2 AND pool_id = $1 AND from_delta
     ORDER BY balance_lovelace DESC, stake_address COLLATE "C"
     LIMIT ($3::int + $4::int))
  )
  SELECT pool.*, entries.delegators
  FROM pool
  CROSS JOIN LATERAL (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'stake_address', page.stake_address,
      'balance_lovelace', page.balance_lovelace::text,
      'pool_share_percent', (page.balance_lovelace * 100 / NULLIF(pool.total_lovelace, 0))::text
    ) ORDER BY page.balance_lovelace DESC, page.stake_address COLLATE "C"), '[]'::jsonb) AS delegators
    FROM (
      SELECT stake_address, balance_lovelace
      FROM candidates
      ORDER BY balance_lovelace DESC, stake_address COLLATE "C"
      LIMIT $3 OFFSET $4
    ) page
  ) entries`;

const livePreviewBalanceSql = `
  SELECT ${balanceColumns}
  FROM pool_snapshot.versions v
  JOIN pool_snapshot.pool_state p ON p.version_id = v.id AND p.pool_id = $1
  WHERE v.id = $2 AND v.kind = 'working' AND v.status = 'building'
    AND v.schema_version = 1 AND v.rule_version = 'pool-balance-v1'
    AND v.checks @> '{"source_mode":"live","live_build_complete":true,"live_anchor_confirmed":true}'
    AND v.checkpoint_height = v.anchor_height AND v.checkpoint_hash = v.anchor_hash
    AND 5 = (SELECT COUNT(*) FROM pool_snapshot.build_progress b
      WHERE b.version_id = v.id AND b.sealed
        AND b.phase IN ('addresses', 'utxos', 'balances', 'pools', 'aggregates'))`;

export const createSnapshotPostgres = (connectionString, { statementTimeout = 1000 } = {}) => {
  const pool = new pg.Pool({
    connectionString, max: 2, connectionTimeoutMillis: 1000,
    statement_timeout: statementTimeout, query_timeout: statementTimeout + 500,
    options: '-c default_transaction_read_only=on'
  });
  pool.on('error', (error) => console.warn('[adapools] Idle snapshot database connection failed', error.code || error.name));
  return pool;
};

export const readLiveSnapshotPreview = async (target, versionId, poolId) => {
  if (!isPoolSnapshotVersion(versionId)) throw new Error('invalid_snapshot_version');
  const { rows } = await target.query(livePreviewBalanceSql, [poolId, versionId]);
  return rows[0] ?? null;
};

const timeOf = (value) => value == null ? NaN : new Date(value).getTime();

const balanceResponse = (balance, status) => ({
  current_balance_lovelace: balance?.lovelace ?? null,
  current_balance_utxo_lovelace: balance?.utxoLovelace ?? null,
  current_balance_rewards_lovelace: balance?.rewardsLovelace ?? null,
  current_balance_numeric: balance ? Number(balance.lovelace) : null,
  current_balance_delegators: balance?.delegators ?? null,
  current_balance_updated_at: balance?.updatedAt ?? null,
  current_balance_snapshot_version: balance?.versionId ?? null,
  current_balance_snapshot_block: balance?.blockHeight ?? null,
  current_balance_status: status
});

export const readCachedPoolBalance = (versionId, balance) => {
  const cached = balance?.versionId === versionId && Number.isFinite(timeOf(balance?.updatedAt)) ? balance : null;
  return balanceResponse(cached, cached ? 'stale' : 'unavailable');
};

const verifyBalanceCheckpoint = async (chain, balance, now) => {
  const points = [
    [balance.anchor_height, balance.anchor_hash],
    [balance.block_height, balance.block_hash],
    [balance.reward_height, balance.reward_hash]
  ];
  const heights = [...new Set(points.map(([height]) => height))];
  const { rows } = await chain.query(`
    SELECT block_no::text AS height, encode(hash, 'hex') AS hash, time AT TIME ZONE 'UTC' AS time
    FROM block WHERE block_no = ANY($1::int[])`, [heights]);
  const blocks = new Map(rows.map((row) => [row.height, row]));
  if (rows.length !== heights.length || points.some(([height, hash]) => blocks.get(height)?.hash !== hash)) return null;

  const blockTime = timeOf(blocks.get(balance.block_height)?.time);
  const rewardObservedAt = timeOf(balance.reward_observed_at);
  const rewardBlockTime = timeOf(blocks.get(balance.reward_height)?.time);
  const observedAt = timeOf(balance.observed_at);
  const checkedAt = now();
  if ([blockTime, rewardBlockTime, rewardObservedAt, observedAt].some((time) => !Number.isFinite(time) || time > checkedAt) ||
      blockTime > observedAt || rewardBlockTime > rewardObservedAt || rewardObservedAt > observedAt) return null;

  return { blockTime, rewardTime: Math.min(rewardObservedAt, rewardBlockTime), observedAt };
};

const readVerifiedBalance = async (target, chain, poolId, versionId, now) => {
  const { rows: [balance] } = await target.query(calculatedBalanceSql, [poolId, versionId]);
  const checkpoint = balance && await verifyBalanceCheckpoint(chain, balance, now);
  if (!checkpoint) return null;
  const { blockTime, rewardTime, observedAt } = checkpoint;
  return {
    versionId, blockHeight: balance.block_height, blockHash: balance.block_hash, rewardHash: balance.reward_hash,
    lovelace: balance.lovelace, utxoLovelace: balance.utxo_lovelace, rewardsLovelace: balance.rewards_lovelace,
    delegators: balance.delegators, observedAt: new Date(observedAt),
    blockTime: new Date(blockTime), rewardTime: new Date(rewardTime), updatedAt: new Date(Math.min(blockTime, rewardTime))
  };
};

export const createCurrentDelegatorsReader = ({ target, chain, versionId, maxAgeMs, rewardMaxAgeMs, now = Date.now }) =>
  async (poolId, { page, limit }) => {
    const offset = (page - 1) * limit;
    const { rows: [pool] } = await target.query(currentDelegatorsSql, [poolId, versionId, limit, offset]);
    if (!pool || pool.delegators.length !== Math.max(0, Math.min(limit, pool.total - offset))) return null;
    const checkpoint = await verifyBalanceCheckpoint(chain, pool, now);
    if (!checkpoint) return null;
    const { blockTime, rewardTime } = checkpoint;
    const checkedAt = now();
    const fresh = checkedAt - blockTime <= maxAgeMs && checkedAt - rewardTime <= rewardMaxAgeMs;
    return {
      delegators: pool.delegators.map((row, index) => ({ ...row, rank: offset + index + 1 })),
      total: pool.total, page, limit, snapshot_block: pool.block_height,
      updated_at: new Date(Math.min(blockTime, rewardTime)),
      status: fresh ? 'fresh' : 'stale'
    };
  };

export const createPoolBalanceReader = ({
  target, chain, poolMetrics, versionId, maxAgeMs, rewardMaxAgeMs = maxAgeMs, now = Date.now
}) => {
  if (!isPoolSnapshotVersion(versionId) || ![maxAgeMs, rewardMaxAgeMs].every((age) => Number.isSafeInteger(age) && age > 0)) {
    throw new Error('invalid_snapshot_reader_configuration');
  }
  let retryAt = 0;
  let nextCacheErrorLogAt = 0;
  return async (poolId, cachedBalance) => {
    const fallback = () => readCachedPoolBalance(versionId, cachedBalance);
    if (now() < retryAt) return fallback();
    let balance;
    try {
      balance = await readVerifiedBalance(target, chain, poolId, versionId, now);
    } catch (error) {
      if (now() >= retryAt) {
        retryAt = now() + 60_000;
        console.warn('[adapools] Snapshot pool balance unavailable', error.code || error.name);
      }
      return fallback();
    }
    if (!balance) return fallback();

    const cachedAt = cachedBalance?.versionId === versionId ? timeOf(cachedBalance.observedAt) : NaN;
    const observedAt = balance.observedAt.getTime();
    if (cachedAt > observedAt) return fallback();
    const needsBreakdown = cachedAt === observedAt && (cachedBalance.utxoLovelace == null || cachedBalance.rewardsLovelace == null);
    if (!Number.isFinite(cachedAt) || cachedAt < observedAt || needsBreakdown) {
      try {
        await poolMetrics.updateOne({
          bech32_pool_id: poolId,
          $or: [
            { 'verified_snapshot_balance.observedAt': { $exists: false } },
            { 'verified_snapshot_balance.observedAt': { $lt: balance.observedAt } },
            {
              'verified_snapshot_balance.versionId': versionId,
              'verified_snapshot_balance.observedAt': balance.observedAt,
              'verified_snapshot_balance.blockHash': balance.blockHash,
              'verified_snapshot_balance.rewardHash': balance.rewardHash,
              'verified_snapshot_balance.lovelace': balance.lovelace,
              $or: [
                { 'verified_snapshot_balance.utxoLovelace': null },
                { 'verified_snapshot_balance.rewardsLovelace': null }
              ]
            }
          ]
        }, { $set: { verified_snapshot_balance: balance } }, { timeoutMS: 1000 });
      } catch (error) {
        if (now() >= nextCacheErrorLogAt) {
          nextCacheErrorLogAt = now() + 60_000;
          console.warn('[adapools] Could not store the verified pool balance', error.code || error.name);
        }
      }
    }
    const fresh = now() - balance.blockTime.getTime() <= maxAgeMs && now() - balance.rewardTime.getTime() <= rewardMaxAgeMs;
    return balanceResponse(balance, fresh ? 'fresh' : 'stale');
  };
};
