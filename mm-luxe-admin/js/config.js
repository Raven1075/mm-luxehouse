// Production domains. The admin never calls the Render service hostname directly.
(function () {
  'use strict';
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  window.MM_CONFIG = {
    apiBase: isLocal ? `${window.location.protocol}//${window.location.hostname}:3000` : 'https://api.mmluxe.co.ke',
    storefrontBase: isLocal ? 'http://localhost:3000' : 'https://mmluxe.co.ke'
  };
})();
