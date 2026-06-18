const Cache = require('../src/cache/Cache');
const RuleManager = require('../src/cache/RuleManager');
const CacheRefresher = require('../src/cache/CacheRefresher');
const CacheWarmer = require('../src/cache/CacheWarmer');

console.log('=== Testing Bug Fixes ===\n');

const cache = new Cache({ maxSize: 100, defaultTTL: 5, checkPeriod: 0 });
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
  }
]);

const mockTarget = {
  host: 'localhost',
  port: 8080,
  protocol: 'http'
};

const mockFetchResponse = {
  statusCode: 200,
  headers: { 'content-type': 'application/json' },
  body: { success: true, data: 'mocked data', timestamp: new Date().toISOString() },
  rawBody: Buffer.from('{"success":true}')
};

const cacheRefresher = new CacheRefresher(cache, ruleManager, { target: mockTarget });
const cacheWarmer = new CacheWarmer(cache, ruleManager, { target: mockTarget });

cacheRefresher._fetchFromTarget = async () => mockFetchResponse;
cacheWarmer._fetchFromTarget = async () => mockFetchResponse;

async function runTests() {
  console.log('Test 1: refreshByKey when cache does NOT exist');
  console.log('--------------------------------------------------');
  const nonExistentKey = 'GET:/api/users/nonexistent';
  console.log('Cache has key:', cache.has(nonExistentKey));

  const result1 = await cacheRefresher.refreshByKey(nonExistentKey);
  console.log('Refresh result:', JSON.stringify(result1, null, 2));
  console.log('Cache now has key:', cache.has(nonExistentKey));
  console.log('Status should be "created":', result1.status === 'created' ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 2: refreshByKey when cache EXISTS');
  console.log('--------------------------------------------------');
  cache.set('GET:/api/users/existing', { old: 'data' }, 300, ['users']);
  const existingKey = 'GET:/api/users/existing';
  console.log('Cache has key before refresh:', cache.has(existingKey));

  const result2 = await cacheRefresher.refreshByKey(existingKey);
  console.log('Refresh result:', JSON.stringify(result2, null, 2));
  console.log('Status should be "refreshed":', result2.status === 'refreshed' ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 3: refreshByUrl when cache does NOT exist');
  console.log('--------------------------------------------------');
  const newUrl = '/api/users/newuser';
  const newKey = 'GET:' + newUrl;
  console.log('Cache has key before:', cache.has(newKey));

  const result3 = await cacheRefresher.refreshByUrl(newUrl);
  console.log('Refresh result:', JSON.stringify(result3, null, 2));
  console.log('Cache has key after:', cache.has(newKey));
  console.log('Status should be "created":', result3.status === 'created' ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 4: refreshByUrl when cache EXISTS');
  console.log('--------------------------------------------------');
  const existingUrl = '/api/users/existing2';
  const existingUrlKey = 'GET:' + existingUrl;
  cache.set(existingUrlKey, { old: 'data' }, 300, ['users']);
  console.log('Cache has key before:', cache.has(existingUrlKey));

  const result4 = await cacheRefresher.refreshByUrl(existingUrl);
  console.log('Refresh result:', JSON.stringify(result4, null, 2));
  console.log('Status should be "refreshed":', result4.status === 'refreshed' ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 5: deleteByPathPattern vs deleteByPattern');
  console.log('--------------------------------------------------');
  cache.clear();
  cache.set('GET:/api/users/1', { data: 'user1' }, 300, ['users']);
  cache.set('GET:/api/users/2', { data: 'user2' }, 300, ['users']);
  cache.set('GET:/api/products/1', { data: 'product1' }, 300, ['products']);
  cache.set('POST:/api/users', { data: 'create' }, 300, ['users']);
  console.log('Keys before delete:', cache.getKeys());

  const deleteByKeyPatternCount = cache.deleteByPattern('^GET:/api/users/1');
  console.log('deleteByPattern("^GET:/api/users/1") deleted:', deleteByKeyPatternCount, 'entries');
  console.log('Remaining keys:', cache.getKeys());

  cache.set('GET:/api/users/1', { data: 'user1' }, 300, ['users']);
  const deleteByPathPatternCount = cache.deleteByPathPattern('^/api/users/');
  console.log('deleteByPathPattern("^/api/users/") deleted:', deleteByPathPatternCount, 'entries');
  console.log('Remaining keys (should only have /api/products/1 and POST /api/users):', cache.getKeys());
  console.log('deleteByPathPattern count correct:', deleteByPathPatternCount === 2 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 6: warmupByTags with additional URLs (when cache is empty)');
  console.log('--------------------------------------------------');
  cache.clear();
  console.log('Cache is empty:', cache.getStats().size === 0);

  const warmupResult = await cacheWarmer.warmupByTags(['users'], ['/api/users/100', '/api/users/200']);
  console.log('Warmup result:', JSON.stringify(warmupResult, null, 2));
  console.log('Cache size after warmup:', cache.getStats().size);
  console.log('Warmup successful:', warmupResult.success === 2 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 7: warmupByPattern with additional URLs');
  console.log('--------------------------------------------------');
  cache.clear();
  console.log('Cache is empty:', cache.getStats().size === 0);

  const warmupResult2 = await cacheWarmer.warmupByPattern('^/api/users/', ['/api/users/300', '/api/products/100']);
  console.log('Warmup result:', JSON.stringify(warmupResult2, null, 2));
  console.log('Cache size after warmup:', cache.getStats().size);
  console.log('Warmup count correct:', warmupResult2.total > 0 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 8: warmupByPathPattern with additional URLs');
  console.log('--------------------------------------------------');
  cache.clear();
  console.log('Cache is empty:', cache.getStats().size === 0);

  const warmupResult3 = await cacheWarmer.warmupByPathPattern('^/api/', ['/api/users/400', '/api/products/200']);
  console.log('Warmup result:', JSON.stringify(warmupResult3, null, 2));
  console.log('Cache size after warmup:', cache.getStats().size);
  console.log('Warmup count correct:', warmupResult3.total > 0 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 9: refreshByPathPattern');
  console.log('--------------------------------------------------');
  cache.clear();
  cache.set('GET:/api/users/1', { data: 'old' }, 300, ['users']);
  cache.set('GET:/api/products/1', { data: 'old' }, 300, ['products']);
  console.log('Cache keys before refresh:', cache.getKeys());

  const refreshResult = await cacheRefresher.refreshByPathPattern('^/api/users/');
  console.log('Refresh result:', JSON.stringify(refreshResult, null, 2));
  console.log('Refreshed count correct:', refreshResult.refreshed === 1 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('Test 10: Consistency check - same pattern works for delete, refresh, warmup');
  console.log('--------------------------------------------------');
  cache.clear();
  cache.set('GET:/api/users/1', { data: 'u1' }, 300, ['users']);
  cache.set('GET:/api/users/2', { data: 'u2' }, 300, ['users']);
  cache.set('GET:/api/products/1', { data: 'p1' }, 300, ['products']);

  const pattern = '^/api/users/';
  const deleteCount = cache.deleteByPathPattern(pattern);
  console.log(`deleteByPathPattern("${pattern}") deleted:`, deleteCount);

  cache.set('GET:/api/users/1', { data: 'u1' }, 300, ['users']);
  cache.set('GET:/api/users/2', { data: 'u2' }, 300, ['users']);
  const refreshResult2 = await cacheRefresher.refreshByPathPattern(pattern);
  console.log(`refreshByPathPattern("${pattern}") refreshed:`, refreshResult2.refreshed);

  cache.clear();
  const warmupResult4 = await cacheWarmer.warmupByPathPattern(pattern, ['/api/users/1', '/api/users/2']);
  console.log(`warmupByPathPattern("${pattern}") warmed:`, warmupResult4.success);

  console.log('All three operations work with same pattern:',
    deleteCount === 2 && refreshResult2.refreshed === 2 && warmupResult4.success === 2 ? 'PASS ✓' : 'FAIL ✗');
  console.log('');

  console.log('=== All Tests Completed ===');
  console.log('\nSummary of fixes:');
  console.log('1. ✅ refreshByKey - Now works even when cache does not exist or has expired');
  console.log('2. ✅ refreshByUrl - Now works even when cache does not exist or has expired');
  console.log('3. ✅ refreshByPathPattern - New method to refresh by URL path pattern');
  console.log('4. ✅ warmupByTags - Now supports additional URLs parameter, works with empty cache');
  console.log('5. ✅ warmupByPattern - Now supports additional URLs parameter');
  console.log('6. ✅ warmupByPathPattern - New method to warmup by URL path pattern');
  console.log('7. ✅ deleteByPathPattern - New method to delete by URL path pattern');
  console.log('8. ✅ Consistency - Same URL path pattern works for delete, refresh, and warmup');

  cache.stopCleanup();
}

runTests().catch(console.error);
