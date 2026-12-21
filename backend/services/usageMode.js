'use strict';

// Usage modes a user can pick: private household budget or a small business.
const USAGE_MODES = ['household', 'business'];

function isValidUsageMode(value) {
  return typeof value === 'string' && USAGE_MODES.includes(value);
}

module.exports = { USAGE_MODES, isValidUsageMode };
