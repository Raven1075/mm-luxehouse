const API_ORIGIN = 'https://api.mmluxe.co.ke';
const PRODUCT_PATH = /^\/products\/([^/]+)\/?$/i;
const SOCIAL_CRAWLER = /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|googlebot|bingbot/i;

async function serveProductDocument(request, env) {
  const documentUrl = new URL('/product.html', request.url);
  const documentRequest = new Request(documentUrl, {
    method: request.method,
    headers: request.headers,
    redirect: 'manual'
  });
  return env.ASSETS.fetch(documentRequest);
}

async function serveCrawlerPreview(request) {
  const incomingUrl = new URL(request.url);
  const apiUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, API_ORIGIN);
  const apiRequest = new Request(apiUrl, {
    method: request.method,
    headers: request.headers,
    redirect: 'manual'
  });

  try {
    const response = await fetch(apiRequest);
    // If the API cannot generate a preview, fall back to the normal product page.
    if (response.status >= 500) return null;
    return response;
  } catch (_) {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' || request.method === 'HEAD') {
      // Serve the storefront homepage for the root URL without redirecting.
      // This is required because html_handling is set to 'none'.
      if (url.pathname === '/') {
        const homepageUrl = new URL('/index.html', request.url);
        const homepageRequest = new Request(homepageUrl, {
          method: request.method,
          headers: request.headers,
          redirect: 'manual'
        });
        return env.ASSETS.fetch(homepageRequest);
      }

      const match = url.pathname.match(PRODUCT_PATH);
      if (match) {
        const userAgent = request.headers.get('user-agent') || '';

        if (SOCIAL_CRAWLER.test(userAgent)) {
          const preview = await serveCrawlerPreview(request);
          if (preview) return preview;
        }

        // Internal asset fetch: the visitor's address remains /products/<slug>.
        return serveProductDocument(request, env);
      }
    }

    // All other storefront requests continue through the static asset service.
    return env.ASSETS.fetch(request);
  }
};
