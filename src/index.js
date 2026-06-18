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
    console.log('  GET  /_cache/stats                 - Get cache statistics');
    console.log('  GET  /_cache/keys                  - List cache keys');
    console.log('  GET  /_cache/entries               - List cache entries');
    console.log('  DEL  /_cache/clear                 - Clear all cache');
    console.log('  DEL  /_cache/key/:key              - Delete by key');
    console.log('  DEL  /_cache/tag/:tag              - Delete by tag');
    console.log('  DEL  /_cache/pattern               - Delete by key pattern');
    console.log('  DEL  /_cache/path-pattern          - Delete by URL path pattern');
    console.log('  GET  /_cache/rules                 - List cache rules');
    console.log('  POST /_cache/warmup                - Trigger warmup');
    console.log('  POST /_cache/warmup/tags           - Warmup by tags (with optional urls)');
    console.log('  POST /_cache/warmup/pattern        - Warmup by pattern');
    console.log('  POST /_cache/warmup/path-pattern   - Warmup by URL path pattern');
    console.log('  POST /_cache/refresh/key/:key      - Refresh by key (works even if cache expired)');
    console.log('  POST /_cache/refresh/url           - Refresh by URL (works even if cache expired)');
    console.log('  POST /_cache/refresh/all           - Refresh all cache');
    console.log('  POST /_cache/refresh/tag/:tag      - Refresh by tag');
    console.log('  POST /_cache/refresh/path-pattern  - Refresh by URL path pattern');
  } catch (err) {
    console.error('Failed to start CacheService:', err);
    process.exit(1);
  }
}

main();
