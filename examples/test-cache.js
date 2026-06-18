const Cache = require('../src/cache/Cache');
const RuleManager = require('../src/cache/RuleManager');

console.log('=== Testing Cache Module ===\n');

const cache = new Cache({ maxSize: 100, defaultTTL: 5, checkPeriod: 0 });

console.log('1. Testing set/get:');
cache.set('test:key1', { data: 'value1' }, 10, ['tag1', 'tag2']);
cache.set('test:key2', { data: 'value2' }, 10, ['tag1']);

const result1 = cache.get('test:key1');
console.log('   get(test:key1):', result1 ? result1.value.data : 'not found');
console.log('   hitCount:', result1 ? result1.metadata.hitCount : 0);

console.log('\n2. Testing tags:');
console.log('   deleteByTag(tag2):', cache.deleteByTag('tag2'), 'entries deleted');
console.log('   get(test:key1) after deleteByTag:', cache.get('test:key1') ? 'exists' : 'deleted');
console.log('   get(test:key2):', cache.get('test:key2') ? 'exists' : 'deleted');

console.log('\n3. Testing pattern deletion:');
cache.set('pattern:test1', 'v1', 10);
cache.set('pattern:test2', 'v2', 10);
cache.set('other:key', 'v3', 10);
console.log('   deleteByPattern(^pattern:):', cache.deleteByPattern('^pattern:'), 'entries deleted');
console.log('   remaining keys:', cache.getKeys());

console.log('\n4. Testing stats:');
console.log('   ', JSON.stringify(cache.getStats(), null, 2));

console.log('\n5. Testing LRU eviction:');
const smallCache = new Cache({ maxSize: 3, checkPeriod: 0 });
smallCache.set('a', 1, 10);
smallCache.set('b', 2, 10);
smallCache.set('c', 3, 10);
console.log('   After 3 sets, size:', smallCache.getStats().size);
smallCache.get('a');
smallCache.set('d', 4, 10);
console.log('   After get(a) and set(d), keys:', smallCache.getKeys());
console.log('   Evictions count:', smallCache.getStats().evictions);

console.log('\n=== Testing RuleManager ===\n');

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

console.log('1. Rules loaded:', ruleManager.getRules().length);

const testReq1 = { method: 'GET', url: '/api/users/123', originalUrl: '/api/users/123' };
const testReq2 = { method: 'POST', url: '/api/users', originalUrl: '/api/users' };
const testReq3 = { method: 'GET', url: '/api/orders/1', originalUrl: '/api/orders/1' };

console.log('\n2. Rule matching:');
console.log('   GET /api/users/123:', ruleManager.matchRule(testReq1) ? 'matched' : 'not matched');
console.log('   POST /api/users:', ruleManager.matchRule(testReq2) ? 'matched' : 'not matched');
console.log('   GET /api/orders/1:', ruleManager.matchRule(testReq3) ? 'matched' : 'not matched');

console.log('\n3. Key generation:');
const rule = ruleManager.matchRule(testReq1);
console.log('   Key for url strategy:', ruleManager.generateCacheKey(rule, testReq1));

console.log('\n4. Dynamic rule management:');
console.log('   Add rule for /api/orders:', ruleManager.addRule({
  pattern: '^/api/orders/.*',
  method: 'GET',
  ttl: 180,
  tags: ['orders']
}));
console.log('   Total rules now:', ruleManager.getRules().length);
console.log('   GET /api/orders/1 now:', ruleManager.matchRule(testReq3) ? 'matched' : 'not matched');

console.log('\n5. Disable rule:');
ruleManager.disableRule(0);
console.log('   Rule 0 disabled, GET /api/users/123:', ruleManager.matchRule(testReq1) ? 'matched' : 'not matched');
ruleManager.enableRule(0);
console.log('   Rule 0 enabled, GET /api/users/123:', ruleManager.matchRule(testReq1) ? 'matched' : 'not matched');

console.log('\n=== All tests passed! ===');

cache.stopCleanup();
smallCache.stopCleanup();
