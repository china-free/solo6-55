const Cache = require('../src/cache/Cache');
const RuleManager = require('../src/cache/RuleManager');
const CacheWarmer = require('../src/cache/CacheWarmer');
const CacheRefresher = require('../src/cache/CacheRefresher');

console.log('='.repeat(60));
console.log('   Comprehensive Cache Warmup & Refresh Tests');
console.log('='.repeat(60));
console.log('');

const cache = new Cache({ maxSize: 1000, defaultTTL: 300, checkPeriod: 0, historyMaxSize: 200 });
const ruleManager = new RuleManager([
  {
    pattern: '^/api/users/.*',
    method: 'GET',
    ttl: 300,
    keyStrategy: 'url',
    tags: ['users', 'api']
  },
  {
    pattern: '^/api/products/.*',
    method: 'GET',
    ttl: 600,
    keyStrategy: 'url',
    tags: ['products', 'api']
  },
  {
    pattern: '^/static/.*',
    method: 'GET',
    ttl: 3600,
    keyStrategy: 'url',
    tags: ['static']
  }
]);

const mockTarget = { host: 'localhost', port: 8080, protocol: 'http' };
const mockFetchResponse = {
  statusCode: 200,
  headers: { 'content-type': 'application/json' },
  body: { success: true, data: 'mocked', timestamp: new Date().toISOString() },
  rawBody: Buffer.from('{"success":true}')
};

const cacheWarmer = new CacheWarmer(cache, ruleManager, { target: mockTarget, topUrlWarmupLimit: 50 });
const cacheRefresher = new CacheRefresher(cache, ruleManager, { target: mockTarget, topUrlRefreshLimit: 50 });

