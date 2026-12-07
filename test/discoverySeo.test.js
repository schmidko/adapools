import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { registerPoolRoutes } from '../server/poolModule.js';
import { registerSeoRoutes } from '../server/seoModule.js';

test('links the full default pool sequence from server HTML and keeps discovery API data consistent', async () => {
  const distDir = await mkdtemp(path.join(tmpdir(), 'adapools-discovery-'));
  try {
    await writeFile(path.join(distDir, 'index.html'), '<html><head><title>AdaPools</title></head><body><div id="root"></div></body></html>');
    const docs = Array.from({ length: 101 }, (_, index) => ({
      bech32_pool_id: `pool1-${index + 1}`,
      name: index === 0 ? 'Pool $& <script>alert(1)</script>' : `Pool ${index + 1}`,
      active_stake_numeric: 101 - index
    }));
    let queries = 0;
    const poolCache = {
      countDocuments: async () => docs.length,
      find: () => {
        queries++;
        return { sort: (sort) => {
          assert.deepEqual(sort, { active_stake_numeric: -1, bech32_pool_id: 1 });
          return { skip: (offset) => ({ limit: (limit) => ({ toArray: async () => docs.slice(offset, offset + limit) }) }) };
        } };
      }
    };
    const routes = new Map();
    const app = { get: (name, handler) => routes.set(name, handler) };
    const collections = { poolCache };
    registerPoolRoutes({ app, collections });
    await registerSeoRoutes({ app, collections, distDir });

    const request = async (target) => {
      const url = new URL(target, 'https://adapools.xyz');
      const result = { status: 200 };
      const response = {
        status(code) { result.status = code; return this; },
        type() { return this; },
        send(body) { result.body = body; },
        json(body) { result.body = body; }
      };
      await routes.get(url.pathname)({ originalUrl: target, query: Object.fromEntries(url.searchParams) }, response);
      return result;
    };
    assert.match((await request('/')).body, /href="\/discover"/);
    const first = await request('/discover');
    assert.equal(first.status, 200);
    assert.match(first.body, /href="https:\/\/adapools\.xyz\/discover"/);
    assert.match(first.body, /href="\/discover\?page=2">Next page/);
    assert.match(first.body, /Pool \$&amp; &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.equal([...first.body.matchAll(/href="\/pool\//g)].length, 50);

    const second = await request('/discover?page=2');
    assert.equal(second.status, 200);
    assert.match(second.body, /href="https:\/\/adapools\.xyz\/discover\?page=2"/);
    assert.match(second.body, /href="\/discover">Previous page/);
    assert.match(second.body, /href="\/discover\?page=3">Next page/);
    assert.match(second.body, /href="\/pool\/pool1-51"/);
    assert.doesNotMatch(second.body, /href="\/pool\/pool1-1"/);
    const embedded = JSON.parse(second.body.match(/id="discovery-page-data" type="application\/json">([^]*?)<\/script>/)[1]);
    assert.deepEqual(embedded, (await request('/api/pools/discover?page=2')).body);

    const last = await request('/discover?page=3');
    assert.equal(last.status, 200);
    assert.match(last.body, /href="\/pool\/pool1-101"/);
    assert.doesNotMatch(last.body, /Next page/);
    const beforeVariant = queries;
    for (const target of ['/discover?search=alpha', '/discover?sortOrder=asc', '/discover?limit=100']) {
      const result = await request(target);
      assert.equal(result.status, 200);
      assert.match(result.body, /noindex, follow/);
      assert.doesNotMatch(result.body, /href="\/pool\//);
    }
    assert.equal(queries, beforeVariant);
    assert.equal((await request('/discover?page=bad')).status, 404);
    assert.equal((await request('/discover?page=4')).status, 404);
  } finally {
    await rm(distDir, { recursive: true, force: true });
  }
});
