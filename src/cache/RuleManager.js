const Cache = require('./Cache');

class RuleManager {
  constructor(rules = []) {
    this._rules = [];
    this.loadRules(rules);
  }

  loadRules(rules) {
    this._rules = [];
    rules.forEach(rule => this.addRule(rule));
  }

  addRule(rule) {
    const validatedRule = this._validateRule(rule);
    if (validatedRule) {
      this._rules.push(validatedRule);
      return true;
    }
    return false;
  }

  removeRule(index) {
    if (index >= 0 && index < this._rules.length) {
      this._rules.splice(index, 1);
      return true;
    }
    return false;
  }

  removeRuleByPattern(pattern) {
    const initialLength = this._rules.length;
    this._rules = this._rules.filter(rule => rule.pattern.toString() !== new RegExp(pattern).toString());
    return initialLength - this._rules.length;
  }

  getRules() {
    return this._rules.map(rule => ({
      pattern: rule.pattern.source,
      method: rule.method,
      ttl: rule.ttl,
      keyStrategy: rule.keyStrategy,
      tags: [...rule.tags],
      enabled: rule.enabled
    }));
  }

  matchRule(req) {
    const url = req.originalUrl || req.url;
    const method = req.method;

    for (let i = this._rules.length - 1; i >= 0; i--) {
      const rule = this._rules[i];
      if (!rule.enabled) continue;

      const methodMatch = rule.method === '*' || rule.method.toUpperCase() === method.toUpperCase();
      const patternMatch = rule.pattern.test(url);

      if (methodMatch && patternMatch) {
        return rule;
      }
    }

    return null;
  }

  generateCacheKey(rule, req) {
    return Cache.generateKey(rule.keyStrategy, req);
  }

  _validateRule(rule) {
    if (!rule.pattern) {
      console.error('Rule validation failed: pattern is required');
      return null;
    }

    let regex;
    try {
      regex = new RegExp(rule.pattern);
    } catch (e) {
      console.error(`Rule validation failed: invalid pattern ${rule.pattern}`, e.message);
      return null;
    }

    return {
      pattern: regex,
      method: rule.method || 'GET',
      ttl: rule.ttl || 300,
      keyStrategy: rule.keyStrategy || 'url',
      tags: rule.tags || [],
      enabled: rule.enabled !== false
    };
  }

  updateRule(index, updates) {
    if (index < 0 || index >= this._rules.length) {
      return false;
    }

    const existingRule = this._rules[index];
    const mergedRule = {
      ...existingRule,
      ...updates,
      pattern: updates.pattern ? new RegExp(updates.pattern) : existingRule.pattern
    };

    const validatedRule = this._validateRule({
      ...mergedRule,
      pattern: mergedRule.pattern.source
    });

    if (validatedRule) {
      this._rules[index] = validatedRule;
      return true;
    }

    return false;
  }

  enableRule(index) {
    if (index >= 0 && index < this._rules.length) {
      this._rules[index].enabled = true;
      return true;
    }
    return false;
  }

  disableRule(index) {
    if (index >= 0 && index < this._rules.length) {
      this._rules[index].enabled = false;
      return true;
    }
    return false;
  }

  clearRules() {
    this._rules = [];
  }
}

module.exports = RuleManager;
