# Renumber existing products with new SKUs

This migration assigns a freshly generated SKU to **every** product, including products that already have an SKU.

It does not change MongoDB `_id`, `legacyId`, product slugs, product URLs, order records, cart identifiers, images, prices, stock, descriptions, or categories. `legacyId` remains the internal compatibility key used by existing storefront and order flows; the storefront and Admin display the SKU as the product code.

## Before applying

1. Back up the MongoDB database.
2. In the project root `.env`, verify `MONGODB_URI` points to the intended database. For a local test, use your local database URI, not the Render production URI.
3. From the project root, install dependencies if needed: `npm install`.
4. Run a preview first:

   ```bash
   npm run migrate:product-codes
   ```

   This is a dry run. It previews newly generated codes and does not modify products.

5. When the preview is satisfactory, apply the changes:

   ```bash
   npm run migrate:product-codes -- --apply
   ```

The migration processes all products and checks generated SKUs for uniqueness within each shop scope. It is not intended to be run while administrators are creating or importing products. Take a backup first.

## Deployment

Deploy the updated combined Backend + Storefront service and the Admin Static Site. Run the migration once against the intended database after taking a backup. Do not run the production migration with a local `.env` that points to production unless that is explicitly intended.
