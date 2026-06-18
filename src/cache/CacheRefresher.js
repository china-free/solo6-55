const http = require('http');
const https = require('https');

class CacheRefresher {
  constructor(cache, ruleManager, options = {}) {
    this.cache = cache;
    this.ruleManager = ruleManager;
    this.target = options.target || {};
    this.timeout = options.timeout || 30000;
    this.topUrlRefreshLimit = options.topUrlRefreshLimit || 100;
    this._refreshingKeys = new Set();
  }

  async refreshByKey(key, force = false) {
    if (this._refreshingKeys.has(key) && !force) {
      return { key, status: 'already_refreshing' };
    }

    const entry = this.cache.peek(key);
    const url = this._extractUrlFromKey(key);

    if (!url) {
      return { key, status: 'invalid_key' };
    }

    this._refreshingKeys.add(key);

    try {
      const req = this._createFakeRequest(url);
      const rule = this.ruleManager.matchRule(req);

      if (!rule) {
        return { key, status: 'no_matching_rule' };
      }

      const response = await this._fetchFromTarget(url);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        const cacheValue = {
          statusCode: response.statusCode,
          headers: response.headers,
          body: response.body
        };

        const tags = entry ? entry.metadata.tags : rule.tags;
        this.cache.set(key, cacheValue, rule.ttl, tags);

        return {
          key,
          status: entry ? 'refreshed' : 'created',
          statusCode: response.statusCode,
          expiresAt: Date.now() + rule.ttl * 1000,
          tags,
          url
        };
      } else {
        return {
          key,
          status: 'upstream_error',
          statusCode: response.statusCode,
          url
        };
      }
    } catch (error) {
      return {
        key,
        status: 'error',
        error: error.message,
        url
      };
    } finally {
      this._refreshingKeys.delete(key);
    }
  }

  async refreshByUrl(url, force = false) {
    const req = this._createFakeRequest(url);
    const rule = this.ruleManager.matchRule(req);

    if (!rule) {
      return { url, status: 'no_matching_rule' };
    }

    const key = this.ruleManager.generateCacheKey(rule, req);

    if (this._refreshingKeys.has(key) && !force) {
      return { key, url, status: 'already_refreshing' };
    }

    const entry = this.cache.peek(key);
    this._refreshingKeys.add(key);

    try {
      const response = await this._fetchFromTarget(url);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        const cacheValue = {
          statusCode: response.statusCode,
          headers: response.headers,
          body: response.body
        };

        const tags = entry ? entry.metadata.tags : rule.tags;
        this.cache.set(key, cacheValue, rule.ttl, tags);

        return {
          key,
          url,
          status: entry ? 'refreshed' : 'created',
          statusCode: response.statusCode,
          expiresAt: Date.now() + rule.ttl * 1000,
          tags
        };
      } else {
        return {
          key,
          url,
          status: 'upstream_error',
          statusCode: response.statusCode
        };
      }
    } catch (error) {
      return {
        key,
        url,
        status: 'error',
        error: error.message
      };
    } finally {
      this._refreshingKeys.delete(key);
    }
  }

  async refreshByRuleIndex(ruleIndex, additionalUrls = []) {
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

    additionalUrls.forEach(url => {
      if (rulePattern.test(url)) {
        urls.add(url);
      }
    });

    const topUrls = this.cache.getTopUrls(this.topUrlRefreshLimit);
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
        message: 'No URLs found for this rule. Use additionalUrls parameter to specify URLs to refresh.'
      };
    }

    return this._refreshUrls(Array.from(urls), { ruleIndex, rulePattern: rule.pattern });
  }

  async refreshByPattern(pattern, additionalUrls = []) {
    const regex = new RegExp(pattern);
    const urls = new Set();

    additionalUrls.forEach(url => {
      if (regex.test(url)) {
        urls.add(url);
      }
    });

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      if (regex.test(key)) {
        const url = this._extractUrlFromKey(key);
        if (url) {
          urls.add(url);
        }
      }
    });

    const topUrls = this.cache.getTopUrls(this.topUrlRefreshLimit);
    topUrls.forEach(item => {
      if (regex.test(item.url) || regex.test('GET:' + item.url)) {
        urls.add(item.url);
      }
    });

    if (urls.size === 0) {
      return {
        status: 'no_urls_found',
        pattern,
        message: 'No URLs found for this pattern. Use additionalUrls parameter to specify URLs to refresh.',
        note: 'This matches against cache keys. Use refreshByPathPattern to match against URL paths.'
      };
    }

    return this._refreshUrls(Array.from(urls), { pattern, matchOn: 'key' });
  }

  async refreshByPathPattern(pathPattern, additionalUrls = []) {
    const rules = this.ruleManager.getRules();
    const pattern = new RegExp(pathPattern);
    const urls = new Set();

    additionalUrls.forEach(url => {
      if (pattern.test(url)) {
        urls.add(url);
      }
    });

    rules.forEach(rule => {
      if (rule.enabled) {
        const rulePattern = new RegExp(rule.pattern);
        if (rulePattern.test(pathPattern) || pattern.test(rule.pattern)) {
          const cacheKeys = this.cache.getKeys();
          cacheKeys.forEach(key => {
            const url = this._extractUrlFromKey(key);
            if (url && pattern.test(url)) {
              urls.add(url);
            }
          });

          const topUrls = this.cache.getTopUrls(this.topUrlRefreshLimit);
          topUrls.forEach(item => {
            if (pattern.test(item.url)) {
              urls.add(item.url);
            }
          });
        }
      }
    });

    const allKeys = this.cache.getKeys();
    allKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url && pattern.test(url)) {
        urls.add(url);
      }
    });

    const topUrls = this.cache.getTopUrls(this.topUrlRefreshLimit);
    topUrls.forEach(item => {
      if (pattern.test(item.url)) {
        urls.add(item.url);
      }
    });

    if (urls.size === 0) {
      return {
        status: 'no_urls_found',
        pattern: pathPattern,
        message: 'No URLs found for this path pattern. Use additionalUrls parameter to specify URLs to refresh.'
      };
    }

    return this._refreshUrls(Array.from(urls), { pattern: pathPattern, matchOn: 'path' });
  }

  async refreshByTag(tag) {
    const entries = this.cache.getEntries();
    const matchingKeys = entries
      .filter(entry => entry.metadata.tags.includes(tag))
      .map(entry => entry.key);

    const results = [];
    for (const key of matchingKeys) {
      const result = await this.refreshByKey(key);
      results.push(result);
    }

    return {
      tag,
      total: results.length,
      refreshed: results.filter(r => r.status === 'refreshed').length,
      created: results.filter(r => r.status === 'created').length,
      failed: results.filter(r => r.status !== 'refreshed' && r.status !== 'created').length,
      results
    };
  }

  async refreshByTags(tags) {
    const entries = this.cache.getEntries();
    const matchingKeys = entries
      .filter(entry => entry.metadata.tags.some(tag => tags.includes(tag)))
      .map(entry => entry.key);

    const uniqueKeys = [...new Set(matchingKeys)];
    const results = [];
    for (const key of uniqueKeys) {
      const result = await this.refreshByKey(key);
      results.push(result);
    }

    return {
      tags,
      total: results.length,
      refreshed: results.filter(r => r.status === 'refreshed').length,
      created: results.filter(r => r.status === 'created').length,
      failed: results.filter(r => r.status !== 'refreshed' && r.status !== 'created').length,
      results
    };
  }

  async refreshTopUrls(limit = 50, pattern = null) {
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

    const result = await this._refreshUrls(urls, { limit, fromTop: true });
    return {
      ...result,
      topUrls: topUrls.slice(0, 10)
    };
  }

  async refreshAll(additionalUrls = []) {
    const urls = new Set();

    additionalUrls.forEach(url => urls.add(url));

    const topUrls = this.cache.getTopUrls(this.topUrlRefreshLimit);
    topUrls.forEach(item => urls.add(item.url));

    const cacheKeys = this.cache.getKeys();
    cacheKeys.forEach(key => {
      const url = this._extractUrlFromKey(key);
      if (url) urls.add(url);
    });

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

    return this._refreshUrls(matchedUrls, { totalCollected: urls.size, allRules: true });
  }

  backgroundRefresh(key) {
    setImmediate(() => {
      this.refreshByKey(key).catch(err => {
        console.error('Background refresh error:', err);
      });
    });

    return { key, status: 'queued' };
  }

  backgroundRefreshByUrl(url) {
    setImmediate(() => {
      this.refreshByUrl(url).catch(err => {
        console.error('Background refresh error:', err);
      });
    });

    return { url, status: 'queued' };
  }

  isRefreshing(key) {
    if (key) {
      return this._refreshingKeys.has(key);
    }
    return this._refreshingKeys.size > 0;
  }

  getRefreshingCount() {
    return this._refreshingKeys.size;
  }

  async _refreshUrls(urls, meta = {}) {
    const results = [];

    for (const url of urls) {
      const result = await this.refreshByUrl(url);
      results.push(result);
    }

    const refreshed = results.filter(r => r.status === 'refreshed').length;
    const created = results.filter(r => r.status === 'created').length;
    const failed = results.filter(r => r.status !== 'refreshed' && r.status !== 'created').length;

    return {
      status: 'completed',
      total: results.length,
      refreshed,
      created,
      failed,
      success: refreshed + created,
      ...meta,
      results
    };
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
          'X-Cache-Refresh': 'true'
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
    const match = key.match(/^[A-Z]+:(.+)$/);
    return match ? match[1] : null;
  }
}

module.exports = CacheRefresher;
