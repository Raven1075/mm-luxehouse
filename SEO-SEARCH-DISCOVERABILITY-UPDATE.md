# SEO Search Discoverability Update

## What changed
- The XML sitemap now lists the canonical `/products` shop URL and the three canonical collection URLs: `timepieces`, `scents`, and `sneakers`.
- The sitemap continues to include every non-archived product with a slug, using its canonical `/products/{slug}` URL.
- Collection pages now return category-specific crawlable H1 and descriptive text, cross-links to the other collections, canonical/Open Graph metadata, and `CollectionPage` structured data.
- Googlebot and Bingbot product requests now receive server-rendered product name, description, image, price, canonical URL, and Product JSON-LD rather than a body containing only a product-name link.
- Product fallback breadcrumbs now link to `/products`, not the retired `/products.html` URL.

## Deployment
- Cloudflare: deploy the updated `frontend/index.js` Worker and assets.
- Render: deploy the updated `backend/server.js`, `backend/routes/seo.js`, and `backend/services/productSeo.js`.
- No database migration is required.

## After deployment
1. Open `https://api.mmluxe.co.ke/api/seo/sitemap.xml` and confirm it lists `/products`, all three collection URLs, and product slug URLs.
2. In Google Search Console, submit that sitemap and inspect the three collection URLs plus a sample of product URLs.
3. Request indexing for the collection pages and representative products. Google controls crawling, indexing, and ranking; inclusion in the sitemap does not guarantee a particular ranking or immediate appearance.
