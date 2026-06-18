const CacheService = require('../src/CacheService');

async function main() {
  const service = new CacheService({
    server: {
      port: 3000,
      host: '0.0.0.0'
    },
    target: {
      host: 'localhost',
      port: 8080,
      protocol: 'http'
    },
    cache: {
      maxSize: 1000,
      defaultTTL: 300,
      checkPeriod: 60
    },
    rules: [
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
    ],
    warmup: {
      enabled: false,
      urls: []
    }
  });

  await service.start();

  const cache = service.getCache();
  const ruleManager = service.getRuleManager();
  const warmer = service.getCacheWarmer();
  const refresher = service.getCacheRefresher();

  console.log('\n=== Cache Service Demo ===\n');

  console.log('1. Adding some data to cache manually...');
  cache.set('custom:key1', { foo: 'bar' }, 60, ['demo', 'custom']);
  cache.set('custom:key2', { hello: 'world' }, 120, ['demo']);
  console.log('   Added 2 entries with tags [demo, custom] and [demo]');

  console.log('\n2. Current cache stats:');
  console.log('   ', JSON.stringify(cache.getStats(), null, 2));

  console.log('\n3. Cache rules:');
  console.log('   ', JSON.stringify(ruleManager.getRules(), null, 2));

  console.log('\n4. Adding a custom rule dynamically...');
  ruleManager.addRule({
    pattern: '^/api/orders/.*',
    method: 'GET',
    ttl: 180,
    keyStrategy: 'url',
    tags: ['orders', 'api']
  });
  console.log('   Rules count:', ruleManager.getRules().length);

  console.log('\n5. Testing cache by tags...');
  const deleted = cache.deleteByTag('demo');
  console.log(`   Deleted ${deleted} entries with tag 'demo'`);

  console.log('\n6. Stats after deletion:');
  console.log('   ', JSON.stringify(cache.getStats(), null, 2));

  console.log('\n=== Service is running ===');
  console.log('   Proxy: http://localhost:3000');
  console.log('   Management API: http://localhost:3000/_cache');
  console.log('   Try:');
  console.log('     curl http://localhost:3000/api/users/list (first request = MISS)');
  console.log('     curl http://localhost:3000/api/users/list (second request = HIT)');
  console.log('     curl http://localhost:3000/_cache/stats');
  console.log('     curl http://localhost:3000/_cache/keys');
}

main().catch(console.error);
