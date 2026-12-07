export const DISCOVERY_DEFAULTS = {
  page: '1', limit: '50', sortBy: 'active_stake', sortOrder: 'desc'
};

export const DISCOVERY_FILTERS = [
  'search', 'status', 'minStake', 'maxStake', 'minDelegators', 'maxDelegators',
  'minBlocks', 'maxBlocks', 'minMargin', 'maxMargin', 'minSaturation', 'maxSaturation',
  'minFixedCost', 'maxFixedCost', 'minPledge', 'maxPledge', 'registeredAfter', 'registeredBefore'
];

export const discoveryPagePath = (page) => page === 1 ? '/discover' : `/discover?page=${page}`;

export const getDiscoverySeo = (search) => {
  const rawPage = search.get('page') || DISCOVERY_DEFAULTS.page;
  const page = /^\d+$/.test(rawPage) && Number(rawPage) >= 1 && Number(rawPage) <= 500 ? Number(rawPage) : null;
  const variant = DISCOVERY_FILTERS.some((key) => search.getAll(key).some((value) => value && !(key === 'status' && value === 'all'))) ||
    ['limit', 'sortBy', 'sortOrder'].some((key) => search.getAll(key).some((value) => value && value !== DISCOVERY_DEFAULTS[key])) ||
    search.getAll('page').length > 1;
  const title = page > 1 && !variant
    ? `Compare Cardano Stake Pools – Page ${page} | adapools.xyz`
    : 'Compare Cardano Stake Pools: Fees, Saturation & Blocks | adapools.xyz';
  return {
    title,
    description: 'Find and compare Cardano stake pools by stake, saturation, margin, pledge, delegators, blocks and registration date.',
    page,
    path: discoveryPagePath(variant || !page ? 1 : page),
    variant,
    noIndex: variant || !page
  };
};
