const crypto = require('crypto');

class CacheEntry {
  constructor(key, value, ttl, tags = []) {
    this.key = key;
    this.value = value;
    this.ttl = ttl;
    this.tags = tags;
    this.createdAt = Date.now();
    this.expiresAt = this.createdAt + ttl * 1000;
    this.hitCount = 0;
    this.lastHitAt = null;
    this.size = Buffer.byteLength(JSON.stringify(value));
  }

  isExpired() {
    return Date.now() > this.expiresAt;
  }

  refreshTTL(ttl) {
    this.ttl = ttl;
    this.expiresAt = Date.now() + ttl * 1000;
  }

  recordHit() {
    this.hitCount++;
    this.lastHitAt = Date.now();
  }

  updateValue(value, ttl) {
    this.value = value;
    this.ttl = ttl;
    this.createdAt = Date.now();
    this.expiresAt = this.createdAt + ttl * 1000;
    this.size = Buffer.byteLength(JSON.stringify(value));
  }
}

class Cache {
  constructor(options = {}) {
    this.maxSize = options.maxSize || 1000;
    this.defaultTTL = options.defaultTTL || 300;
    this.checkPeriod = options.checkPeriod || 60;
    this.historyMaxSize = options.historyMaxSize || 500;

    this._cache = new Map();
    this._tagIndex = new Map();
    this._accessHistory = new Map();
    this._stats = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
      evictions: 0,
      totalSize: 0
    };

