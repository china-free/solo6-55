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
    this.topUrlWarmupLimit = options.topUrlWarmupLimit || 50;
    this._interval = null;
    this._isWarming = false;
  }

  async warmup(urls = null) {
    if (this._isWarming) {
      return { status: 'already_warming' };
    }

    const targetUrls = urls || this.warmupUrls;
    return this._warmupUrls(targetUrls, { source: urls ? 'custom' : 'configured' });
  }

  async warmupByRuleIndex(ruleIndex, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    if (ruleIndex < 0 || ruleIndex >= rules.length) {
      return { status: 'error', error: 'Rule index out of range' };
    }

    const rule = rules[ruleIndex];
    if (!rule.enabled) {
      return { status: 'error', error: 'Rule is disabled' };
    }

    const rulePattern = new RegExp(rule.pattern);
    const urls = new Set();

    this.warmupUrls.forEach(url => {
      if (rulePattern.test(url)) {
        urls.add(url);
      }
    });

    additionalUrls.forEach(url => {
      if (rulePattern.test(url)) {
        urls.add(url);
      }
    });

    const topUrls = this.cache.getTopUrls(this.topUrlWarmupLimit);
    topUrls.forEach(item => {
      if (rulePattern.test(item.url)) {
        urls.add(item.url);
      }
    });

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url && rulePattern.test(url)) {
        urls.add(url);
      }
    });

    if (urls.size === 0) {
      return {
        status: 'no_urls_found',
        ruleIndex,
        rulePattern: rule.pattern,
        message: 'No URLs found for this rule. Use additionalUrls parameter to specify URLs to warmup.'
      };
    }

    return this._warmupUrls(Array.from(urls), { ruleIndex, rulePattern: rule.pattern });
  }

  async warmupByTags(tags, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    const urls = new Set();
    const matchedRules = [];

    rules.forEach((rule, index) => {
      if (rule.enabled && rule.tags.some(tag => tags.includes(tag))) {
        matchedRules.push({ rule, index });
        const rulePattern = new RegExp(rule.pattern);

        this.warmupUrls.forEach(url => {
          if (rulePattern.test(url)) {
            urls.add(url);
          }
        });

        additionalUrls.forEach(url => {
          if (rulePattern.test(url)) {
            urls.add(url);
          }
        });

        const topUrls = this.cache.getTopUrls(this.topUrlWarmupLimit);
        topUrls.forEach(item => {
          if (rulePattern.test(item.url)) {
            urls.add(item.url);
          }
        });

        const cacheKeys = this.cache.getKeys();
        cacheKeys.forEach(key => {
          const url = this._extractUrlFromKey(key);
          if (url && rulePattern.test(url)) {
            urls.add(url);
          }
        });
      }
    });

    if (urls.size === 0 && additionalUrls.length === 0) {
      return {
        status: 'no_urls_found',
        tags,
        message: 'No URLs found for these tags. Use additionalUrls parameter to specify URLs to warmup.'
      };
    }

    const result = await this._warmupUrls(Array.from(urls), { tags, matchedRules: matchedRules.length });
    return result;
  }

  async warmupByPattern(pattern, additionalUrls = []) {
    const urlPattern = new RegExp(pattern);
    const urls = new Set();

    this.warmupUrls.forEach(url => {
      if (urlPattern.test(url)) {
        urls.add(url);
      }
    });

    additionalUrls.forEach(url => {
      if (urlPattern.test(url)) {
        urls.add(url);
      }
    });

    const topUrls = this.cache.getTopUrls(this.topUrlWarmupLimit);
    topUrls.forEach(item => {
      if (urlPattern.test(item.url)) {
        urls.add(item.url);
      }
    });

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url && urlPattern.test(url)) {
        urls.add(url);
      }
    });

    const rules = this.ruleManager.getRules();
    rules.forEach(rule => {
      if (rule.enabled) {
        const rulePattern = new RegExp(rule.pattern);
        if (rulePattern.test(pattern) || urlPattern.test(rule.pattern)) {
          this.warmupUrls.forEach(url => {
            if (rulePattern.test(url) && urlPattern.test(url)) {
              urls.add(url);
            }
          });
        }
      }
    });

    if (urls.size === 0) {
      return {
        status: 'no_urls_found',
        pattern,
        message: 'No URLs found for this pattern. Use additionalUrls parameter to specify URLs to warmup.'
      };
    }

    return this._warmupUrls(Array.from(urls), { pattern });
  }

  async warmupByPathPattern(pathPattern, additionalUrls = []) {
    return this.warmupByPattern(pathPattern, additionalUrls);
  }

  async warmupTopUrls(limit = 50, pattern = null) {
    const topUrls = this.cache.getTopUrls(limit, pattern);
    const urls = topUrls.map(item => item.url);

    if (urls.length === 0) {
      return {
        status: 'no_urls_found',
        limit,
        pattern,
        message: 'No top URLs found. The access history may be empty.'
      };
    }

    const result = await this._warmupUrls(urls, { limit, fromTop: true });
    return {
      ...result,
      topUrls: topUrls.slice(0, 10)
    };
  }

  async warmupAll(additionalUrls = []) {
    const urls = new Set();

    this.warmupUrls.forEach(url => urls.add(url));
    additionalUrls.forEach(url => urls.add(url));

    const topUrls = this.cache.getTopUrls(this.topUrlWarmupLimit);
    topUrls.forEach(item => urls.add(item.url));

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url) urls.add(url);
    });

    const rules = this.ruleManager.getRules();
    const matchedUrls = [];
    urls.forEach(url => {
      const req = this._createFakeRequest(url);
      if (this.ruleManager.matchRule(req)) {
        matchedUrls.push(url);
      }
    });

    if (matchedUrls.length === 0) {
      return {
        status: 'no_urls_found',
        totalCollected: urls.size,
        message: 'No matching URLs found with cache rules. Use additionalUrls parameter to specify valid URLs.'
      };
    }

    return this._warmupUrls(matchedUrls, { totalCollected: urls.size, allRules: true });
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
      this.warmupTopUrls(this.topUrlWarmupLimit).catch(err => {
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

  async _warmupUrls(urls, meta = {}) {
    if (this._isWarming) {
      return { status: 'already_warming', ...meta };
    }

    this._isWarming = true;
    const results = [];

    try {
      for (const url of urls) {
        const result = await this._warmupUrl(url);
        results.push(result);
      }

      const successCount = results.filter(r => r.success).length;
      const failCount = results.filter(r => !r.success).length;
      const newCacheCount = results.filter(r => r.status === 'created').length;
      const refreshedCount = results.filter(r => r.status === 'refreshed').length;

      return {
        status: 'completed',
        total: results.length,
        success: successCount,
        failed: failCount,
        newCache: newCacheCount,
        refreshed: refreshedCount,
        ...meta,
        results
      };
    } finally {
      this._isWarming = false;
    }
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
          status: 'no_matching_rule',
          error: 'No matching cache rule',
          duration: Date.now() - startTime
        };
      }

      const response = await this._fetchFromTarget(url);
      const cacheKey = this.ruleManager.generateCacheKey(rule, req);

      const existingEntry = this.cache.peek(cacheKey);
      const cacheValue = {
        statusCode: response.statusCode,
        headers: response.headers,
        body: response.body
      };

      this.cache.set(cacheKey, cacheValue, rule.ttl, rule.tags);

      return {
        url,
        success: response.statusCode >= 200 && response.statusCode < 300,
        status: existingEntry ? 'refreshed' : 'created',
        statusCode: response.statusCode,
        cacheKey,
        tags: rule.tags,
        duration: Date.now() - startTime
      };
    } catch (error) {
      return {
        url,
        success: false,
        status: 'error',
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
