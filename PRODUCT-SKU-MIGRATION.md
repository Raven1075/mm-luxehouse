# Product SKU integration

- New products created in Admin and spreadsheet imports receive an automatically generated `MMLH-<category>-<random>` SKU.
- Existing products receive SKUs through the one-time migration command below.
- The numeric `legacyId` remains unchanged for existing product URLs, cart entries, order history, and inventory references. It is an internal compatibility key, not the displayed product code.

## Deployment

1. Deploy the combined Backend + Storefront service and the Admin Static Site.
2. After the backend deployment is live, run this command once from the project root in a shell with the production `MONGODB_URI` configured:

   `npm run migrate:product-codes`

3. Confirm the migration reports the number of SKUs assigned. Re-running it is safe; products that already have a SKU are skipped.

No existing product records, orders, or numeric IDs are deleted or renumbered.
