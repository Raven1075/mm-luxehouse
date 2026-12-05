# M&M Luxe House — Prelaunch fixes, Round 2

## Included

- Fixed inventory reservation for legacy products whose `stockQuantity` is `null` or absent. Such products remain untracked instead of incorrectly failing checkout as out of stock.
- Added schema validation so tracked stock quantities must be non-negative whole numbers.
- Added a read-only MongoDB catalogue audit command: `npm run audit:catalogue`.
- The audit checks duplicate SKUs/slugs, missing SKU/slug, unresolved categories, missing primary images, duplicate gallery images, image count limits, invalid product/variant prices, and invalid stock values. It reports untracked stock separately; untracked stock is not automatically treated as an error.
- Added unit tests for catalogue audit rules and tracked/untracked inventory classification.

## Run the catalogue audit

Set `MONGODB_URI` in the environment (do not commit it), then run:

```bash
npm run audit:catalogue
```

The command reads storefront products only (`shopId: null`) and does not modify records. It exits with status 2 if it finds catalogue errors, 1 if it cannot connect/run, and 0 when no errors are found. Warnings such as missing SKUs are reported separately.

## Verification performed in the packaging environment

- Catalogue audit unit tests: passed.
- Inventory rule unit tests: passed.
- Product SKU unit test: passed.
- Syntax checks: passed.
- Full backend suite and live database audit were not run: dependencies were not installed in this packaging environment and no database credentials were supplied.

## Still requires live configuration/testing

- Run the read-only catalogue audit against the production database and review the report before making any data corrections.
- Verify product image URLs and product/variant pricing in the live storefront.
- Verify tracked stock values against actual physical stock counts.
