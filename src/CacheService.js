const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

const Cache = require('./cache/Cache');
const RuleManager = require('./cache/RuleManager');
const CacheWarmer = require('./cache/CacheWarmer');
const CacheRefresher = require('./cache/CacheRefresher');
const CacheMiddleware = require('./middleware/cacheMiddleware');
const createCacheRoutes = require('./routes/cacheRoutes');

class CacheService {
  constructor(options = {}) {
    this.options = options;

    this.cache = new Cache(options.cache || {});
    this.ruleManager = new RuleManager(options.rules || []);

    this.cacheWarmer = new CacheWarmer(this.cache, this.ruleManager, {
      target: options.target,
      ...options.warmup
    });

    this.cacheRefresher = new CacheRefresher(this.cache, this.ruleManager, {
      target: options.target,
      ...options.refresher
    });

    this.cacheMiddleware = new CacheMiddleware(this.cache, this.ruleManager, options.middleware);

    this.app = express();
    this._setupRoutes();
    this._setupProxy();

    this.server = null;
  }

  _setupRoutes() {
    this.app.use('/_cache', createCacheRoutes(
      this.cache,
      this.ruleManager,
      this.cacheWarmer,
      this.cacheRefresher
    ));

    this.cacheMiddleware.middleware().forEach(mw => this.app.use(mw));
  }

  _setupProxy() {
    if (!this.options.target) return;

    const { host, port, protocol } = this.options.target;
    const target = `${protocol}://${host}:${port}`;

    this.proxy = createProxyMiddleware({
      target,
      changeOrigin: true,
      logLevel: this.options.logLevel || 'warn',
      onProxyReq: (proxyReq, req, res) => {
        if (req._cacheBypass) {
          proxyReq.setHeader('X-Cache-Bypass', 'true');
        }
      },
      onError: (err, req, res) => {
        console.error('Proxy error:', err.message);
        if (!res.headersSent) {
          res.status(502).json({
            error: 'Bad Gateway',
            message: 'Could not connect to target server',
            details: err.message
          });
        }
      }
    });

    this.app.use(this.proxy);
  }

  async start() {
    const { port = 3000, host = '0.0.0.0' } = this.options.server || {};

    return new Promise((resolve, reject) => {
      this.server = this.app.listen(port, host, async (err) => {
        if (err) return reject(err);

        console.log(`[CacheService] Server started on http://${host}:${port}`);
        console.log(`[CacheService] Management API: http://${host}:${port}/_cache`);
        console.log(`[CacheService] Proxy target: ${this.options.target ? `${this.options.target.protocol}://${this.options.target.host}:${this.options.target.port}` : 'none'}`);

        if (this.options.warmup && this.options.warmup.enabled) {
          try {
            console.log('[CacheService] Starting warmup...');
            const result = await this.cacheWarmer.warmup();
            console.log(`[CacheService] Warmup completed: ${result.success}/${result.total} successful`);
          } catch (e) {
            console.error('[CacheService] Warmup failed:', e.message);
          }
        }

        resolve(this.server);
      });

      this.server.on('error', reject);
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          this.cache.stopCleanup();
          this.cacheWarmer.stopAutoWarmup();
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  getCache() {
    return this.cache;
  }

  getRuleManager() {
    return this.ruleManager;
  }

  getCacheWarmer() {
    return this.cacheWarmer;
  }

  getCacheRefresher() {
    return this.cacheRefresher;
  }

  getApp() {
    return this.app;
  }
}

module.exports = CacheService;
