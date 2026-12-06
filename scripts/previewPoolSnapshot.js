import { createSnapshotPostgres, readLiveSnapshotPreview } from '../server/poolSnapshot.js';

const [versionId, ...poolIds] = process.argv.slice(2);
const connectionString = process.env.ADAPOOLS_POOL_SNAPSHOT_DATABASE_URL?.trim();
if (!connectionString || !versionId || !poolIds.length) {
  throw new Error('Set ADAPOOLS_POOL_SNAPSHOT_DATABASE_URL and pass a snapshot version and pool IDs');
}

const target = createSnapshotPostgres(connectionString);
try {
  for (const poolId of poolIds) {
    const balance = await readLiveSnapshotPreview(target, versionId, poolId);
    console.log(JSON.stringify({ poolId, balance }));
    if (!balance) process.exitCode = 1;
  }
} finally {
  await target.end();
}
