const API_ORIGIN = 'https://api.mmluxe.co.ke';
const PRODUCT_PATH = /^\/products\/([^/]+)\/?$/i;
const CATALOGUE_PATH = /^\/products\/?$/i;
const COLLECTION_ALIASES = {
  timepieces: 'timepieces', timepiece: 'timepieces', watches: 'timepieces', watch: 'timepieces',
  scents: 'scents', scent: 'scents', perfumes: 'scents', perfume: 'scents', fragrances: 'scents',
  sneakers: 'sneakers', sneaker: 'sneakers',
};
const SOCIAL_CRAWLER = /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|googlebot|bingbot/i;
const LEGACY_PRODUCT_PATH = /^\/share\/product\/([^/]+)\/?$/i;

async function serveCatalogueDocument(request, env) {
  const incoming = new URL(request.url);
  const assetUrl = new URL(`/products.html${incoming.search}`, request.url);
  const assetRequest = new Request(assetUrl, {
    method: request.method,
    headers: request.headers,
    redirect: 'manual'
  });
  const response = await env.ASSETS.fetch(assetRequest);
  if (!response.ok || request.method === 'HEAD') return response;

  const requestedCollection = (incoming.searchParams.get('collection') || '').toLowerCase();
  const collection = COLLECTION_ALIASES[requestedCollection] || '';
  const canonicalUrl = new URL('https://mmluxe.co.ke/products');
  if (collection) canonicalUrl.searchParams.set('collection', collection);
  else {
    for (const [key, value] of incoming.searchParams) {
      if (key !== 'collection') canonicalUrl.searchParams.append(key, value);
    }
  }
  const canonical = canonicalUrl.toString();
  let title = 'Shop | M&M Luxe House';
  let description = 'Shop the M&M Luxe House curated catalogue in Kenya: refined timepieces, signature scents and sneakers.';
  if (collection === 'timepieces') {
    title = 'Timepieces | M&M Luxe House';
    description = 'Shop curated watches and timepieces at M&M Luxe House Kenya. Discover refined styles for every day.';
  } else if (collection === 'scents') {
    title = 'Perfumes | M&M Luxe House';
    description = 'Explore signature perfumes and scents at M&M Luxe House Kenya.';
  } else if (collection === 'sneakers') {
    title = 'Sneakers | M&M Luxe House';
    description = 'Shop sneakers at M&M Luxe House Kenya, with Kenya-wide delivery.';
  }

  let html = await response.text();
  let categoryIntro = '';
  if (collection === 'timepieces') {
    categoryIntro = `<section class="page-heading seo-collection-intro"><p class="eyebrow">M&amp;M LUXE HOUSE · KENYA</p><h1>Shop Watches &amp; Timepieces in Kenya</h1><p>Explore watches and timepieces at M&amp;M Luxe House. Discover everyday watches, statement designs, dress watches and chronographs, with product details, available styles and Kenya-wide delivery.</p><p>Browse <a href="/products?collection=scents">perfumes</a>, <a href="/products?collection=sneakers">sneakers</a> or the <a href="/products">full shop</a>.</p></section>`;
  } else if (collection === 'scents') {
    categoryIntro = `<section class="page-heading seo-collection-intro"><p class="eyebrow">M&amp;M LUXE HOUSE · KENYA</p><h1>Shop Perfumes &amp; Fragrances in Kenya</h1><p>Discover perfumes and fragrances at M&amp;M Luxe House. Explore scents for everyday wear, special occasions and gifting, with product descriptions and Kenya-wide delivery.</p><p>Browse <a href="/products?collection=timepieces">watches</a>, <a href="/products?collection=sneakers">sneakers</a> or the <a href="/products">full shop</a>.</p></section>`;
  } else if (collection === 'sneakers') {
    categoryIntro = `<section class="page-heading seo-collection-intro"><p class="eyebrow">M&amp;M LUXE HOUSE · KENYA</p><h1>Shop Sneakers in Kenya</h1><p>Explore sneakers at M&amp;M Luxe House, including casual everyday styles and statement footwear. Check product details, available sizes and options before ordering, with Kenya-wide delivery.</p><p>Browse <a href="/products?collection=timepieces">watches</a>, <a href="/products?collection=scents">perfumes</a> or the <a href="/products">full shop</a>.</p></section>`;
  }
  if (categoryIntro) {
    html = html.replace(/<section class="page-heading">[\s\S]*?<\/section>/i, categoryIntro);
    html = html.replace('</head>', `<meta name="robots" content="index,follow,max-image-preview:large"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description, url: canonical, isPartOf: { '@type': 'WebSite', name: 'M&M Luxe House', url: 'https://mmluxe.co.ke/' } }).replace(/</g, '\\u003c')}</script></head>`);
  }
  html = html
    .replace(/<link rel="canonical" href="[^"]*">/i, `<link rel="canonical" href="${canonical}">`)
    .replace(/<meta property="og:url" content="[^"]*">/i, `<meta property="og:url" content="${canonical}">`)
    .replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*">/i, `<meta name="description" content="${description}">`);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('content-type', 'text/html; charset=utf-8');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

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

    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/sitemap.xml') {
      // Keep the public sitemap on the storefront domain. The API responds with
      // cached/fallback XML during database reconnects rather than a 503.
      const sitemapUrl = new URL('/api/seo/sitemap.xml', API_ORIGIN);
      try {
        const sitemapResponse = await fetch(new Request(sitemapUrl, { method: request.method, headers: request.headers, redirect: 'follow' }));
        if (!sitemapResponse.ok) throw new Error(`Sitemap upstream returned ${sitemapResponse.status}`);
        const headers = new Headers(sitemapResponse.headers);
        headers.set('content-type', 'application/xml; charset=utf-8');
        headers.set('cache-control', 'public, max-age=300, s-maxage=600');
        return new Response(request.method === 'HEAD' ? null : sitemapResponse.body, { status: 200, headers });
      } catch (_) {
        const fallback = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://mmluxe.co.ke/</loc></url><url><loc>https://mmluxe.co.ke/products</loc></url><url><loc>https://mmluxe.co.ke/products?collection=timepieces</loc></url><url><loc>https://mmluxe.co.ke/products?collection=scents</loc></url><url><loc>https://mmluxe.co.ke/products?collection=sneakers</loc></url></urlset>`;
        return new Response(request.method === 'HEAD' ? null : fallback, { status: 200, headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=120', 'x-sitemap-source': 'worker-fallback' } });
      }
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      // Canonical shop routes: /products and all three catalogue collections.
      // Collection aliases are normalized to the storefront's canonical keys.
      // The physical document remains products.html, served internally by the Worker.
      const shortCollection = url.pathname.match(/^\/(timepieces|timepiece|watches|watch|scents|scent|perfumes|perfume|fragrances|sneakers|sneaker)\/?$/i);
      if (shortCollection) {
        const key = COLLECTION_ALIASES[shortCollection[1].toLowerCase()];
        const canonicalUrl = new URL('/products', request.url);
        canonicalUrl.searchParams.set('collection', key);
        return Response.redirect(canonicalUrl.toString(), 301);
      }

      if (CATALOGUE_PATH.test(url.pathname)) {
        if (url.pathname !== '/products') {
          const canonicalUrl = new URL('/products', request.url);
          canonicalUrl.search = url.search;
          return Response.redirect(canonicalUrl.toString(), 301);
        }
        const requested = (url.searchParams.get('collection') || '').toLowerCase();
        const normalized = COLLECTION_ALIASES[requested];
        if (requested && normalized && requested !== normalized) {
          const canonicalUrl = new URL('/products', request.url);
          canonicalUrl.searchParams.set('collection', normalized);
          for (const [key, value] of url.searchParams) if (key !== 'collection') canonicalUrl.searchParams.append(key, value);
          return Response.redirect(canonicalUrl.toString(), 301);
        }
        return serveCatalogueDocument(request, env);
      }

      // Permanently migrate old .html catalogue links while preserving filters/search.
      if (/^\/products\.html$/i.test(url.pathname)) {
        const canonicalUrl = new URL('/products', request.url);
        canonicalUrl.search = url.search;
        return Response.redirect(canonicalUrl.toString(), 301);
      }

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

      // Old Google results and shared links used /product.html?slug=..., /product/<id>,
      // or /share/product/<id>. Resolve them on the API and issue a real HTTP 301.
      const legacyPath = url.pathname.match(LEGACY_PRODUCT_PATH) || url.pathname.match(/^\/product\/([^/]+)\/?$/i);
      const legacyQuery = /^\/product\.html$/i.test(url.pathname) && (url.searchParams.has('slug') || url.searchParams.has('id') || url.searchParams.has('productId'));
      if (legacyPath || legacyQuery) {
        const apiUrl = new URL('/api/seo/legacy-product', API_ORIGIN);
        if (legacyPath) apiUrl.searchParams.set('id', decodeURIComponent(legacyPath[1]));
        else {
          for (const key of ['slug', 'id', 'productId']) if (url.searchParams.has(key)) apiUrl.searchParams.set(key, url.searchParams.get(key));
        }
        return fetch(new Request(apiUrl, { method: request.method, headers: request.headers, redirect: 'manual' }));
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