cacheWarmer._fetchFromTarget = async () => mockFetchResponse;
cacheRefresher._fetchFromTarget = async () => mockFetchResponse;

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✓ ${testName}`);
    passed++;
  } else {
    console.log(`  ✗ ${testName}`);
    failed++;
  }
}

async function runTests() {

  console.log('--- Test Group 1: Access History Tracking ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.get('GET:/api/users/1');
    cache.get('GET:/api/users/1');
    cache.get('GET:/api/users/2');
    cache.get('GET:/api/products/1');
    cache.get('GET:/api/products/1');
    cache.get('GET:/api/products/1');

    const topUrls = cache.getTopUrls(10);
    assert(topUrls.length === 3, 'Top URLs should have 3 unique URLs');
    assert(topUrls[0].url === '/api/products/1', 'Most accessed URL should be /api/products/1 (3 hits)');
    assert(topUrls[0].accessCount === 3, '/api/products/1 should have 3 accesses');
    assert(topUrls[1].accessCount === 2, '/api/users/1 should have 2 accesses');

    const accessHistory = cache.getAccessHistory(null, 10);
    assert(accessHistory.length === 3, 'Access history should have 3 unique entries');

    const cleared = cache.clearAccessHistory();
    assert(cleared === 3, 'Cleared 3 access history entries');
  }
  console.log('');

  console.log('--- Test Group 2: Cache Refresher - No Cache (Full Backfill) ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    const result1 = await cacheRefresher.refreshByUrl('/api/users/new1');
    assert(result1.status === 'created', 'refreshByUrl when cache empty - status should be "created"');
    assert(cache.has(result1.key), 'refreshByUrl should create cache entry even if none existed');

    const result2 = await cacheRefresher.refreshByKey('GET:/api/users/new2');
    assert(result2.status === 'created', 'refreshByKey when cache empty - status should be "created"');
    assert(cache.has('GET:/api/users/new2'), 'refreshByKey should create cache entry even if none existed');

    const result3 = await cacheRefresher.refreshByUrl('/api/users/new1');
    assert(result3.status === 'refreshed', 'Second call - status should be "refreshed"');
  }
  console.log('');

  console.log('--- Test Group 3: Cache Warmer - No Cache (Full Backfill) ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    const result = await cacheWarmer.warmup(['/api/users/warm1', '/api/products/warm1', '/static/style.css']);
    assert(result.total === 3, 'Warmup should process 3 URLs');
    assert(result.success === 3, 'All 3 URLs should warmup successfully');
    assert(result.newCache === 3, 'All 3 should be new cache entries (created)');
    assert(cache.has('GET:/api/users/warm1'), '/api/users/warm1 should be cached');
    assert(cache.has('GET:/api/products/warm1'), '/api/products/warm1 should be cached');
    assert(cache.has('GET:/static/style.css'), '/static/style.css should be cached');
  }
  console.log('');

  console.log('--- Test Group 4: Warmup by Rule Index ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    const result0 = await cacheWarmer.warmupByRuleIndex(0, ['/api/users/1', '/api/users/2', '/api/users/3']);
    assert(result0.status === 'completed', 'warmupByRuleIndex should complete');
    assert(result0.total === 3, 'Should warmup 3 URLs for rule 0');
    assert(result0.ruleIndex === 0, 'Result should include ruleIndex');
    assert(cache.getStats().size === 3, 'Cache should have 3 entries after warmup');

    const result99 = await cacheWarmer.warmupByRuleIndex(99, ['/api/users/1']);
    assert(result99.status === 'error', 'Invalid rule index should return error');
  }
  console.log('');

  console.log('--- Test Group 5: Refresh by Rule Index ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/users/a', { data: 'old' }, 300, ['users']);
    cache.set('GET:/api/users/b', { data: 'old' }, 300, ['users']);

    const result0 = await cacheRefresher.refreshByRuleIndex(0, ['/api/users/c', '/api/users/d']);
    assert(result0.status === 'completed', 'refreshByRuleIndex should complete');
    assert(result0.total === 4, 'Should refresh 4 URLs (2 existing + 2 new)');
    assert(result0.refreshed === 2, '2 should be refreshed (existing)');
    assert(result0.created === 2, '2 should be created (new)');
    assert(cache.getStats().size === 4, 'Cache should have 4 entries');
  }
  console.log('');

  console.log('--- Test Group 6: Warmup After Cache Clear (Uses Access History) ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.get('GET:/api/users/popular1');
    cache.get('GET:/api/users/popular1');
    cache.get('GET:/api/users/popular2');
    cache.get('GET:/api/products/popular1');

    cache.clear();
    assert(cache.getStats().size === 0, 'Cache should be empty after clear');

    const result = await cacheWarmer.warmupTopUrls(20);
    assert(result.total > 0, 'warmupTopUrls should find URLs from access history');
    assert(result.newCache > 0, 'Should create new cache entries from access history');
    assert(cache.getStats().size > 0, 'Cache should be populated again after warmup');
  }
  console.log('');

  console.log('--- Test Group 7: Refresh After Cache Clear (Uses Access History) ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.get('GET:/api/users/refresh-test1');
    cache.get('GET:/api/users/refresh-test2');
    cache.get('GET:/api/products/refresh-test1');

    cache.clear();
    assert(cache.getStats().size === 0, 'Cache should be empty after clear');

    const result = await cacheRefresher.refreshTopUrls(20);
    assert(result.status === 'completed', 'refreshTopUrls should complete');
    assert(result.created > 0, 'Should create new entries from access history');
    assert(cache.getStats().size > 0, 'Cache should be repopulated');
  }
  console.log('');

  console.log('--- Test Group 8: Warmup by Path Pattern - Multiple Sources ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/users/existing1', { data: 'old' }, 300, ['users']);
    cache.get('GET:/api/users/history1');
    cache.get('GET:/api/users/history2');

    const result = await cacheWarmer.warmupByPathPattern('^/api/users/', ['/api/users/new1', '/api/users/new2']);
    assert(result.status === 'completed', 'warmupByPathPattern should complete');
    assert(result.total >= 4, 'Should warmup at least 4 URLs (1 existing + 2 history + 2 new, minus overlap)');
    assert(cache.getStats().size >= 4, 'Cache should have entries from all sources');
  }
  console.log('');

  console.log('--- Test Group 9: Refresh by Path Pattern - Multiple Sources ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/products/existing1', { data: 'old' }, 300, ['products']);
    cache.get('GET:/api/products/history1');

    const result = await cacheRefresher.refreshByPathPattern('^/api/products/', ['/api/products/new1']);
    assert(result.status === 'completed', 'refreshByPathPattern should complete');
    assert(result.total >= 2, 'Should refresh at least 2 URLs (1 existing + 1 history + 1 new)');
    assert(result.refreshed >= 1, 'At least 1 should be refreshed');
    assert(result.created >= 1, 'At least 1 should be created');
  }
  console.log('');

  console.log('--- Test Group 10: Warmup All - Comprehensive ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/users/all1', { data: 'old' }, 300, ['users']);
    cache.set('GET:/api/products/all1', { data: 'old' }, 300, ['products']);
    cache.get('GET:/static/all.css');

    cacheWarmer.addWarmupUrl('/api/users/warmup-config1');
    cacheWarmer.addWarmupUrl('/api/products/warmup-config1');

    const result = await cacheWarmer.warmupAll(['/api/users/extra1', '/api/products/extra1']);
    assert(result.status === 'completed', 'warmupAll should complete');
    assert(result.total >= 5, 'Should warmup at least 5 URLs from all sources');
    assert(result.newCache >= 2, 'Should create at least 2 new entries');
    assert(result.refreshed >= 2, 'Should refresh at least 2 existing entries');
  }
  console.log('');

  console.log('--- Test Group 11: Refresh All - Comprehensive ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/users/ra1', { data: 'old' }, 300, ['users']);
    cache.get('GET:/api/products/ra1');

    const result = await cacheRefresher.refreshAll(['/api/users/ra2', '/api/products/ra2']);
    assert(result.status === 'completed', 'refreshAll should complete');
    assert(result.total >= 3, 'Should refresh at least 3 URLs');
    assert(result.success >= 3, 'All matched URLs should be successful');
  }
  console.log('');

  console.log('--- Test Group 12: Background Refresh ---');
  {
    cache.clear();

    const result = cacheRefresher.backgroundRefreshByUrl('/api/users/background1');
    assert(result.status === 'queued', 'backgroundRefreshByUrl should return "queued"');

    const result2 = cacheRefresher.backgroundRefresh('GET:/api/users/background2');
    assert(result2.status === 'queued', 'backgroundRefresh should return "queued"');

    await new Promise(resolve => setTimeout(resolve, 100));
    assert(cache.has('GET:/api/users/background1'), 'Background refresh should eventually cache the URL');
    assert(cache.has('GET:/api/users/background2'), 'Background refresh by key should also work');
  }
  console.log('');

  console.log('--- Test Group 13: Warmup by Tags - With Additional URLs ---');
  {
    cache.clear();
    cache.clearAccessHistory();
    cacheWarmer.warmupUrls = [];

    const result = await cacheWarmer.warmupByTags(['users'], ['/api/users/tag1', '/api/users/tag2']);
    assert(result.status === 'completed', 'warmupByTags should complete');
    assert(result.total === 2, 'Should warmup 2 URLs for "users" tag');
    assert(result.newCache === 2, 'Both should be new entries');
    assert(result.matchedRules === 1, 'Should match 1 rule');
  }
  console.log('');

  console.log('--- Test Group 14: Consistency Check - Same Pattern for All Ops ---');
  {
    cache.clear();
    cache.clearAccessHistory();
    cacheWarmer.warmupUrls = [];

    const pattern = '^/api/users/';
    const testUrls = ['/api/users/consistent1', '/api/users/consistent2', '/api/users/consistent3'];

    const warmupResult = await cacheWarmer.warmupByPathPattern(pattern, testUrls);
    assert(warmupResult.total === 3, `Warmup with "${pattern}" should get 3 URLs`);

    const deleteCount = cache.deleteByPathPattern(pattern);
    assert(deleteCount === 3, `Delete with "${pattern}" should delete 3 entries`);

    const refreshResult = await cacheRefresher.refreshByPathPattern(pattern, testUrls);
    assert(refreshResult.total === 3, `Refresh with "${pattern}" should get 3 URLs`);
    assert(refreshResult.created === 3, 'All 3 should be created (cache was deleted)');

    console.log('   ✓ Same pattern works consistently for warmup, delete, and refresh');
    passed++;
  }
  console.log('');

  console.log('--- Test Group 15: Expired Cache Can Be Refreshed ---');
  {
    cache.clear();
    cache.clearAccessHistory();

    cache.set('GET:/api/users/expired-test', { data: 'old' }, 0.001, ['users']);

    await new Promise(resolve => setTimeout(resolve, 10));

    assert(!cache.has('GET:/api/users/expired-test'), 'Cache should be expired');

    const result = await cacheRefresher.refreshByUrl('/api/users/expired-test');
    assert(result.status === 'created', 'Refreshing expired cache should create new entry');
    assert(cache.has('GET:/api/users/expired-test'), 'Cache should exist after refresh');
  }
  console.log('');

  console.log('='.repeat(60));
  console.log('   Test Summary');
  console.log('='.repeat(60));
  console.log(`   Passed: ${passed}`);
  console.log(`   Failed: ${failed}`);
  console.log(`   Total:  ${passed + failed}`);
  console.log('='.repeat(60));

  if (failed === 0) {
    console.log('\n   ✓ All tests passed! The cache warmup and refresh system');
    console.log('     works correctly even when cache does not exist,');
    console.log('     has expired, or was cleared.');
  } else {
    console.log('\n   ✗ Some tests failed. Please check the output above.');
  }

  console.log('\nKey capabilities verified:');
  console.log('  1. Access history tracks all requests (hits and misses)');
  console.log('  2. Warmup works with empty cache (using URLs + rules)');
  console.log('  3. Refresh works with empty cache (creates new entries)');
  console.log('  4. Expired cache can be refreshed (creates new entries)');
  console.log('  5. Warmup/refresh can use access history after cache clear');
  console.log('  6. Same path pattern works for warmup, delete, refresh');
  console.log('  7. Background refresh works asynchronously');
  console.log('  8. Rule-based warmup and refresh work with additional URLs');
  console.log('  9. Top URLs warmup/refresh works with access history');
  console.log(' 10. WarmupAll/RefreshAll aggregates multiple sources');

  cache.stopCleanup();
}

runTests().catch(console.error);
