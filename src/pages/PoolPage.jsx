import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AppstoreOutlined, BarsOutlined, TeamOutlined } from '@ant-design/icons';
import { Segmented, Select, Typography } from 'antd';
import { api } from '../api/client.js';
import MetricsBar from '../components/MetricsBar.jsx';
import PoolBlockTimeline from '../components/PoolBlockTimeline.jsx';
import PoolIdentity from '../components/PoolIdentity.jsx';
import Seo from '../components/Seo.jsx';
import PoolAdsBanner from '../components/PoolAdsBanner.jsx';
import { formatAda } from '../utils/format.js';

const BLOCK_VIEW_STORAGE_KEY = 'adapools-pool-block-view';

const getServerPoolSummary = (poolId) => {
  const summary = window.__ADAPOOLS_POOL_SEO__;
  return summary?.poolId === poolId ? summary : null;
};

const getInitialBlockView = () => {
  const stored = localStorage.getItem(BLOCK_VIEW_STORAGE_KEY);
  return stored === 'grid' || stored === 'history' ? stored : 'grid';
};

const PoolPage = () => {
  const { poolId } = useParams();
  const [metrics, setMetrics] = useState(null);
  const [cardanoMetrics, setCardanoMetrics] = useState({});
  const [recentBlocks, setRecentBlocks] = useState(null);
  const [blockView, setBlockView] = useState(getInitialBlockView);
  const [eventFilter, setEventFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [serverSummary] = useState(() => getServerPoolSummary(poolId));

  useEffect(() => {
    localStorage.setItem(BLOCK_VIEW_STORAGE_KEY, blockView);
  }, [blockView]);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const [metricsResult, blocksResult, cardanoMetricsResult] = await Promise.all([
          api.getPoolMetrics(poolId),
          api.getPoolRecentBlocks(poolId),
          api.getCardanoMetrics()
        ]);
        if (!mounted) return;
        setMetrics(metricsResult);
        setRecentBlocks(blocksResult);
        setCardanoMetrics(cardanoMetricsResult || {});
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    const timer = setInterval(load, 60000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [poolId]);

  const pool = { ...(serverSummary || {}), ...(recentBlocks?.pool || {}), ...(metrics || {}) };
  const poolDisplayName = pool.ticker || pool.name || poolId;
  const shortPoolId = `${poolId.slice(0, 12)}…${poolId.slice(-6)}`;
  const poolSeoTitle = `${poolDisplayName} (${shortPoolId}) | Cardano Stake Pool | adapools.xyz`;
  const poolSeoDescription = metrics
    ? `View ${poolDisplayName} Cardano stake pool details including active stake, delegators, blocks, fixed cost, margin and saturation.`
    : `View Cardano stake pool details for ${poolId} on adapools.xyz.`;
  const hasPoolData = Boolean(serverSummary || recentBlocks?.pool || metrics);
  const noIndex = hasPoolData && !pool.ticker && !pool.name;

  return (
    <section className="page-stack">
      <Seo
        title={poolSeoTitle}
        description={poolSeoDescription}
        path={`/pool/${poolId}`}
        image={pool.logo || '/icon-512.png'}
        noIndex={noIndex}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: poolSeoTitle,
          description: poolSeoDescription,
          url: `https://adapools.xyz/pool/${poolId}`,
          about: {
            '@type': 'Thing',
            name: `${poolDisplayName} Cardano stake pool`
          }
        }}
      />
      <PoolIdentity pool={pool} poolId={poolId} aside={<PoolAdsBanner />} />
      <MetricsBar metrics={metrics || {}} type="pool" epoch={cardanoMetrics} poolId={poolId} />
      {metrics?.previous_epoch_stake_lovelace != null && metrics?.active_stake_lovelace != null && metrics?.previous_epoch_delegators != null && (
        <div className="pool-epoch-comparison">
          <Typography.Title level={3}>Changes since epoch {metrics.previous_epoch}</Typography.Title>
          <Typography.Paragraph type="secondary">Comparing active stake and delegators in epoch {metrics.current_epoch} with the previous epoch snapshot.</Typography.Paragraph>
          <Typography.Text>Active stake: {(() => {
            const change = BigInt(metrics.active_stake_lovelace) - BigInt(metrics.previous_epoch_stake_lovelace);
            return `${change > 0n ? '+' : change < 0n ? '−' : ''}${formatAda((change < 0n ? -change : change).toString(), 0)}`;
          })()} · Delegators: {metrics.delegators - metrics.previous_epoch_delegators > 0 ? '+' : ''}{(metrics.delegators - metrics.previous_epoch_delegators).toLocaleString()}{metrics.previous_epoch_saturation_percent != null && metrics.saturation_percent != null && <> · Saturation: {metrics.saturation_percent - metrics.previous_epoch_saturation_percent > 0 ? '+' : ''}{(metrics.saturation_percent - metrics.previous_epoch_saturation_percent).toFixed(2)} percentage points</>}</Typography.Text>
        </div>
      )}
      <div className="block-view-section">
        <div className="section-toolbar">
          <Typography.Title level={3}>
            Pool activity
          </Typography.Title>
          <div className="section-toolbar-actions">
            <Link className="delegators-toolbar-link" to={`/pool/${encodeURIComponent(poolId)}/delegators`}>
              <TeamOutlined /> Pool delegators
            </Link>
            <Select
              value={eventFilter}
              onChange={setEventFilter}
              className="event-filter-select"
              aria-label="Filter events"
              options={[
                { label: 'All events', value: 'all' },
                { label: 'Only blocks', value: 'blocks' },
                { label: 'Ada events', value: 'ada' },
                { label: 'Delegation events', value: 'delegation' },
                { label: 'Pool lifecycle', value: 'lifecycle' }
              ]}
            />
            <Segmented
              value={blockView}
              onChange={setBlockView}
              options={[
                { label: 'Grid', value: 'grid', icon: <AppstoreOutlined /> },
                { label: 'Timeline', value: 'history', icon: <BarsOutlined /> }
              ]}
            />
          </div>
        </div>
        {blockView === 'grid' ? (
          <PoolBlockTimeline poolId={poolId} layout="grid" eventFilter={eventFilter} />
        ) : (
          <PoolBlockTimeline poolId={poolId} eventFilter={eventFilter} />
        )}
      </div>
    </section>
  );
};

export default PoolPage;
