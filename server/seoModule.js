import { readFile } from 'fs/promises';
import path from 'path';
import { discoveryPagePath, getDiscoverySeo } from '../src/utils/discovery.js';
import { readPoolDiscovery } from './poolModule.js';

const SITE_URL = 'https://adapools.xyz';
const SITEMAP_CACHE_MS = 15 * 60 * 1000;
const GUIDE_PAGES = [
  ['choose-cardano-stake-pool', 'How to Choose a Cardano Stake Pool', 'A practical guide to comparing Cardano stake pools by status, saturation, fees, pledge and block activity.'],
  ['cardano-pool-saturation', 'Cardano Pool Saturation Explained', 'Learn what Cardano stake pool saturation means, how it relates to rewards and why it should be read with other pool metrics.'],
  ['cardano-stake-pool-fees', 'Cardano Stake Pool Fees: Margin and Fixed Cost', 'Understand Cardano stake pool margin and fixed cost, and how both settings relate to pool size, block production and delegation.']
];

const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const trimDescription = (value, fallback) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.length > 160 ? `${text.slice(0, 157).trimEnd()}...` : text;
};

const asNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = (value) => new Intl.NumberFormat('en-US').format(asNumber(value));
const formatAda = (lovelace) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(asNumber(lovelace) / 1_000_000)} ADA`;
const formatPercent = (value) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(asNumber(value))}%`;

const shortPoolId = (poolId) => `${poolId.slice(0, 12)}…${poolId.slice(-6)}`;

const poolStatus = (pool) => {
  const retiringEpoch = Number(pool.retiring_epoch);
  if (!Number.isFinite(retiringEpoch)) return 'Active';
  return retiringEpoch <= Number(pool.current_epoch || 0) ? 'Retired' : 'Retiring';
};

const isoDate = (value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const metaTag = (attribute, key, content) => (
  `<meta ${attribute}="${key}" content="${escapeHtml(content)}">`
);

const replaceMeta = (html, attribute, key, content) => {
  const expression = new RegExp(`<meta\\s+${attribute}="${key}"[^>]*>`, 'i');
  const tag = metaTag(attribute, key, content);
  return expression.test(html) ? html.replace(expression, tag) : html.replace('</head>', `  ${tag}\n</head>`);
};

const renderHtml = (template, { title, description, path: pagePath, image = '/social-card.png', jsonLd, noIndex = false, bodyHtml = '' }) => {
  const canonical = new URL(pagePath, SITE_URL).toString();
  const imageUrl = new URL(image, SITE_URL).toString();
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);

  html = replaceMeta(html, 'name', 'description', description);
  html = replaceMeta(html, 'property', 'og:title', title);
  html = replaceMeta(html, 'property', 'og:description', description);
  html = replaceMeta(html, 'property', 'og:url', canonical);
  html = replaceMeta(html, 'property', 'og:image', imageUrl);
  html = replaceMeta(html, 'property', 'og:image:secure_url', imageUrl);
  html = replaceMeta(html, 'name', 'twitter:title', title);
  html = replaceMeta(html, 'name', 'twitter:description', description);
  html = replaceMeta(html, 'name', 'twitter:image', imageUrl);

  html = html.replace(/\s*<link\s+rel="canonical"[^>]*>/gi, '');
  html = html.replace('</head>', `  <link rel="canonical" href="${escapeHtml(canonical)}">\n</head>`);

  if (noIndex) {
    html = html.replace('</head>', '  <meta name="robots" content="noindex, follow">\n</head>');
  }
  if (jsonLd) {
    const json = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    html = html.replace('</head>', `  <script id="page-json-ld" type="application/ld+json">${json}</script>\n</head>`);
  }
  if (bodyHtml) html = html.replace('<div id="root"></div>', () => `<div id="root"></div>\n${bodyHtml}`);
  return html;
};

const poolSummaryData = (pool) => {
  const poolId = pool.bech32_pool_id;
  const label = pool.ticker || pool.name || poolId;
  return {
    poolId,
    ticker: pool.ticker || null,
    name: pool.name || null,
    description: pool.description || null,
    status: poolStatus(pool),
    active_stake_lovelace: pool.active_stake || pool.active_stake_lovelace || '0',
    delegators: asNumber(pool.delegators_numeric ?? pool.delegators),
    saturation_percent: asNumber(pool.pool_interest_numeric ?? pool.saturation_percent),
    total_blocks: asNumber(pool.blocks_numeric ?? pool.lifetime_blocks ?? pool.blocks),
    website: pool.website || pool.homepage || null,
    registered_on: isoDate(pool.registered_on),
    label
  };
};

