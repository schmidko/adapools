import { useEffect, useState } from 'react';
import { Card, Segmented, Statistic, Tooltip, Typography } from 'antd';
import { formatNumber, formatPercent } from '../utils/format.js';
import { api } from '../api/client.js';

const PoolHistory = ({ metrics = {} }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [selectedEpoch, setSelectedEpoch] = useState(null);
  const [range, setRange] = useState(100);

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

  const allPoints = data?.history || [];
  const points = allPoints.slice(-range);
  const low = points.length ? Math.min(...points.map((point) => point.active_pools)) : 0;
  const high = points.length ? Math.max(...points.map((point) => point.active_pools)) : 1;
  const step = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(high - low, 1))) / 2);
  const min = Math.max(0, Math.floor((low - step) / step) * step);
  const max = Math.max(min + step, Math.ceil((high + step) / step) * step);
  const x = (index) => points.length > 1 ? 2 + index * 96 / (points.length - 1) : 50;
  const y = (point) => 46 - (point.active_pools - min) / (max - min) * 40;
  const coords = points.map((point, index) => `${x(index)},${y(point)}`).join(' ');
  const selectedIndex = points.findIndex((point) => point.epoch === selectedEpoch);
  const activeIndex = selectedIndex < 0 ? points.length - 1 : selectedIndex;
  const selected = points[activeIndex];
  const selectedAllIndex = selected ? allPoints.findIndex((point) => point.epoch === selected.epoch) : -1;
  const previous = selectedAllIndex > 0 ? allPoints[selectedAllIndex - 1] : null;
  const change = selected && previous ? selected.active_pools - previous.active_pools : null;
  const rangeChange = points.length > 1 ? points.at(-1).active_pools - points[0].active_pools : null;
  const rangePercent = rangeChange != null && points[0].active_pools > 0 ? rangeChange / points[0].active_pools * 100 : null;
  const signed = (value) => `${value > 0 ? '+' : ''}${formatNumber(value)}`;
  const asOf = data?.as_of ? new Date(data.as_of).toLocaleString() : null;

  return (
    <section className="pool-history-section" aria-label="Cardano pool history and monthly activity">
      <Card size="small" className="pool-history-chart">
        <div className="pool-history-heading">
          <div>
            <Typography.Text type="secondary">Active pools</Typography.Text>
            <div className="pool-history-current">{points.length ? formatNumber(points.at(-1).active_pools) : '—'}</div>
            {rangeChange != null && <span className="pool-history-change">{signed(rangeChange)} pools{rangePercent != null && ` (${rangePercent > 0 ? '+' : ''}${rangePercent.toFixed(1)}%)`} · {points.length} epochs</span>}
          </div>
          <Segmented size="small" aria-label="History range in epochs" value={range} onChange={(value) => { setRange(value); setSelectedEpoch(null); }} options={[25, 50, 100].map((value) => ({ label: String(value), value }))} />
        </div>
        {points.length > 0 ? <>
          <div className="pool-history-plot-row">
            <div className="pool-history-y-axis" aria-label="Chart scale"><span>{formatNumber(max)}</span><span>{formatNumber(min)}</span></div>
            <div className="pool-history-plot" onMouseLeave={() => setSelectedEpoch(null)}>
              <svg viewBox="0 0 100 50" preserveAspectRatio="none" role="group" aria-label={`Active pools from epoch ${points[0].epoch} to ${points.at(-1).epoch}; vertical scale ${formatNumber(min)} to ${formatNumber(max)}`}>
                <polygon points={`2,50 ${coords} 98,50`} fill="currentColor" fillOpacity="0.13" />
                <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                {selected && <circle cx={x(activeIndex)} cy={y(selected)} r="0.8" fill="currentColor" />}
                {points.map((point, index) => <rect key={point.epoch} x={index * 100 / points.length} y="0" width={100 / points.length} height="50" fill="transparent" tabIndex="0" role="button" aria-label={`Epoch ${point.epoch}: ${formatNumber(point.active_pools)} active pools`} onMouseEnter={() => setSelectedEpoch(point.epoch)} onFocus={() => setSelectedEpoch(point.epoch)} onClick={() => setSelectedEpoch(point.epoch)} />)}
              </svg>
              {selectedEpoch != null && selected && <div className="pool-history-tooltip" style={{ left: `${Math.min(83, Math.max(17, x(activeIndex)))}%` }} role="status">
                <strong>Epoch {selected.epoch}</strong><span>{formatNumber(selected.active_pools)} active pools</span><span>{change == null ? 'No previous epoch' : `${signed(change)} vs previous epoch`}</span>
              </div>}
            </div>
          </div>
          <div className="pool-history-axis"><span>Epoch {points[0].epoch}</span><span>Epoch {points.at(-1).epoch}</span></div>
        </> : <Typography.Text type="secondary">{error ? 'History temporarily unavailable' : 'Loading history…'}</Typography.Text>}
        <Typography.Text type={data?.stale || error ? 'warning' : 'secondary'} className="pool-history-note">
          {(data?.stale || (error && data)) && 'Cached · '}{asOf ? `As of ${asOf} · ` : ''}Not retired · active stake &gt; 0 ADA · hover for each epoch
        </Typography.Text>
      </Card>
      <div className="pool-history-kpis">
        <Card size="small" className="metric-card"><Statistic title="Latest block" value={metrics.latest_block_no == null ? '—' : formatNumber(metrics.latest_block_no)} /></Card>
        <Card size="small" className="metric-card"><Statistic title="Avg full 1h" value={metrics.avg_block_fullness_1h == null ? '—' : formatPercent(metrics.avg_block_fullness_1h)} /></Card>
        <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools with their first registration in the 30 days ending at the displayed data time.">New pools · last 30 days</Tooltip>} value={data ? formatNumber(data.new_pools) : '—'} /></Card>
        <Card size="small" className="metric-card"><Statistic title={<Tooltip title="Pools whose retirement took effect in the 30 days ending at the displayed data time; cancelled retirements are excluded.">Retired pools · last 30 days</Tooltip>} value={data ? formatNumber(data.retired_pools) : '—'} /></Card>
      </div>
    </section>
  );
};

export default PoolHistory;
