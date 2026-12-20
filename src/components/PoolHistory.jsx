import { useEffect, useState } from 'react';
import { Card, Statistic, Tooltip, Typography } from 'antd';
import { formatNumber } from '../utils/format.js';
import { api } from '../api/client.js';

const PoolHistory = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [selectedEpoch, setSelectedEpoch] = useState(null);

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
  const min = Math.min(...points.map((point) => point.active_pools), 0);
  const max = Math.max(...points.map((point) => point.active_pools), 1);
  const x = (index) => points.length > 1 ? 2 + index * 96 / (points.length - 1) : 50;
  const y = (point) => 46 - (point.active_pools - min) / (max - min) * 40;
  const coords = points.map((point, index) => `${x(index)},${y(point)}`).join(' ');
  const selectedIndex = points.findIndex((point) => point.epoch === selectedEpoch);
  const activeIndex = selectedIndex < 0 ? points.length - 1 : selectedIndex;
  const selected = points[activeIndex];
  const previous = points[activeIndex - 1];
  const change = selected && previous ? selected.active_pools - previous.active_pools : null;
  const asOf = data?.as_of ? new Date(data.as_of).toLocaleString() : null;

  return (
    <section className="pool-history-section" aria-label="Cardano pool history and monthly activity">
      <Card size="small" className="pool-history-chart">
        <div className="pool-history-heading">
          <Typography.Text type="secondary">Active pools · epoch {selected?.epoch ?? '—'}</Typography.Text>
          <Typography.Text strong>{selected ? formatNumber(selected.active_pools) : '—'}</Typography.Text>
        </div>
        {points.length > 0 ? <>
          <svg viewBox="0 0 100 50" preserveAspectRatio="none" role="group" aria-label={`Active pools from epoch ${points[0].epoch} to ${points.at(-1).epoch}`}>
            <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            {selected && <circle cx={x(activeIndex)} cy={y(selected)} r="1" fill="currentColor" />}
            {points.map((point, index) => <rect key={point.epoch} x={index * 100 / points.length} y="0" width={100 / points.length} height="50" fill="transparent" tabIndex="0" role="button" aria-label={`Epoch ${point.epoch}: ${formatNumber(point.active_pools)} active pools`} onMouseEnter={() => setSelectedEpoch(point.epoch)} onFocus={() => setSelectedEpoch(point.epoch)} onClick={() => setSelectedEpoch(point.epoch)}><title>Epoch {point.epoch}: {formatNumber(point.active_pools)} active pools</title></rect>)}
          </svg>
          <div className="pool-history-axis"><span>Epoch {points[0].epoch}</span><span>{change == null ? '' : `${change > 0 ? '+' : ''}${formatNumber(change)} vs previous epoch`}</span><span>Epoch {points.at(-1).epoch}</span></div>
        </> : <Typography.Text type="secondary">{error ? 'History temporarily unavailable' : 'Loading history…'}</Typography.Text>}
        <Typography.Text type={data?.stale || error ? 'warning' : 'secondary'} className="pool-history-note">
          {(data?.stale || (error && data)) && 'Cached · '}{asOf ? `As of ${asOf} · ` : ''}Not retired · declared pledge &gt; 1,000 ADA · hover for each epoch
        </Typography.Text>
      </Card>
      <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools with their first registration in the 30 days ending at the displayed data time.">New pools · last 30 days</Tooltip>} value={data ? formatNumber(data.new_pools) : '—'} /></Card>
      <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools whose retirement took effect in the 30 days ending at the displayed data time; cancelled retirements are excluded.">Retired pools · last 30 days</Tooltip>} value={data ? formatNumber(data.retired_pools) : '—'} /></Card>
    </section>
  );
};

export default PoolHistory;