const renderPoolSummary = (pool) => {
  const summary = poolSummaryData(pool);
  const snapshot = JSON.stringify(summary).replace(/</g, '\\u003c');
  return `<section class="pool-server-summary" data-pool-server-summary aria-labelledby="pool-server-summary-title">
  <div class="pool-server-summary-inner">
    <h1 id="pool-server-summary-title">${escapeHtml(summary.label)} Cardano Stake Pool</h1>
    <p>${escapeHtml(summary.description || `${summary.label} is an ${summary.status.toLowerCase()} Cardano stake pool.`)}</p>
    <dl class="pool-server-summary-metrics">
      <div><dt>Status</dt><dd>${escapeHtml(summary.status)}</dd></div>
      <div><dt>Active stake</dt><dd>${formatAda(summary.active_stake_lovelace)}</dd></div>
      <div><dt>Delegators</dt><dd>${formatNumber(summary.delegators)}</dd></div>
      <div><dt>Saturation</dt><dd>${formatPercent(summary.saturation_percent)}</dd></div>
      <div><dt>Total blocks</dt><dd>${formatNumber(summary.total_blocks)}</dd></div>
      ${summary.registered_on ? `<div><dt>Registered</dt><dd>${escapeHtml(summary.registered_on.slice(0, 10))}</dd></div>` : ''}
    </dl>
    ${summary.website ? `<p class="pool-server-summary-website">Operator website: ${escapeHtml(summary.website)}</p>` : ''}
    <p class="pool-server-summary-id">Pool ID: <code>${escapeHtml(summary.poolId)}</code></p>
  </div>
</section>
<script>window.__ADAPOOLS_POOL_SEO__=${snapshot};</script>`;
};

const poolPageData = (pool) => {
  const label = pool.ticker || pool.name || pool.bech32_pool_id;
  const title = `${label} (${shortPoolId(pool.bech32_pool_id)}) | Cardano Stake Pool | adapools.xyz`;
  const description = trimDescription(
    pool.description,
    `${label} is a Cardano stake pool. View stake, delegators, block history, costs and saturation on adapools.xyz.`
  );
  const poolId = pool.bech32_pool_id;
  return {
    title,
    description,
    path: `/pool/${encodeURIComponent(poolId)}`,
    image: pool.logo || '/social-card.png',
    bodyHtml: renderPoolSummary(pool),
    noIndex: !pool.ticker && !pool.name,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description,
      url: new URL(`/pool/${encodeURIComponent(poolId)}`, SITE_URL).toString(),
      about: {
        '@type': 'Thing',
        name: `${label} Cardano stake pool`
      }
    }
  };
};

const sitemapUrl = (loc, lastmod) => [
  '  <url>',
  `    <loc>${escapeHtml(loc)}</loc>`,
  lastmod ? `    <lastmod>${lastmod}</lastmod>` : null,
  '  </url>'
].filter(Boolean).join('\n');

const renderHubIntro = (heading, text, link) => `<section class="seo-hub-intro"><h1>${heading}</h1><p>${text}</p>${link ? `<a class="discovery-guide-link" href="${link.href}">${link.label}</a>` : ''}</section>`;
const renderGuidePreview = (heading, text) => `<article class="seo-hub-intro"><h1>${heading}</h1><p>${text}</p></article>`;

const renderDiscovery = (intro, result) => {
  const { pools, page, total, limit } = result;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const rows = pools.map((pool) => {
    const label = pool.ticker && pool.name && pool.ticker !== pool.name
      ? `${pool.ticker} · ${pool.name}`
      : pool.name || pool.ticker || pool.pool_id;
    return `<li><a href="/pool/${escapeHtml(encodeURIComponent(pool.pool_id))}">${escapeHtml(label)}</a> · ${formatAda(pool.active_stake_lovelace)}</li>`;
  }).join('\n');
  const data = JSON.stringify(result).replace(/</g, '\\u003c');
  return `<section class="pool-server-summary">
  <div class="pool-server-summary-inner">
    ${intro}
    ${rows ? `<ol start="${(page - 1) * limit + 1}">${rows}</ol>` : ''}
    ${totalPages > 1 ? `<nav class="discovery-server-pagination" aria-label="Pool results pages">
      ${page > 1 ? `<a href="${discoveryPagePath(page - 1)}">Previous page</a>` : ''}
      <span>Page ${page} of ${totalPages}</span>
      ${page < totalPages ? `<a href="${discoveryPagePath(page + 1)}">Next page</a>` : ''}
    </nav>` : ''}
  </div>
</section>
<script id="discovery-page-data" type="application/json">${data}</script>`;
};

