import { LinkOutlined } from '@ant-design/icons';
import { Card, Progress, Statistic, Tooltip, Typography } from 'antd';
import { Link } from 'react-router-dom';
import {formatAda, formatNumber, formatPercent} from '../utils/format.js';

const EpochProgressCard = ({epoch = {}}) => {
  const epochNo = epoch.current_epoch;
  const percent = Math.min(Math.max(Number(epoch.epoch_progress_percent || 0), 0), 100);

  return (
    <Card className="metric-card metric-card-wide metric-card-epoch" size="small">
      <div className="epoch-card-header">
        <Typography.Text type="secondary" className="epoch-card-label">Epoch</Typography.Text>
        <Statistic value={epochNo ?? '-'} className="epoch-card-value" />
      </div>
      <Progress percent={percent} size="small" status="active" />
    </Card>
  );
};

const MetricsBar = ({metrics = {}, type = 'cardano', epoch, poolId}) => {
  const epochMetrics = type === 'pool' ? epoch : metrics;
  const updatedAt = Date.parse(metrics.updated_at);
  const staleMetrics = !Number.isFinite(updatedAt) || Date.now() - updatedAt > 24 * 60 * 60 * 1000;
  const balanceUpdatedAt = Date.parse(metrics.current_balance_updated_at);
  const balanceDate = Number.isFinite(balanceUpdatedAt) ? new Date(balanceUpdatedAt).toLocaleString() : null;
  const balanceStatus = metrics.current_balance_status;
  const balanceNotice = balanceStatus === 'stale'
    ? `Stale · Last verified data from ${balanceDate}`
    : balanceStatus === 'unavailable' ? 'Awaiting a verified balance' : null;
  const balanceDescription = balanceStatus
    ? 'Unspent ADA and unwithdrawn staking rewards for registered stake addresses with a current delegation to this pool.'
    : 'Confirmed unspent ADA and unwithdrawn staking rewards for addresses currently delegated to this pool.';
  const {current_balance_utxo_lovelace: balanceUtxo, current_balance_rewards_lovelace: balanceRewards} = metrics;
  const balanceBreakdown = balanceStatus !== 'unavailable' && balanceUtxo != null && balanceRewards != null && (
    <dl className="metric-balance-breakdown">
      <div>
        <dt>Unspent ADA (UTXO)</dt>
        <dd>{formatAda(balanceUtxo, 6)}</dd>
      </div>
      <div>
        <dt>Unwithdrawn rewards</dt>
        <dd>{formatAda(balanceRewards, 6)}</dd>
      </div>
    </dl>
  );

  const items = type === 'pool'
    ? [
      {label: 'Saturation', value: formatPercent(metrics.saturation_percent), variant: 'compact'},
      {label: 'Fixed cost', value: formatAda(metrics.fixed_cost_lovelace, 0), variant: 'compact'},
      {label: 'Margin', value: formatPercent(metrics.margin_percent), variant: 'compact'}
    ]
    : [
      {label: 'Latest block', value: formatNumber(metrics.latest_block_no)},
      {label: 'Active pools', value: formatNumber(metrics.active_pools)},
      {label: 'Avg full 1h', value: formatPercent(metrics.avg_block_fullness_1h)}
    ];

  const currentPoolItems = [
    {label: 'Total blocks', value: formatNumber(metrics.total_blocks ?? metrics.lifetime_blocks), variant: 'compact'},
    {label: 'Epoch blocks', value: formatNumber(metrics.blocks_epoch), variant: 'compact'},
      {
        label: 'Delegators',
        value: formatNumber(metrics.delegators),
        variant: 'compact',
        href: poolId ? `/pool/${encodeURIComponent(poolId)}/delegators` : null
      },
    {
      label: 'Current balance',
      value: balanceStatus === 'unavailable' ? '—' : formatAda(metrics.current_balance_lovelace, 0),
      description: `${balanceDescription} ${balanceDate ? `Data as of ${balanceDate}.` : 'Update time unavailable.'}`,
      details: balanceBreakdown,
      notice: balanceNotice
    },
    {
      label: 'Current stake',
      value: formatAda(metrics.current_stake_lovelace ?? metrics.active_stake_lovelace, 0),
      description: 'The latest active stake snapshot. Newly delegated ADA becomes active after Cardano’s stake activation delay.'
    }
  ];

  const renderItem = ({ label, value, variant, href, description, details, notice }) => {
    const slotClassName = `metric-card-slot${variant ? ` metric-card-${variant}` : ''}`;
    const title = description ? <Tooltip title={description}>{label}</Tooltip> : label;
    const card = (
      <Card className={`metric-card${variant ? ` metric-card-${variant}` : ''}`} size="small">
        <Statistic
          title={href ? <>{title} <LinkOutlined className="metric-card-link-icon" /></> : title}
          value={value || '-'}
        />
        {details}
        {notice && <Typography.Text type="warning">{notice}</Typography.Text>}
      </Card>
    );
    return href
      ? <Link key={label} className={`metric-card-link ${slotClassName}`} to={href}>{card}</Link>
      : <span key={label} className={slotClassName}>{card}</span>;
  };

  return (
    type === 'pool' ? (
      <div className="pool-metrics">
        {staleMetrics && <Typography.Text type="warning">Pool metrics may be outdated{Number.isFinite(updatedAt) ? ` (last updated ${new Date(updatedAt).toLocaleString()})` : ''}.</Typography.Text>}
        <div className="metrics-grid metrics-grid-pool metrics-grid-pool-primary">
          <EpochProgressCard epoch={epochMetrics} />
          {items.map(renderItem)}
        </div>
        <div className="metrics-grid metrics-grid-pool-current">
          {currentPoolItems.map(renderItem)}
        </div>
      </div>
    ) : (
      <div className="metrics-grid">
        <EpochProgressCard epoch={epochMetrics} />
        {items.map(renderItem)}
      </div>
    )
  );
};

export default MetricsBar;
