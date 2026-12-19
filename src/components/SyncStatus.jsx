import { Alert } from 'antd';

const SyncStatus = ({ states = [], now = Date.now() }) => {
  const state = states.find((item) => item._id === 'blocks') || states.find((item) => item.last_postgres_seen_at);
  if (!state) return null;
  const blockTime = Date.parse(state.last_postgres_seen_at);
  const updatedAt = Date.parse(state.updated_at);
  const lag = Number.isFinite(blockTime)
    ? Math.max(0, Math.floor((now - blockTime) / 1000))
    : Number.isFinite(updatedAt) && Number.isFinite(Number(state.lag_seconds))
      ? Math.max(0, Math.floor(Number(state.lag_seconds) + (now - updatedAt) / 1000))
      : null;
  if (lag === null || lag < 300) return null;

  const hours = Math.floor(lag / 3600);
  const minutes = Math.floor((lag % 3600) / 60);
  const seconds = lag % 60;
  const duration = [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '', `${seconds}s`].filter(Boolean).join(' ');

  return (
    <Alert
      type="warning"
      showIcon
      message={`Data lag: ${duration}`}
      className="sync-alert"
    />
  );
};

export default SyncStatus;
