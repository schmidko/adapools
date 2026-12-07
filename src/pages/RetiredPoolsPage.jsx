import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftOutlined, ClockCircleOutlined, GlobalOutlined } from '@ant-design/icons';
import { Alert, Avatar, Card, Empty, Spin, Table, Tag, Typography } from 'antd';
import { api } from '../api/client.js';
import Seo from '../components/Seo.jsx';
import { compactPoolId, formatAda, formatAgeAgo } from '../utils/format.js';

const PAGE_TITLE = 'Retired Cardano Stake Pools: Recent Retirement Filings | adapools.xyz';
const PAGE_DESCRIPTION = 'Explore recently retired Cardano stake pools, retirement certificates, effective epochs, current stake balances and delegator counts. Follow Cardano pool retirement activity and review the latest on-chain retirement data.';

const formatTimestamp = (value) => {
  if (!value) return 'Unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
};

const RetiredPoolsPage = () => {
  const [result, setResult] = useState({ retirements: [], stale: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    api.getRetiredPools()
      .then((nextResult) => {
        if (mounted) setResult(nextResult);
      })
      .catch(() => {
        if (mounted) setError('Recent retirement filings are temporarily unavailable.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const jsonLd = useMemo(() => ({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Recently Retired Cardano Pools',
    description: PAGE_DESCRIPTION,
    url: 'https://adapools.xyz/pools/retired',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: result.retirements?.length || 0,
      itemListElement: (result.retirements || []).map((pool, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `https://adapools.xyz/pool/${pool.pool_id}`,
        name: pool.ticker || pool.name || pool.pool_id
      }))
    }
  }), [result.retirements]);

  const columns = [
    {
      title: 'Pool',
      key: 'pool',
      width: 360,
      render: (_, pool) => {
        const label = pool.ticker || pool.name || compactPoolId(pool.pool_id);
        return (
          <div className="retired-pool-cell">
            <Avatar className="pool-fallback-avatar retired-pool-avatar" shape="square" size={44} src={pool.logo || undefined}>{label.slice(0, 2).toUpperCase()}</Avatar>
            <div className="retired-pool-identity">
              <Link to={`/pool/${encodeURIComponent(pool.pool_id)}`}>{label}</Link>
              <span title={pool.pool_id}>{pool.name || compactPoolId(pool.pool_id)}</span>
            </div>
          </div>
        );
      }
    },
    {
      title: 'Filed',
      key: 'filed',
      align: 'right',
      width: 190,
      render: (_, pool) => (
        <div className="retired-metric-cell">
          <strong>Epoch {pool.announced_epoch ?? '—'}</strong>
          <small title={formatTimestamp(pool.announced_time)}>{formatAgeAgo(pool.announced_time)}</small>
        </div>
      )
    },
    {
      title: 'Effective',
      key: 'effective',
      align: 'right',
      width: 150,
      render: (_, pool) => <strong>Epoch {pool.retiring_epoch ?? '—'}</strong>
    },
    {
      title: 'Current remaining balance',
      key: 'stake',
      align: 'right',
      width: 190,
      render: (_, pool) => (
        <div className="retired-metric-cell">
          <strong>{formatAda(pool.current_remaining_balance_lovelace, 0)}</strong>
          <small>{pool.current_remaining_delegators?.toLocaleString() || 0} delegators</small>
        </div>
      )
    },
    {
      title: '',
      key: 'website',
      align: 'right',
      width: 56,
      render: (_, pool) => pool.website && (
        <a className="retired-pool-website" href={pool.website} target="_blank" rel="noreferrer" aria-label={`Open ${pool.ticker || pool.name || 'pool'} website`}>
          <GlobalOutlined />
        </a>
      )
    }
  ];

  return (
    <div className="page-stack retired-pools-page">
      <Seo title={PAGE_TITLE} description={PAGE_DESCRIPTION} path="/pools/retired" jsonLd={jsonLd} />
      <div className="retired-pools-heading">
        <div>
          <Typography.Title level={1}>Recently retired pools</Typography.Title>
          <div className="retired-pools-summary">
            <Typography.Paragraph type="secondary">
              Explore recent Cardano stake pool retirement filings and see when each pool stops producing blocks. This list includes the retirement certificate filing epoch, effective retirement epoch, current remaining stake and the number of active delegators. Use these on-chain Cardano pool retirement details to follow changes across the stake pool network.
            </Typography.Paragraph>
          </div>
        </div>
        <Link className="back-link" to="/discover"><ArrowLeftOutlined /> Discover pools</Link>
      </div>

      {result.stale && <Alert showIcon type="warning" message="Showing recently cached retirement data." />}
      {error && <Alert showIcon type="error" message={error} />}
      {loading && <div className="retired-pools-loading"><Spin size="large" /></div>}

      {!loading && !error && (
        <Card
          className="retired-pools-card"
          title={<span className="retired-pools-card-title"><ClockCircleOutlined /> Recent retirement filings</span>}
          extra={(
            <div className="retired-pools-card-extra">
              <p className="retired-pools-update">
                {result.refresh_interval_hours && <span>Updates every {result.refresh_interval_hours} hours</span>}
                <span>
                  {result.last_refreshed_at
                    ? <>Last updated <time dateTime={result.last_refreshed_at}>{formatTimestamp(result.last_refreshed_at)}</time></>
                    : 'Last update unavailable'}
                </span>
              </p>
              <Tag>{result.retirements?.length || 0} pools</Tag>
            </div>
          )}
        >
          {result.retirements?.length ? (
            <Table
              className="retired-pools-table"
              columns={columns}
              dataSource={result.retirements}
              pagination={false}
              rowKey="pool_id"
              size="middle"
              tableLayout="fixed"
              scroll={{ x: 900 }}
            />
          ) : <Empty description="No recent retirement filings found." />}
        </Card>
      )}
    </div>
  );
};

export default RetiredPoolsPage;
