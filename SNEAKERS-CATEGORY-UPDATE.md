# Sneakers category and storefront update

## What changed

- Fixed the category-list endpoint so it no longer deletes empty custom categories during a normal read. Newly created categories now remain available after the admin page refreshes.
- The admin category endpoint provisions a top-level **Sneakers** category with starter attributes for brand, sneaker type, size, colour, material, and audience. Existing custom sneaker attributes are preserved.
- Added Sneakers to the storefront navigation and homepage collection sections.
- Added the dedicated `products.html?collection=sneakers` collection, with filters for brand, sneaker type, size, colour, material, audience, and price where values exist.
- Sneaker classification is kept separate from Timepieces and Scents; generic products whose description merely mentions sneakers are not automatically placed in the Sneakers collection.

## Deployment

1. Deploy the updated root service (backend + frontend) to Render.
2. Deploy the updated `mm-luxe-admin` directory to the separate Admin service.
3. Open Admin → Categories once. The Sneakers category is provisioned automatically if it does not already exist.
4. Open Admin → Products, add a sneaker, and select **Sneakers** as its category. Complete the sneaker attributes and save.
5. Check the storefront navigation, homepage Sneakers section, and `products.html?collection=sneakers`.

No manual database migration is required. The category is created idempotently when the admin categories endpoint is loaded.

## Validation

- JavaScript syntax checks passed for modified backend, storefront, and admin scripts.
- Storefront collection classification tests passed (4/4).
- The full test suite was not run because this ZIP does not include `node_modules`; run `npm ci` followed by `npm test` in the project environment before production deployment.
