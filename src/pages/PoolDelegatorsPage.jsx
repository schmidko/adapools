import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Segmented, Table, Typography } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { api } from '../api/client.js';
import { compactPoolId, formatAda, formatPercent } from '../utils/format.js';
import Seo from '../components/Seo.jsx';

const PAGE_SIZE = 50;

const formatDate = (value) => value
  ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
  : '—';

const DelegatorsTable = ({ poolId, current }) => {
  const [data, setData] = useState({ delegators: [], total: 0, page: 1, limit: PAGE_SIZE });
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError(null);
    api.getPoolDelegators(poolId, { page, limit: PAGE_SIZE, current, signal: request.signal })
      .then((result) => { if (!request.signal.aborted) setData(result); })
      .catch((loadError) => { if (!request.signal.aborted) setError(loadError); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [poolId, current, page, retry]);

  const columns = [
    { title: '#', dataIndex: 'rank', width: 72 },
    {
      title: 'Stake address',
      dataIndex: 'stake_address',
      render: (address) => <span className="stake-address" title={address}>{compactPoolId(address)}</span>
    },
    {
      title: current ? 'Current balance' : 'Delegated stake',
      dataIndex: current ? 'balance_lovelace' : 'stake_lovelace',
      align: 'right',
      render: (stake) => formatAda(stake, current ? 6 : 2)
    },
    {
      title: 'Pool share',
      key: 'share',
      align: 'right',
      render: (_, row) => formatPercent(row.pool_share_percent)
    }
  ];
  if (!current) columns.push(
    {
      title: 'Active since epoch',
      dataIndex: 'active_since_epoch',
      align: 'right',
      render: (epoch) => epoch ?? '—'
    },
    {
      title: 'Last delegation',
      dataIndex: 'delegated_at',
      render: formatDate
    }
  );

  if (error) return (
    <Alert
      type="error"
      showIcon
      message={current ? 'Current delegators are temporarily unavailable' : 'Delegators could not be loaded'}
      action={<Button size="small" onClick={() => setRetry((value) => value + 1)}>Retry</Button>}
    />
  );

  return (
    <>
      {current && data.snapshot_block && (
        <Typography.Text type={data.status === 'stale' ? 'warning' : 'secondary'}>
          {data.status === 'stale' && 'Stale · '}
          Confirmed block {Number(data.snapshot_block).toLocaleString()} · {new Date(data.updated_at).toLocaleString()}
        </Typography.Text>
      )}
      <Table
        className="pool-delegators-table"
        columns={columns}
        dataSource={data.delegators}
        rowKey="stake_address"
        loading={loading}
        scroll={{ x: current ? 520 : 900 }}
        pagination={{
          current: data.page,
          pageSize: PAGE_SIZE,
          total: data.total,
          showSizeChanger: false,
          showTotal: (total) => `${total.toLocaleString()} delegators`,
          onChange: setPage
        }}
      />
    </>
  );
};

const PoolDelegatorsPage = () => {
  const { poolId } = useParams();
  const [search, setSearch] = useSearchParams();
  const current = search.get('view') === 'current';
  const changeView = (view) => setSearch((previous) => {
    const next = new URLSearchParams(previous);
    if (view === 'current') next.set('view', view);
    else next.delete('view');
    return next;
  });

  return (
    <section className="page-stack">
      <Seo
        title={`Delegators | ${compactPoolId(poolId)} | adapools.xyz`}
        description={`Delegators for Cardano stake pool ${poolId} in the active epoch and at the latest verified block.`}
        path={`/pool/${poolId}/delegators`}
        noIndex
      />
      <div className="delegators-page-heading">
        <div>
          <Link className="back-link" to={`/pool/${encodeURIComponent(poolId)}`}><ArrowLeftOutlined /> Pool details</Link>
          <Typography.Title level={2}>Pool delegators</Typography.Title>
          <Typography.Text type="secondary">
            {current ? 'Valid delegations ranked by unspent ADA and unwithdrawn rewards.' : 'Epoch snapshot ranked by delegated stake.'}
          </Typography.Text>
        </div>
      </div>
      <div>
        <Segmented
          aria-label="Delegator data source"
          value={current ? 'current' : 'epoch'}
          onChange={changeView}
          options={[
            { label: 'Epoch snapshot', value: 'epoch' },
            { label: 'Current delegations', value: 'current' }
          ]}
        />
      </div>
      <DelegatorsTable key={`${poolId}:${current}`} poolId={poolId} current={current} />
    </section>
  );
};

export default PoolDelegatorsPage;
