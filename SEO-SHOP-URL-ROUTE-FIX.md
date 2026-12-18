# Shop, Timepieces, Scents and Sneakers URL Fix

Canonical catalogue URLs:
- `/products` — full shop catalogue
- `/products?collection=timepieces` — timepieces
- `/products?collection=scents` — perfumes and scents
- `/products?collection=sneakers` — sneakers

The Cloudflare Worker serves `products.html` internally for all canonical catalogue URLs, keeping the public URL unchanged. Each collection receives its own title, description, canonical URL and Open Graph URL.

Permanent 301 aliases are also provided for `/timepieces`, `/watches`, `/scents`, `/perfumes`, `/fragrances` and `/sneakers` (including singular variants), mapping them to the canonical `/products?collection=...` URL. Query aliases such as `collection=perfumes` and `collection=watches` are normalized to `scents` and `timepieces` respectively. Legacy `/products.html` redirects to `/products` while preserving the selected collection.

Deploy the frontend Worker to Cloudflare. No backend changes are required.
