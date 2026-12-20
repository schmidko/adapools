import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { existsSync } from 'fs';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import { createMongo } from './mongo.js';
import { createPostgres, getConnectionString } from './postgres.js';
import {
  createCurrentDelegatorsReader, createPoolBalanceReader, createSnapshotPostgres, isPoolSnapshotVersion, readCachedPoolBalance
} from './poolSnapshot.js';
import { registerBlockRoutes } from './blockModule.js';
import { registerMetricsRoutes } from './metricsModule.js';
import { registerPoolRoutes } from './poolModule.js';
import { registerPoolAdRoutes } from './poolAdsModule.js';
import { registerSeoRoutes } from './seoModule.js';
import { registerPoolHistoryRoutes } from './poolHistoryModule.js';
import { attachBlockWebSocket } from './websocketModule.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../config/.env') });

const app = express();
const port = parseInt(process.env.PORT || '5056');
const corsOrigin = process.env.CORS_ORIGIN || true;

app.use(cors({ origin: corsOrigin }));
app.use(express.json());
app.use((req, res, next) => {
  if (String(req.hostname || '').toLowerCase() === 'www.adapools.xyz') {
    return res.redirect(301, `https://adapools.xyz${req.originalUrl}`);
  }
  return next();
});

const mongo = await createMongo();
const postgres = createPostgres();
const snapshotVersion = process.env.ADAPOOLS_POOL_SNAPSHOT_VERSION_ID?.trim().toLowerCase();
const snapshotUrl = process.env.ADAPOOLS_POOL_SNAPSHOT_DATABASE_URL?.trim();
const chainUrl = getConnectionString();
const poolHistoryDb = chainUrl ? createSnapshotPostgres(chainUrl, { statementTimeout: 10000 }) : null;
const snapshotMaxAgeMs = Number(process.env.ADAPOOLS_POOL_SNAPSHOT_MAX_AGE_MS);
const rewardMaxAgeMs = Number(process.env.ADAPOOLS_POOL_SNAPSHOT_REWARD_MAX_AGE_MS || snapshotMaxAgeMs);
const snapshotPool = isPoolSnapshotVersion(snapshotVersion) && snapshotUrl && chainUrl && snapshotUrl !== chainUrl &&
  [snapshotMaxAgeMs, rewardMaxAgeMs].every((age) => Number.isSafeInteger(age) && age > 0)
  ? createSnapshotPostgres(snapshotUrl)
  : null;
if (snapshotVersion && !snapshotPool) {
  console.warn('[adapools] Snapshot balances require a version UUID, separate database connections and positive age limits');
}
const snapshotChain = snapshotPool ? createSnapshotPostgres(chainUrl) : null;
const readPoolBalance = snapshotPool
  ? createPoolBalanceReader({
    target: snapshotPool, chain: snapshotChain, poolMetrics: mongo.collections.poolMetrics,
    versionId: snapshotVersion, maxAgeMs: snapshotMaxAgeMs, rewardMaxAgeMs
  })
  : snapshotVersion ? (_poolId, cached) => readCachedPoolBalance(snapshotVersion, cached) : undefined;
const delegatorsPool = snapshotPool ? createSnapshotPostgres(snapshotUrl, { statementTimeout: 3500 }) : null;
const readCurrentDelegators = delegatorsPool ? createCurrentDelegatorsReader({
  target: delegatorsPool, chain: snapshotChain, versionId: snapshotVersion,
  maxAgeMs: snapshotMaxAgeMs, rewardMaxAgeMs
}) : undefined;

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'adapools', mongo: true });
});

registerBlockRoutes({ app, collections: mongo.collections });
registerMetricsRoutes({ app, collections: mongo.collections, readPoolBalance });
if (poolHistoryDb) registerPoolHistoryRoutes({ app, postgres: poolHistoryDb });
registerPoolRoutes({ app, collections: mongo.collections, postgres, readCurrentDelegators });
registerPoolAdRoutes({ app, collections: mongo.collections, postgres });

const distDir = path.resolve(__dirname, '../dist');
if (existsSync(distDir)) {
  const sendNotFoundPage = await registerSeoRoutes({ app, collections: mongo.collections, distDir });
  app.use(express.static(distDir));
  app.get(/^\/(?!api\/).*/, (req, res) => {
    sendNotFoundPage(req, res);
  });
}

const server = http.createServer(app);
const closeWebSocket = attachBlockWebSocket({ server, collections: mongo.collections });

server.listen(port, () => {
  console.log(`[adapools] API and WebSocket listening on ${port}`);
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await closeWebSocket();
  await mongo.client.close().catch(() => {});
  await postgres.close().catch(() => {});
  await snapshotPool?.end().catch(() => {});
  await delegatorsPool?.end().catch(() => {});
  await poolHistoryDb?.end().catch(() => {});
  await snapshotChain?.end().catch(() => {});
  server.close(() => process.exit(0));
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
