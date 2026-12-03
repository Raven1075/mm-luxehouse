# M&M Luxe House SEO implementation

## Product SEO fields

The Product model now supports:

- `slug` — stable, unique product URL identifier
- `seoTitle` — search title (maximum 70 characters)
- `metaDescription` — search snippet (maximum 170 characters)
- `focusKeyword` — primary target phrase
- `secondaryKeywords` — up to 12 supporting phrases
- `seoDescription` — search-focused product description
- `imageAltText` — descriptive main product image alternative text

Existing products receive empty defaults for the new SEO fields. Existing IDs, SKUs, prices, stock, images, variants, orders and other product data are not migrated or replaced by this code change.

## Export and bulk update

Use the authenticated admin catalogue export:

`GET /api/admin/catalogue/products/export.csv`

The CSV now includes the database product ID and all SEO fields. Keep the database ID unchanged when preparing updates.

Apply SEO-only updates through the authenticated endpoint:

`PATCH /api/admin/catalogue/products/seo/bulk`

JSON body shape:

```json
{
  "updates": [
    {
      "id": "PRODUCT_MONGODB_OBJECT_ID",
      "slug": "brand-model-colour-watch",
      "seoTitle": "Brand Model Watch in Kenya | M&M Luxe House",
      "metaDescription": "Shop the Brand Model watch at M&M Luxe House. Kenya-wide delivery available.",
      "focusKeyword": "Brand Model watch Kenya",
      "secondaryKeywords": ["men's watch Kenya", "stainless steel watch"],
      "seoDescription": "A detailed, accurate description of this product...",
      "imageAltText": "Brand Model watch with a stainless steel bracelet and black dial"
    }
  ]
}
```

The endpoint validates all rows before applying updates. It only writes SEO fields and the slug; it does not overwrite product descriptions, images, prices, stock, variants, SKUs or order history. It rejects duplicate slugs and products outside the signed-in administrator's data scope.

## Storefront SEO output

- Product links use `product.html?slug=...`; legacy `?id=...` links continue to resolve.
- Product pages set their title, meta description, canonical URL, Open Graph and Twitter metadata from the product record.
- Product pages emit Schema.org `Product` and `Offer` JSON-LD with KES pricing, product images, SKU/brand when present, live availability, and the store as seller.
- Product pages emit `BreadcrumbList` JSON-LD; the homepage, catalogue, and product pages identify the `Organization`, physical `Store`, and `WebSite`.
- Structured data does not invent ratings or reviews; add review markup only after genuine customer reviews are collected and displayed.
- The backend serves a live sitemap at `https://api.mmluxe.co.ke/api/seo/sitemap.xml`.
- `frontend/robots.txt` points crawlers to that sitemap.
- `/share/product/:id` remains compatible with numeric product IDs and now uses SEO metadata and the canonical slug URL for social previews.

## Deployment

Deploy the updated backend and frontend together. Confirm `STOREFRONT_BASE_URL=https://mmluxe.co.ke` is set on the backend (this is also the default). Then open the sitemap URL and verify that it returns XML and contains the active catalogue product URLs. Submit `https://api.mmluxe.co.ke/api/seo/sitemap.xml` in Google Search Console.

SEO text has not yet been generated or written to live products. That happens after exporting the final catalogue and reviewing its product names, brands, categories, descriptions, images and variants.

After deployment, test a representative product URL with the [Google Rich Results Test](https://search.google.com/test/rich-results). Confirm that Google detects Product snippets and Breadcrumbs where eligible. Then use Search Console URL Inspection and request a live test. Eligibility does not guarantee that Google will display a rich result. The sitemap XML issue is a separate pre-launch item and must also be resolved before sitemap submission.


## Updated product import template

The Admin Products page downloads a CSV template containing all product and SEO columns. The watch and perfume example rows include sample SEO slugs, titles, meta descriptions, focus keywords, multiple secondary keywords, SEO descriptions and image alt text. Replace the sample rows with real product data before importing.

For `secondaryKeywords`, enter multiple phrases in one quoted CSV cell, separated by commas, semicolons, pipes or line breaks. Example: `"watch, timepiece, Curren, men's wristwatch, luxury watch"`. The importer stores up to 12 unique phrases per product.
