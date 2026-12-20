import { useEffect, useState } from 'react';
import { Card, Statistic, Tooltip, Typography } from 'antd';
import { formatNumber } from '../utils/format.js';
import { api } from '../api/client.js';

const PoolHistory = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await api.getPoolHistory();
        if (active) { setData(result); setError(false); }
      } catch { if (active) setError(true); }
    };
    load();
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const points = data?.history || [];
  const max = Math.max(...points.map((point) => point.total), 1);
  const coords = points.map((point, index) => `${points.length > 1 ? index * 100 / (points.length - 1) : 0},${48 - point.total / max * 44}`).join(' ');
  const asOf = data?.as_of ? new Date(data.as_of).toLocaleString() : null;

  return (
    <section className="pool-history-section" aria-label="Cardano pool history and monthly activity">
      <Card size="small" className="pool-history-chart">
        <div className="pool-history-heading">
          <Typography.Text type="secondary">Total registered pools</Typography.Text>
          <Typography.Text strong>{points.length ? formatNumber(points.at(-1).total) : '—'}</Typography.Text>
        </div>
        {points.length > 0 ? <>
          <svg viewBox="0 0 100 50" preserveAspectRatio="none" role="img" aria-label={`Cumulative registered pools from ${points[0].month} to ${points.at(-1).month}`}>
            <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="pool-history-axis"><span>{points[0].month}</span><span>{points.at(-1).month}</span></div>
        </> : <Typography.Text type="secondary">{error ? 'History temporarily unavailable' : 'Loading history…'}</Typography.Text>}
        <Typography.Text type={data?.stale ? 'warning' : 'secondary'} className="pool-history-note">
          {data?.stale && 'Cached · '}{asOf ? `As of ${asOf} · includes retired pools` : 'Includes retired pools'}
        </Typography.Text>
      </Card>
      <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools with their first registration in the 30 days ending at the displayed data time.">New pools · last 30 days</Tooltip>} value={data ? formatNumber(data.new_pools) : '—'} /></Card>
      <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools whose retirement took effect in the 30 days ending at the displayed data time; cancelled retirements are excluded.">Retired pools · last 30 days</Tooltip>} value={data ? formatNumber(data.retired_pools) : '—'} /></Card>
    </section>
  );
};

export default PoolHistory;
