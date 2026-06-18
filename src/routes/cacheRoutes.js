const express = require('express');

function createCacheRoutes(cache, ruleManager, cacheWarmer, cacheRefresher) {
  const router = express.Router();
  router.use(express.json());

  router.get('/stats', (req, res) => {
    const stats = cache.getStats();
    res.json({
      success: true,
      data: stats
    });
  });

  router.post('/stats/reset', (req, res) => {
    cache.resetStats();
    res.json({
      success: true,
      message: 'Statistics reset successfully'
    });
  });

  router.get('/keys', (req, res) => {
    const { pattern } = req.query;
    const keys = cache.getKeys(pattern);
    res.json({
      success: true,
      data: {
        count: keys.length,
        keys
      }
    });
  });

  router.get('/entries', (req, res) => {
    const { pattern } = req.query;
    const entries = cache.getEntries(pattern);
    res.json({
      success: true,
      data: {
        count: entries.length,
        entries
      }
    });
  });

  router.get('/entry/:key', (req, res) => {
    const { key } = req.params;
    const entry = cache.peek(decodeURIComponent(key));

    if (!entry) {
      return res.status(404).json({
        success: false,
        message: 'Cache entry not found'
      });
    }

    res.json({
      success: true,
      data: entry
    });
  });

  router.get('/top-urls', (req, res) => {
    const { limit = 20, pattern } = req.query;
    const topUrls = cache.getTopUrls(parseInt(limit), pattern);
    res.json({
      success: true,
      data: {
        count: topUrls.length,
        topUrls
      }
    });
  });

  router.get('/access-history', (req, res) => {
    const { pattern, limit = 100 } = req.query;
    const history = cache.getAccessHistory(pattern, parseInt(limit));
    res.json({
      success: true,
      data: {
        count: history.length,
        history
      }
    });
  });

  router.delete('/access-history', (req, res) => {
    const count = cache.clearAccessHistory();
    res.json({
      success: true,
      message: `Cleared ${count} access history entries`
    });
  });

  router.delete('/clear', (req, res) => {
    const count = cache.clear();
    res.json({
      success: true,
      message: `Cleared ${count} cache entries`
    });
  });

  router.delete('/key/:key', (req, res) => {
    const { key } = req.params;
    const decodedKey = decodeURIComponent(key);
    const deleted = cache.delete(decodedKey);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Cache key not found'
      });
    }

    res.json({
      success: true,
      message: `Cache key "${decodedKey}" deleted successfully`
    });
  });

  router.delete('/pattern', (req, res) => {
    const { pattern } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Pattern is required'
      });
    }

    const count = cache.deleteByPattern(pattern);
    res.json({
      success: true,
      message: `Deleted ${count} cache entries matching key pattern "${pattern}"`
    });
  });

  router.delete('/path-pattern', (req, res) => {
    const { pattern } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Path pattern is required'
      });
    }

    const count = cache.deleteByPathPattern(pattern);
    res.json({
      success: true,
      message: `Deleted ${count} cache entries matching URL path pattern "${pattern}"`
    });
  });

  router.delete('/tag/:tag', (req, res) => {
    const { tag } = req.params;
    const count = cache.deleteByTag(decodeURIComponent(tag));

    res.json({
      success: true,
      message: `Deleted ${count} cache entries with tag "${tag}"`
    });
  });

  router.delete('/tags', (req, res) => {
    const { tags } = req.body;

    if (!tags || !Array.isArray(tags)) {
      return res.status(400).json({
        success: false,
        message: 'Tags array is required'
      });
    }

    const count = cache.deleteByTags(tags);
    res.json({
      success: true,
      message: `Deleted ${count} cache entries with tags: ${tags.join(', ')}`
    });
  });

  router.get('/rules', (req, res) => {
    const rules = ruleManager.getRules();
    res.json({
      success: true,
      data: {
        count: rules.length,
        rules
      }
    });
  });

  router.post('/rules', (req, res) => {
    const rule = req.body;

    if (!rule.pattern) {
      return res.status(400).json({
        success: false,
        message: 'Rule pattern is required'
      });
    }

    const added = ruleManager.addRule(rule);

    if (!added) {
      return res.status(400).json({
        success: false,
        message: 'Invalid rule format'
      });
    }

    res.json({
      success: true,
      message: 'Rule added successfully',
      data: ruleManager.getRules()
    });
  });

  router.put('/rules/:index', (req, res) => {
    const { index } = req.params;
    const updates = req.body;

    const updated = ruleManager.updateRule(parseInt(index), updates);

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Rule not found or invalid updates'
      });
    }

    res.json({
      success: true,
      message: `Rule ${index} updated successfully`,
      data: ruleManager.getRules()
    });
  });

  router.delete('/rules/:index', (req, res) => {
    const { index } = req.params;
    const removed = ruleManager.removeRule(parseInt(index));

    if (!removed) {
      return res.status(404).json({
        success: false,
        message: 'Rule not found'
      });
    }

    res.json({
      success: true,
      message: `Rule ${index} deleted successfully`,
      data: ruleManager.getRules()
    });
  });

  router.post('/rules/:index/enable', (req, res) => {
    const { index } = req.params;
    const enabled = ruleManager.enableRule(parseInt(index));

    if (!enabled) {
      return res.status(404).json({
        success: false,
        message: 'Rule not found'
      });
    }

    res.json({
      success: true,
      message: `Rule ${index} enabled successfully`
    });
  });

  router.post('/rules/:index/disable', (req, res) => {
    const { index } = req.params;
    const disabled = ruleManager.disableRule(parseInt(index));

    if (!disabled) {
      return res.status(404).json({
        success: false,
        message: 'Rule not found'
      });
    }

    res.json({
      success: true,
      message: `Rule ${index} disabled successfully`
    });
  });

  router.post('/warmup', async (req, res) => {
    const { urls } = req.body;

    try {
      const result = await cacheWarmer.warmup(urls);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Warmup failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/top-urls', async (req, res) => {
    const { limit = 50, pattern } = req.body;

    try {
      const result = await cacheWarmer.warmupTopUrls(parseInt(limit), pattern);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Top URLs warmup failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/rule/:index', async (req, res) => {
    const { index } = req.params;
    const { urls = [] } = req.body;

    try {
      const result = await cacheWarmer.warmupByRuleIndex(parseInt(index), urls);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Warmup by rule failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/tags', async (req, res) => {
    const { tags, urls } = req.body;

    if (!tags || !Array.isArray(tags)) {
      return res.status(400).json({
        success: false,
        message: 'Tags array is required'
      });
    }

    try {
      const result = await cacheWarmer.warmupByTags(tags, urls || []);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Warmup by tags failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/pattern', async (req, res) => {
    const { pattern, urls } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Pattern is required'
      });
    }

    try {
      const result = await cacheWarmer.warmupByPattern(pattern, urls || []);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Warmup by pattern failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/path-pattern', async (req, res) => {
    const { pattern, urls } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Path pattern is required'
      });
    }

    try {
      const result = await cacheWarmer.warmupByPathPattern(pattern, urls || []);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Warmup by path pattern failed',
        error: error.message
      });
    }
  });

  router.post('/warmup/all', async (req, res) => {
    const { urls = [] } = req.body;

    try {
      const result = await cacheWarmer.warmupAll(urls);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Full warmup failed',
        error: error.message
      });
    }
  });

  router.get('/warmup/urls', (req, res) => {
    const urls = cacheWarmer.getWarmupUrls();
    res.json({
      success: true,
      data: {
        count: urls.length,
        urls
      }
    });
  });

  router.post('/warmup/urls', (req, res) => {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'URL is required'
      });
    }

    const added = cacheWarmer.addWarmupUrl(url);

    if (!added) {
      return res.status(400).json({
        success: false,
        message: 'URL already exists in warmup list'
      });
    }

    res.json({
      success: true,
      message: `URL "${url}" added to warmup list`,
      data: cacheWarmer.getWarmupUrls()
    });
  });

  router.delete('/warmup/urls', (req, res) => {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'URL is required'
      });
    }

    const removed = cacheWarmer.removeWarmupUrl(url);

    if (!removed) {
      return res.status(404).json({
        success: false,
        message: 'URL not found in warmup list'
      });
    }

    res.json({
      success: true,
      message: `URL "${url}" removed from warmup list`,
      data: cacheWarmer.getWarmupUrls()
    });
  });

  router.post('/warmup/auto/start', (req, res) => {
    const { interval } = req.body;
    const started = cacheWarmer.startAutoWarmup(interval);

    if (!started) {
      return res.status(400).json({
        success: false,
        message: 'Invalid interval or auto warmup disabled'
      });
    }

    res.json({
      success: true,
      message: `Auto warmup started with interval ${cacheWarmer.autoWarmupInterval} seconds (warming top URLs)`
    });
  });

  router.post('/warmup/auto/stop', (req, res) => {
    cacheWarmer.stopAutoWarmup();
    res.json({
      success: true,
      message: 'Auto warmup stopped'
    });
  });

  router.get('/warmup/status', (req, res) => {
    res.json({
      success: true,
      data: {
        isWarming: cacheWarmer.isWarming(),
        autoWarmup: cacheWarmer.autoWarmup,
        autoWarmupInterval: cacheWarmer.autoWarmupInterval,
        warmupUrls: cacheWarmer.getWarmupUrls(),
        topUrlWarmupLimit: cacheWarmer.topUrlWarmupLimit
      }
    });
  });

  router.post('/refresh/key/:key', async (req, res) => {
    const { key } = req.params;
    const { force } = req.query;
    const decodedKey = decodeURIComponent(key);

    try {
      const result = await cacheRefresher.refreshByKey(decodedKey, force === 'true');
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/url', async (req, res) => {
    const { url, force } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'URL is required'
      });
    }

    try {
      const result = await cacheRefresher.refreshByUrl(url, force === true);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by URL failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/rule/:index', async (req, res) => {
    const { index } = req.params;
    const { urls = [] } = req.body;

    try {
      const result = await cacheRefresher.refreshByRuleIndex(parseInt(index), urls);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by rule failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/top-urls', async (req, res) => {
    const { limit = 50, pattern } = req.body;

    try {
      const result = await cacheRefresher.refreshTopUrls(parseInt(limit), pattern);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Top URLs refresh failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/pattern', async (req, res) => {
    const { pattern, urls } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Pattern is required'
      });
    }

    try {
      const result = await cacheRefresher.refreshByPattern(pattern, urls || []);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by pattern failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/path-pattern', async (req, res) => {
    const { pattern, urls } = req.body;

    if (!pattern) {
      return res.status(400).json({
        success: false,
        message: 'Path pattern is required'
      });
    }

    try {
      const result = await cacheRefresher.refreshByPathPattern(pattern, urls || []);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by path pattern failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/tag/:tag', async (req, res) => {
    const { tag } = req.params;

    try {
      const result = await cacheRefresher.refreshByTag(decodeURIComponent(tag));
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by tag failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/tags', async (req, res) => {
    const { tags } = req.body;

    if (!tags || !Array.isArray(tags)) {
      return res.status(400).json({
        success: false,
        message: 'Tags array is required'
      });
    }

    try {
      const result = await cacheRefresher.refreshByTags(tags);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh by tags failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/all', async (req, res) => {
    const { urls = [] } = req.body;

    try {
      const result = await cacheRefresher.refreshAll(urls);
      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Refresh all failed',
        error: error.message
      });
    }
  });

  router.post('/refresh/background/:key', (req, res) => {
    const { key } = req.params;
    const decodedKey = decodeURIComponent(key);
    const result = cacheRefresher.backgroundRefresh(decodedKey);

    res.json({
      success: true,
      data: result
    });
  });

  router.post('/refresh/background-url', (req, res) => {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: 'URL is required'
      });
    }

    const result = cacheRefresher.backgroundRefreshByUrl(url);

    res.json({
      success: true,
      data: result
    });
  });

  router.get('/refresh/status', (req, res) => {
    const { key } = req.query;
    const isRefreshing = key ?
      cacheRefresher.isRefreshing(decodeURIComponent(key)) :
      cacheRefresher.isRefreshing();

    res.json({
      success: true,
      data: {
        isRefreshing,
        refreshingCount: cacheRefresher.getRefreshingCount()
      }
    });
  });

  return router;
}

module.exports = createCacheRoutes;
