const http = require('http');
const https = require('https');

class CacheWarmer {
  constructor(cache, ruleManager, options = {}) {
    this.cache = cache;
    this.ruleManager = ruleManager;
    this.target = options.target || {};
    this.timeout = options.timeout || 30000;
    this.warmupUrls = options.warmupUrls || [];
    this.autoWarmup = options.autoWarmup !== false;
    this.autoWarmupInterval = options.autoWarmupInterval || 0;
    this._interval = null;
    this._isWarming = false;
  }

  async warmup(urls = null) {
    if (this._isWarming) {
      return { status: 'already_warming' };
    }

    this._isWarming = true;
    const targetUrls = urls || this.warmupUrls;
    const results = [];

    try {
      for (const url of targetUrls) {
        const result = await this._warmupUrl(url);
        results.push(result);
      }

      const successCount = results.filter(r => r.success).length;
      const failCount = results.filter(r => !r.success).length;

      return {
        status: 'completed',
        total: results.length,
        success: successCount,
        failed: failCount,
        results
      };
    } finally {
      this._isWarming = false;
    }
  }

  async warmupByTags(tags, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    const urls = new Set();

    rules.forEach(rule => {
      if (rule.enabled && rule.tags.some(tag => tags.includes(tag))) {
        const rulePattern = new RegExp(rule.pattern);
        const matchingKeys = this.cache.getKeys();
        matchingKeys.forEach(key => {
          const url = this._extractUrlFromKey(key);
          if (url) {
            if (rulePattern.test(url)) {
              urls.add(url);
            }
          }
        });
      }
    });

    const cacheEntries = this.cache.getEntries();
    cacheEntries.forEach(entry => {
      if (entry.metadata.tags.some(tag => tags.includes(tag))) {
        const url = this._extractUrlFromKey(entry.key);
        if (url) {
          urls.add(url);
        }
      }
    });

    additionalUrls.forEach(url => urls.add(url));

    const results = [];
    for (const url of urls) {
      const result = await this._warmupUrl(url);
      results.push(result);
    }

    return {
      status: 'completed',
      tags,
      total: results.length,
      success: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      results
    };
  }

  async warmupByPattern(pattern, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    const urlPattern = new RegExp(pattern);
    const urls = new Set();

    rules.forEach(rule => {
      if (rule.enabled) {
        const rulePattern = new RegExp(rule.pattern);
        if (urlPattern.test(rule.pattern) || rulePattern.test(pattern)) {
          const cacheKeys = this.cache.getKeys();
          cacheKeys.forEach(key => {
            const url = this._extractUrlFromKey(key);
            if (url && urlPattern.test(url)) {
              urls.add(url);
            }
          });
        }
      }
    });

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url && urlPattern.test(url)) {
        urls.add(url);
      }
    });

    additionalUrls.forEach(url => {
      if (urlPattern.test(url)) {
        urls.add(url);
      }
    });

    const results = [];
    for (const url of urls) {
      const result = await this._warmupUrl(url);
      results.push(result);
    }

    return {
      status: 'completed',
      pattern,
      total: results.length,
      success: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      results
    };
  }

  async warmupByPathPattern(pathPattern, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    const urlPattern = new RegExp(pathPattern);
    const urls = new Set();

    rules.forEach(rule => {
      if (rule.enabled) {
        const rulePattern = new RegExp(rule.pattern);
        if (rulePattern.test(pathPattern) || urlPattern.test(rule.pattern)) {
          const matchingKeys = this.cache.getKeys();
          matchingKeys.forEach(key => {
            const url = this._extractUrlFromKey(key);
            if (url && urlPattern.test(url)) {
              urls.add(url);
            }
          });
        }
      }
    });

    const allKeys = this.cache.getKeys();
    allKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url && urlPattern.test(url)) {
        urls.add(url);
      }
    });

    additionalUrls.forEach(url => {
      if (urlPattern.test(url)) {
        urls.add(url);
      }
    });

    const results = [];
    for (const url of urls) {
      const result = await this._warmupUrl(url);
      results.push(result);
    }

    return {
      status: 'completed',
      pattern: pathPattern,
      total: results.length,
      success: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      results
    };
  }

  addWarmupUrl(url) {
    if (!this.warmupUrls.includes(url)) {
      this.warmupUrls.push(url);
      return true;
    }
    return false;
  }

  removeWarmupUrl(url) {
    const index = this.warmupUrls.indexOf(url);
    if (index > -1) {
      this.warmupUrls.splice(index, 1);
      return true;
    }
    return false;
  }

  getWarmupUrls() {
    return [...this.warmupUrls];
  }

  startAutoWarmup(interval = null) {
    this.stopAutoWarmup();

    const effectiveInterval = interval || this.autoWarmupInterval;
    if (effectiveInterval <= 0) return false;

    this._interval = setInterval(() => {
      this.warmup().catch(err => {
        console.error('Auto warmup error:', err);
      });
    }, effectiveInterval * 1000);

    this.autoWarmupInterval = effectiveInterval;
    this.autoWarmup = true;
    return true;
  }

  stopAutoWarmup() {
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
    this.autoWarmup = false;
    return true;
  }

  isWarming() {
    return this._isWarming;
  }

  async _warmupUrl(url) {
    const startTime = Date.now();

    try {
      const req = this._createFakeRequest(url);
      const rule = this.ruleManager.matchRule(req);

      if (!rule) {
        return {
          url,
          success: false,
          error: 'No matching cache rule',
          duration: Date.now() - startTime
        };
      }

      const response = await this._fetchFromTarget(url);
      const cacheKey = this.ruleManager.generateCacheKey(rule, req);

      const cacheValue = {
        statusCode: response.statusCode,
        headers: response.headers,
        body: response.body
      };

      this.cache.set(cacheKey, cacheValue, rule.ttl, rule.tags);

      return {
        url,
        success: true,
        statusCode: response.statusCode,
        cacheKey,
        duration: Date.now() - startTime
      };
    } catch (error) {
      return {
        url,
        success: false,
        error: error.message,
        duration: Date.now() - startTime
      };
    }
  }

  _fetchFromTarget(url) {
    return new Promise((resolve, reject) => {
      const protocol = this.target.protocol === 'https' ? https : http;
      const options = {
        hostname: this.target.host || 'localhost',
        port: this.target.port || 80,
        path: url,
        method: 'GET',
        timeout: this.timeout,
        headers: {
          'X-Cache-Warmup': 'true'
        }
      };

      const req = protocol.request(options, (res) => {
        const chunks = [];

        res.on('data', (chunk) => {
          chunks.push(chunk);
        });

        res.on('end', () => {
          const body = Buffer.concat(chunks);
          const contentType = res.headers['content-type'] || '';

          let parsedBody = body;
          if (contentType.includes('application/json')) {
            try {
              parsedBody = JSON.parse(body.toString('utf8'));
            } catch (e) {
              parsedBody = body.toString('utf8');
            }
          } else if (contentType.includes('text/')) {
            parsedBody = body.toString('utf8');
          }

          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: parsedBody,
            rawBody: body
          });
        });
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.on('error', reject);
      req.end();
    });
  }

  _createFakeRequest(url) {
    return {
      method: 'GET',
      url: url,
      originalUrl: url,
      headers: {},
      body: undefined
    };
  }

  _extractUrlFromKey(key) {
    const match = key.match(/^GET:(.+)$/);
    return match ? match[1] : null;
  }
}

module.exports = CacheWarmer;
