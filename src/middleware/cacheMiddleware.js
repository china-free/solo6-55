const responseInterceptor = require('./responseInterceptor');

class CacheMiddleware {
  constructor(cache, ruleManager, options = {}) {
    this.cache = cache;
    this.ruleManager = ruleManager;
    this.bypassHeader = options.bypassHeader || 'X-Cache-Bypass';
    this.cacheableStatusCodes = options.cacheableStatusCodes || [200, 201, 204];
  }

  middleware() {
    const self = this;

    const checkCache = (req, res, next) => {
      const bypass = req.headers[self.bypassHeader.toLowerCase()];
      if (bypass === 'true' || bypass === '1') {
        req._cacheBypass = true;
        return next();
      }

      const rule = self.ruleManager.matchRule(req);
      if (!rule) {
        return next();
      }

      const cacheKey = self.ruleManager.generateCacheKey(rule, req);
      const cached = self.cache.get(cacheKey);

      if (cached) {
        const { value, metadata } = cached;
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('X-Cache-Key', cacheKey);
        res.setHeader('X-Cache-Expires', new Date(metadata.expiresAt).toUTCString());
        res.setHeader('X-Cache-Hits', metadata.hitCount);

        if (value.headers) {
          Object.entries(value.headers).forEach(([key, val]) => {
            if (key.toLowerCase() !== 'content-encoding' && key.toLowerCase() !== 'transfer-encoding') {
              res.setHeader(key, val);
            }
          });
        }

        if (Buffer.isBuffer(value.body)) {
          res.status(value.statusCode).send(value.body);
        } else if (typeof value.body === 'object') {
          res.status(value.statusCode).json(value.body);
        } else {
          res.status(value.statusCode).send(value.body);
        }
        return;
      }

      req._cacheRule = rule;
      req._cacheKey = cacheKey;
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('X-Cache-Key', cacheKey);

      next();
    };

    const cacheResponse = responseInterceptor((req, res, responseData) => {
      if (req._cacheBypass) return;

      const rule = req._cacheRule;
      const cacheKey = req._cacheKey;

      if (!rule || !cacheKey) return;

      if (!self.cacheableStatusCodes.includes(responseData.statusCode)) {
        return;
      }

      const cacheValue = {
        statusCode: responseData.statusCode,
        headers: responseData.headers,
        body: responseData.body
      };

      self.cache.set(cacheKey, cacheValue, rule.ttl, rule.tags);
    });

    return [checkCache, cacheResponse];
  }

  handle(req, res, next) {
    const middleware = this.middleware();
    let idx = 0;

    const runNext = () => {
      if (idx < middleware.length) {
        middleware[idx++](req, res, runNext);
      } else {
        next();
      }
    };

    runNext();
  }
}

module.exports = CacheMiddleware;
