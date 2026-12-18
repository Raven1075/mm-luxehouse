# SEO legacy URL and product-preview update — 18 Dec 2026

## Changes
- Product canonical URLs and Product JSON-LD now use `https://mmluxe.co.ke/products/<slug>`.
- Added a database-backed legacy URL resolver at `/api/seo/legacy-product`.
- The Cloudflare Worker returns permanent HTTP 301 redirects for old storefront URLs such as `/product.html?slug=...`, `/product.html?id=...`, `/product/<id>`, and `/share/product/<id>` when the product still exists.
- Legacy API `/share/product/<id>` links now redirect browsers with HTTP 301; crawler requests continue to receive product Open Graph metadata with the current canonical URL.
- Homepage and catalogue Open Graph/Twitter preview images now use product photography (`hero-watch.webp`). Store structured data uses the product image while Organization `logo` remains the actual brand logo.
- Product-specific social previews continue to use each product's own catalogue image.
- Existing sitemap output already uses `/products/<slug>` URLs and remains the canonical sitemap.

## Deployment
1. Deploy the full project to the GitHub production branch as usual.
2. Allow Cloudflare to deploy the updated storefront Worker.
3. Allow Render to deploy the updated backend API (required for the new legacy URL resolver and updated SEO metadata service).
4. Confirm the sitemap at `https://api.mmluxe.co.ke/api/seo/sitemap.xml` lists `/products/<slug>` URLs.
5. In Google Search Console, submit/refresh that sitemap and use URL Inspection on a few new product URLs to request indexing. Google will replace old results as it recrawls; this is not instantaneous.

## Redirect behavior
- Existing, active products resolve to a 301 destination on the storefront domain.
- Unknown, deleted, or archived products return 404 rather than redirecting to an unrelated item.
- The Organization logo remains the logo in structured data; product photography is used for page previews and the Store image.