    this._startCleanupInterval();
  }

  set(key, value, ttl, tags = []) {
    const effectiveTTL = ttl || this.defaultTTL;
    let entry = this._cache.get(key);

    if (entry) {
      this._stats.totalSize -= entry.size;
      this._removeFromTagIndex(key, entry.tags);
      entry.updateValue(value, effectiveTTL);
      entry.tags = tags;
    } else {
      if (this._cache.size >= this.maxSize) {
        this._evictLRU();
      }
      entry = new CacheEntry(key, value, effectiveTTL, tags);
      this._cache.set(key, entry);
    }

    this._addToTagIndex(key, tags);
    this._stats.totalSize += entry.size;
    this._stats.sets++;
    this._recordAccess(key, 'set');

    return entry;
  }

  get(key) {
    const entry = this._cache.get(key);

    if (!entry) {
      this._stats.misses++;
      this._recordAccess(key, 'miss');
      return null;
    }

    if (entry.isExpired()) {
      this.delete(key);
      this._stats.misses++;
      this._recordAccess(key, 'expired');
      return null;
    }

    entry.recordHit();
    this._stats.hits++;
    this._cache.delete(key);
    this._cache.set(key, entry);
    this._recordAccess(key, 'hit');

    return {
      value: entry.value,
      metadata: {
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        ttl: entry.ttl,
        hitCount: entry.hitCount,
        tags: entry.tags
      }
    };
  }

  peek(key) {
    const entry = this._cache.get(key);
    if (!entry || entry.isExpired()) {
      return null;
    }
    return {
      value: entry.value,
      metadata: {
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        ttl: entry.ttl,
        hitCount: entry.hitCount,
        tags: entry.tags
      }
    };
  }

  has(key) {
    const entry = this._cache.get(key);
    return !!(entry && !entry.isExpired());
  }

  delete(key) {
    const entry = this._cache.get(key);
    if (entry) {
      this._stats.totalSize -= entry.size;
      this._removeFromTagIndex(key, entry.tags);
      this._cache.delete(key);
      this._stats.deletes++;
      return true;
    }
    return false;
  }

  deleteByPattern(pattern) {
    const regex = new RegExp(pattern);
    const keys = [];

    for (const key of this._cache.keys()) {
      if (regex.test(key)) {
        keys.push(key);
      }
    }

    keys.forEach(key => this.delete(key));
    return keys.length;
  }

  deleteByPathPattern(pathPattern) {
    const regex = new RegExp(pathPattern);
    const keys = [];

    for (const key of this._cache.keys()) {
      const url = this._extractUrlFromKey(key);
      if (url && regex.test(url)) {
        keys.push(key);
      }
    }

    keys.forEach(key => this.delete(key));
    return keys.length;
  }

  _extractUrlFromKey(key) {
    const match = key.match(/^[A-Z]+:(.+)$/);
    return match ? match[1] : null;
  }

  deleteByTag(tag) {
    const keys = this._tagIndex.get(tag) || new Set();
    const keysArray = Array.from(keys);
    keysArray.forEach(key => this.delete(key));
    return keysArray.length;
  }

  deleteByTags(tags) {
    let count = 0;
    tags.forEach(tag => {
      count += this.deleteByTag(tag);
    });
    return count;
  }

  clear() {
    const count = this._cache.size;
    this._cache.clear();
    this._tagIndex.clear();
    this._stats.totalSize = 0;
    this._stats.deletes += count;
    return count;
  }

  getStats() {
    const totalRequests = this._stats.hits + this._stats.misses;
    const hitRate = totalRequests > 0 ? (this._stats.hits / totalRequests * 100).toFixed(2) : 0;

    return {
      hits: this._stats.hits,
      misses: this._stats.misses,
      sets: this._stats.sets,
      deletes: this._stats.deletes,
      evictions: this._stats.evictions,
      hitRate: parseFloat(hitRate),
      size: this._cache.size,
      maxSize: this.maxSize,
      totalSizeBytes: this._stats.totalSize,
      totalSizeKB: (this._stats.totalSize / 1024).toFixed(2),
      totalSizeMB: (this._stats.totalSize / (1024 * 1024)).toFixed(4)
    };
  }

  getKeys(pattern = null) {
    const keys = [];
    for (const key of this._cache.keys()) {
      if (!pattern || new RegExp(pattern).test(key)) {
        keys.push(key);
      }
    }
    return keys;
  }

  getEntries(pattern = null) {
    const entries = [];
    for (const [key, entry] of this._cache) {
      if (!pattern || new RegExp(pattern).test(key)) {
        entries.push({
          key,
          value: entry.value,
          metadata: {
            createdAt: entry.createdAt,
            expiresAt: entry.expiresAt,
            ttl: entry.ttl,
            hitCount: entry.hitCount,
            tags: entry.tags,
            size: entry.size
          }
        });
      }
    }
    return entries;
  }

  resetStats() {
    this._stats = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
      evictions: 0,
      totalSize: this._stats.totalSize
    };
  }

  static generateKey(strategy, req) {
    const url = req.originalUrl || req.url;
    const method = req.method;

    switch (strategy) {
      case 'url':
        return `${method}:${url}`;

      case 'url+query':
        return `${method}:${url}`;

      case 'url+headers': {
        const headers = req.headers;
        const importantHeaders = {
          'accept': headers['accept'],
          'accept-encoding': headers['accept-encoding'],
          'authorization': headers['authorization'] ? 'authorized' : null
        };
        const headerStr = JSON.stringify(importantHeaders);
        return `${method}:${url}:${crypto.createHash('md5').update(headerStr).digest('hex')}`;
      }

      case 'full': {
        const requestData = {
          method,
          url,
          headers: req.headers,
          body: req.body
        };
        return `${method}:${url}:${crypto.createHash('md5').update(JSON.stringify(requestData)).digest('hex')}`;
      }

      default:
        if (typeof strategy === 'function') {
          return strategy(req);
        }
        return `${method}:${url}`;
    }
  }

  _addToTagIndex(key, tags) {
    tags.forEach(tag => {
      if (!this._tagIndex.has(tag)) {
        this._tagIndex.set(tag, new Set());
      }
      this._tagIndex.get(tag).add(key);
    });
  }

  _removeFromTagIndex(key, tags) {
    tags.forEach(tag => {
      const tagSet = this._tagIndex.get(tag);
      if (tagSet) {
        tagSet.delete(key);
        if (tagSet.size === 0) {
          this._tagIndex.delete(tag);
        }
      }
    });
  }

  _evictLRU() {
    const firstKey = this._cache.keys().next().value;
    if (firstKey) {
      const entry = this._cache.get(firstKey);
      this._stats.totalSize -= entry.size;
      this._removeFromTagIndex(firstKey, entry.tags);
      this._cache.delete(firstKey);
      this._stats.evictions++;
    }
  }

  _recordAccess(key, type) {
    const now = Date.now();
    const historyEntry = this._accessHistory.get(key);

    if (historyEntry) {
      historyEntry.accessCount++;
      historyEntry.lastAccessAt = now;
      historyEntry.lastAccessType = type;
      this._accessHistory.delete(key);
      this._accessHistory.set(key, historyEntry);
    } else {
      if (this._accessHistory.size >= this.historyMaxSize) {
        const firstKey = this._accessHistory.keys().next().value;
        this._accessHistory.delete(firstKey);
      }
      this._accessHistory.set(key, {
        key,
        accessCount: 1,
        firstAccessAt: now,
        lastAccessAt: now,
        lastAccessType: type
      });
    }
  }

  getTopKeys(limit = 20) {
    const entries = Array.from(this._accessHistory.values())
      .sort((a, b) => b.accessCount - a.accessCount)
      .slice(0, limit);
    return entries;
  }

  getTopUrls(limit = 20, pattern = null) {
    const topKeys = this.getTopKeys(limit * 5);
    const urls = [];

    for (const entry of topKeys) {
      const url = this._extractUrlFromKey(entry.key);
      if (url) {
        if (!pattern || new RegExp(pattern).test(url)) {
          urls.push({
            url,
            method: entry.key.split(':')[0],
            accessCount: entry.accessCount,
            lastAccessAt: entry.lastAccessAt,
            lastAccessType: entry.lastAccessType
          });
        }
        if (urls.length >= limit) break;
      }
    }

    return urls;
  }

  getAccessHistory(pattern = null, limit = 100) {
    let entries = Array.from(this._accessHistory.values());

    if (pattern) {
      const regex = new RegExp(pattern);
      entries = entries.filter(e => regex.test(e.key));
    }

    return entries
      .sort((a, b) => b.accessCount - a.accessCount)
      .slice(0, limit);
  }

  clearAccessHistory() {
    const count = this._accessHistory.size;
    this._accessHistory.clear();
    return count;
  }

  _startCleanupInterval() {
    if (this.checkPeriod > 0) {
      this._cleanupInterval = setInterval(() => {
        this._cleanupExpired();
      }, this.checkPeriod * 1000);
      this._cleanupInterval.unref();
    }
  }

  _cleanupExpired() {
    const expiredKeys = [];
    for (const [key, entry] of this._cache) {
      if (entry.isExpired()) {
        expiredKeys.push(key);
      }
    }
    expiredKeys.forEach(key => this.delete(key));
  }

  stopCleanup() {
    if (this._cleanupInterval) {
      clearInterval(this._cleanupInterval);
    }
  }
}

module.exports = Cache;
