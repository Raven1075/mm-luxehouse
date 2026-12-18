const API_ORIGIN = 'https://api.mmluxe.co.ke';
const PRODUCT_PATH = /^\/products\/([^/]+)\/?$/i;
const SOCIAL_CRAWLER = /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|googlebot|bingbot/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' || request.method === 'HEAD') {
      const match = url.pathname.match(PRODUCT_PATH);
      if (match) {
        const userAgent = request.headers.get('user-agent') || '';

        // Social/search crawlers need the backend-rendered product metadata.
        // Forward only crawler requests to the existing Render API route.
        if (SOCIAL_CRAWLER.test(userAgent)) {
          const apiUrl = new URL(`${url.pathname}${url.search}`, API_ORIGIN);
          const headers = new Headers(request.headers);
          headers.set('host', new URL(API_ORIGIN).host);
          return fetch(new Request(apiUrl, {
            method: request.method,
            headers,
            redirect: 'manual'
          }));
        }

        // Serve the product-detail document internally. The visitor's URL
        // remains /products/<slug>, allowing product.js to read the slug.
        const documentUrl = new URL('/product.html', url.origin);
        return env.ASSETS.fetch(new Request(documentUrl, request));
      }
    }

    return env.ASSETS.fetch(request);
  }
};
