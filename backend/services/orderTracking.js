'use strict';

function normalizeOrderNumber(value) {
  const raw = typeof value === 'string' ? value.trim().toUpperCase().slice(0, 32) : '';
  const compact = raw.replace(/[\s-]/g, '');
  if (/^MM[A-Z0-9]{11}$/.test(compact)) {
    return `MM-${compact.slice(2, 8)}-${compact.slice(8)}`;
  }
  return raw;
}

module.exports = { normalizeOrderNumber };
