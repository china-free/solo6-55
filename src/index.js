const config = require('config');
const CacheService = require('./CacheService');

async function main() {
  const options = {
    server: config.get('server'),
    target: config.get('target'),
    cache: config.get('cache'),
    rules: config.get('rules'),
    warmup: config.get('warmup')
  };

  const service = new CacheService(options);

  try {
    await service.start();
    console.log('\nAvailable endpoints:');
    console.log('  GET  /_cache/stats           - Get cache statistics');
    console.log('  GET  /_cache/keys            - List cache keys');
    console.log('  GET  /_cache/entries         - List cache entries');
    console.log('  DEL  /_cache/clear           - Clear all cache');
    console.log('  DEL  /_cache/tag/:tag        - Delete by tag');
    console.log('  DEL  /_cache/pattern         - Delete by pattern');
    console.log('  GET  /_cache/rules           - List cache rules');
    console.log('  POST /_cache/warmup          - Trigger warmup');
    console.log('  POST /_cache/refresh/all     - Refresh all cache');
    console.log('  POST /_cache/refresh/tag/:t  - Refresh by tag');
  } catch (err) {
    console.error('Failed to start CacheService:', err);
    process.exit(1);
  }
}

main();
