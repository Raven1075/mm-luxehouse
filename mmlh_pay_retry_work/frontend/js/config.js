// Shared production API configuration for the Cloudflare-hosted storefront.
(function () {
  'use strict';
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const apiBase = isLocal
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : 'https://api.mmluxe.co.ke';
  const storefrontBase = isLocal ? window.location.origin : 'https://mmluxe.co.ke';
  window.MM_CONFIG = Object.assign({}, window.MM_CONFIG || {}, {
    apiBase,
    storefrontBase,
    apiUrl(path) {
      const base = String(this.apiBase || '').replace(/\/+$/, '');
      return new URL(String(path || '').startsWith('/') ? path : `/${path}`, `${base}/`).href;
    }
  });
})();
