const SQL = `
  WITH tip AS (
    SELECT time FROM block WHERE block_no IS NOT NULL ORDER BY id DESC LIMIT 1
  ), first_reg AS (
    SELECT pu.hash_id, MIN(b.time) AS first_time
    FROM pool_update pu JOIN tx t ON t.id = pu.registered_tx_id JOIN block b ON b.id = t.block_id
    WHERE b.block_no IS NOT NULL GROUP BY pu.hash_id
  ), monthly AS (
    SELECT date_trunc('month', first_time) AS month, COUNT(*)::int AS new_pools
    FROM first_reg GROUP BY 1
  ), months AS (
    SELECT generate_series((SELECT MIN(month) FROM monthly), date_trunc('month', (SELECT time FROM tip)), interval '1 month') AS month
  ), retired AS (
    SELECT DISTINCT pr.hash_id
    FROM pool_retire pr JOIN tx t ON t.id = pr.announced_tx_id
    JOIN block b ON b.id = t.block_id JOIN epoch e ON e.no = pr.retiring_epoch CROSS JOIN tip
    WHERE b.block_no IS NOT NULL AND e.start_time > tip.time - interval '30 days' AND e.start_time <= tip.time
      AND NOT EXISTS (
        SELECT 1 FROM pool_update pu JOIN tx t2 ON t2.id = pu.registered_tx_id JOIN block b2 ON b2.id = t2.block_id
        WHERE pu.hash_id = pr.hash_id AND pu.registered_tx_id > pr.announced_tx_id
          AND b2.block_no IS NOT NULL AND b2.time < e.start_time
      )
  ), history AS (
    SELECT months.month, SUM(COALESCE(monthly.new_pools, 0)) OVER (ORDER BY months.month)::int AS total
    FROM months LEFT JOIN monthly ON monthly.month = months.month
  )
  SELECT tip.time AS as_of,
    (SELECT COUNT(*)::int FROM first_reg WHERE first_time > tip.time - interval '30 days' AND first_time <= tip.time) AS new_pools,
    (SELECT COUNT(*)::int FROM retired) AS retired_pools,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('month', to_char(month, 'YYYY-MM'), 'total', total) ORDER BY month) FROM history), '[]'::jsonb) AS history
  FROM tip
`;

export const registerPoolHistoryRoutes = ({ app, postgres, now = Date.now }) => {
  let cached = null;
  let pending = null;
  app.get('/api/pools/history', async (_req, res) => {
    try {
      if (!cached || now() - cached.checkedAt >= 60 * 60 * 1000) {
        if (!pending) pending = postgres.query(SQL).then(({ rows }) => {
          if (!rows[0]) throw new Error('pool_history_no_chain_tip');
          cached = { data: rows[0], checkedAt: now() };
          return cached;
        }).finally(() => { pending = null; });
        await pending;
      }
      res.json({ ...cached.data, stale: false });
    } catch (error) {
      console.error('[adapools] Failed to load pool history:', error.code || error.message);
      if (cached) return res.json({ ...cached.data, stale: true });
      res.status(503).json({ error: 'pool_history_unavailable' });
    }
  });
};
