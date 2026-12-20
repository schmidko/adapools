export const registerPoolHistoryRoutes = ({ app, cacheMeta, now = Date.now }) => {
  app.get('/api/pools/history', async (_req, res) => {
    try {
      const data = await cacheMeta.findOne({ key: 'adapools-pool-network-history', version: 1 }, {
        projection: { _id: 0, current_epoch: 1, as_of: 1, updated_at: 1, checkpoint_height: 1, history: 1, new_pools: 1, retired_pools: 1 }
      });
      if (!data || !Array.isArray(data.history) || !data.history.length) return res.status(503).json({ error: 'pool_history_unavailable' });
      const updatedAt = new Date(data.updated_at).getTime();
      const asOf = new Date(data.as_of).getTime();
      const stale = !Number.isFinite(updatedAt) || !Number.isFinite(asOf) || now() - updatedAt > 2 * 60 * 60 * 1000 || now() - asOf > 2 * 60 * 60 * 1000;
      res.json({ ...data, stale });
    } catch (error) {
      console.error('[adapools] Failed to load pool history:', error.code || error.message);
      res.status(503).json({ error: 'pool_history_unavailable' });
    }
  });
};