export const registerSeoRoutes = async ({ app, collections, distDir }) => {
  const template = await readFile(path.join(distDir, 'index.html'), 'utf8');
  let sitemapCache = null;

  const sendPage = (res, data, status = 200) => {
    res.status(status).type('html').send(renderHtml(template, data));
  };

  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', async (req, res) => {
    try {
      const now = Date.now();
      if (!sitemapCache || now - sitemapCache.createdAt > SITEMAP_CACHE_MS) {
        const pools = await collections.poolCache.find(
          {
            bech32_pool_id: { $type: 'string' },
            blocks_numeric: { $gt: 0 },
            $or: [{ ticker: { $type: 'string' } }, { name: { $type: 'string' } }]
          },
          { projection: { _id: 0, bech32_pool_id: 1, synced_at: 1, updated_at: 1 } }
        ).sort({ bech32_pool_id: 1 }).toArray();

        const entries = [
          sitemapUrl(`${SITE_URL}/`),
          sitemapUrl(`${SITE_URL}/discover`),
          sitemapUrl(`${SITE_URL}/pools/retired`),
          sitemapUrl(`${SITE_URL}/guides`),
          ...GUIDE_PAGES.map(([slug]) => sitemapUrl(`${SITE_URL}/guides/${slug}`)),
          ...pools.map((pool) => sitemapUrl(
            `${SITE_URL}/pool/${encodeURIComponent(pool.bech32_pool_id)}`,
            isoDate(pool.synced_at || pool.updated_at)
          ))
        ];
        sitemapCache = {
          createdAt: now,
          xml: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`
        };
      }
      res.type('application/xml').send(sitemapCache.xml);
    } catch (error) {
      console.error('[adapools] Failed to build sitemap:', error);
      res.status(503).type('text/plain').send('Sitemap temporarily unavailable');
    }
  });

  app.get('/', (req, res) => {
    sendPage(res, {
      title: 'Cardano Stake Pool Explorer & Live Block Tracker | adapools.xyz',
      description: 'Explore Cardano stake pools in real time. Compare pool stake, saturation, fees, delegators and block history with a live Cardano block tracker.',
      path: '/',
      bodyHtml: renderHubIntro(
        'Cardano stake pool explorer',
        'Explore Cardano stake pools with live data for active stake, saturation, delegators, fees and block history. Follow the latest pool blocks and compare the metrics that matter when choosing a stake pool.',
        { href: '/discover', label: 'Compare Cardano stake pools' }
      ),
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'adapools.xyz',
        url: `${SITE_URL}/`,
        description: 'Explore Cardano stake pools, compare live pool metrics and follow the latest Cardano blocks.'
      }
    });
  });

  app.get('/discover', async (req, res) => {
    const seo = getDiscoverySeo(new URL(req.originalUrl, SITE_URL).searchParams);
    const notFound = () => sendPage(res, {
      ...seo, noIndex: true,
      bodyHtml: renderHubIntro('Pool list page not found', 'Browse the pool list from the first page.', {
        href: '/discover', label: 'Compare Cardano stake pools'
      })
    }, 404);
    const heading = seo.page > 1 && !seo.variant ? `Compare Cardano stake pools – page ${seo.page}` : 'Compare Cardano stake pools';
    const description = 'Compare Cardano stake pools using live active stake, saturation, margin, fixed cost, pledge, delegator count and block history. Filter by the criteria that fit your staking preferences.';
    const guide = { href: '/guides', label: 'New to pool metrics? Read the Cardano staking guides.' };

    if (seo.variant) return sendPage(res, { ...seo, bodyHtml: renderHubIntro(heading, description, guide) });
    if (!seo.page) return notFound();
    try {
      const result = await readPoolDiscovery(collections.poolCache, { page: seo.page });
      if (seo.page > 1 && result.pools.length === 0) return notFound();
      const intro = `<h1>${heading}</h1><p>${description}</p><p><a href="${guide.href}">${guide.label}</a></p>`;
      return sendPage(res, { ...seo, bodyHtml: renderDiscovery(intro, result) });
    } catch (error) {
      console.error('[adapools] Failed to render pool discovery:', error);
      res.status(503).type('text/plain').send('Page temporarily unavailable');
    }
  });

  app.get('/pools/retired', (req, res) => {
    sendPage(res, {
      title: 'Recently Retired Cardano Stake Pools & Retirement Data | adapools.xyz',
      description: 'Track recent Cardano stake pool retirement filings, effective epochs, remaining active stake and delegator balances.',
      path: '/pools/retired',
      bodyHtml: renderHubIntro(
        'Recently retired Cardano stake pools',
        'Track recent Cardano stake pool retirement filings, including the effective epoch, remaining active stake and delegator balances.'
      ),
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'Recently Retired Cardano Pools',
        url: `${SITE_URL}/pools/retired`,
        description: 'Recent Cardano stake pool retirement filings with effective epochs, remaining active stake and delegator balances.'
      }
    });
  });

  app.get('/guides', (req, res) => {
    sendPage(res, {
      title: 'Cardano Staking Guides & Pool Metrics Explained | adapools.xyz',
      description: 'Practical Cardano staking guides: compare stake pools, understand saturation, margins, fixed costs, pledge and block performance.',
      path: '/guides',
      bodyHtml: renderGuidePreview('Cardano staking guides', 'Practical explainers for comparing Cardano stake pools and understanding the pool metrics used in delegation.'),
      jsonLd: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Cardano staking guides', url: `${SITE_URL}/guides` }
    });
  });

  app.get('/guides/:guideSlug', (req, res, next) => {
    const guide = GUIDE_PAGES.find(([slug]) => slug === req.params.guideSlug);
    if (!guide) return next();
    const [slug, heading, description] = guide;
    sendPage(res, {
      title: `${heading} | adapools.xyz`,
      description,
      path: `/guides/${slug}`,
      bodyHtml: renderGuidePreview(heading, description),
      jsonLd: {
        '@context': 'https://schema.org', '@type': 'Article', headline: heading,
        description, mainEntityOfPage: `${SITE_URL}/guides/${slug}`,
        publisher: { '@type': 'Organization', name: 'adapools.xyz' }
      }
    });
  });

  app.get('/pool/:poolId/delegators', async (req, res) => {
    try {
      const pool = await collections.poolCache.findOne(
        { bech32_pool_id: req.params.poolId },
        { projection: { _id: 0, bech32_pool_id: 1, ticker: 1, name: 1, delegators: 1, delegators_numeric: 1 } }
      );
      if (!pool) {
        sendPage(res, {
          title: 'Pool not found | adapools.xyz',
          description: 'This Cardano stake pool could not be found.',
          path: req.path,
          noIndex: true
        }, 404);
        return;
      }

      const label = pool.ticker || pool.name || pool.bech32_pool_id;
      const count = asNumber(pool.delegators_numeric ?? pool.delegators);
      sendPage(res, {
        title: `${label} Delegators | Cardano Stake Pool | adapools.xyz`,
        description: `Explore ${label} Cardano stake pool delegators, delegated ADA, pool share and current delegation data on adapools.xyz.`,
        path: req.path,
        noIndex: !(pool.ticker || pool.name) || !(count > 0),
        bodyHtml: `<section class="pool-server-summary"><div class="pool-server-summary-inner"><h1>${escapeHtml(label)} Cardano stake pool delegators</h1><p>Explore delegators for ${escapeHtml(label)} and compare delegated stake, stake addresses and each delegator's share of the pool.${count > 0 ? ` The pool has ${formatNumber(count)} delegators in the cached pool metrics.` : ''}</p><p>The epoch snapshot shows stake active for the current epoch. Current delegations show valid delegations and balances at a verified block, including unspent ADA and unwithdrawn rewards.</p><p><a href="/pool/${encodeURIComponent(pool.bech32_pool_id)}">View ${escapeHtml(label)} pool details</a></p></div></section>`
      });
    } catch (error) {
      console.error('[adapools] Failed to render pool delegators SEO page:', error);
      res.status(503).type('text/plain').send('Page temporarily unavailable');
    }
  });

  app.get('/pool/:poolId', async (req, res) => {
    try {
      const pool = await collections.poolCache.findOne(
        { bech32_pool_id: req.params.poolId },
        {
          projection: {
            _id: 0, bech32_pool_id: 1, ticker: 1, name: 1, description: 1, logo: 1,
            active_stake: 1, active_stake_lovelace: 1, delegators: 1, delegators_numeric: 1,
            pool_interest_numeric: 1, saturation_percent: 1, blocks_numeric: 1,
            lifetime_blocks: 1, blocks: 1, retiring_epoch: 1, current_epoch: 1,
            website: 1, homepage: 1, registered_on: 1
          }
        }
      );
      if (!pool) {
        sendPage(res, {
          title: 'Pool not found | adapools.xyz',
          description: 'This Cardano stake pool could not be found.',
          path: req.path,
          noIndex: true
        }, 404);
        return;
      }
      sendPage(res, poolPageData(pool));
    } catch (error) {
      console.error('[adapools] Failed to render pool SEO page:', error);
      res.status(503).type('text/plain').send('Page temporarily unavailable');
    }
  });

  return (req, res) => {
    sendPage(res, {
      title: 'Page not found | adapools.xyz',
      description: 'This page could not be found.',
      path: req.path,
      noIndex: true
    }, 404);
  };
};
