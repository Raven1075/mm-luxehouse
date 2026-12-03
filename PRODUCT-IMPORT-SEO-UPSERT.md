# Product CSV import: append, update and SEO fields

The Products page import accepts the current product export, the expanded import template, and the SEO spreadsheet CSV.

## Matching and write behaviour
- A row with a Database product ID updates that product.
- Otherwise, a row with a SKU updates the matching product.
- A row with neither identifier is treated as a new product and receives a generated SKU.
- The same product identifier must appear only once in a single file.
- Existing product IDs, legacy numbers, order history, and unrelated catalogue fields are preserved on updates.
- SEO-only columns can be imported without changing prices, images, stock, variants, or availability.
- Full product exports can be re-imported; included fields are updated and omitted fields are left unchanged.
- Rows are processed independently. Valid rows are saved even if another row fails.

## SEO columns
`SEO slug` / `URL slug`, `SEO title`, `Meta description`, `Focus keyword`, `Secondary keywords`, `SEO description`, and `Image alt text` are supported. Secondary keywords accept a JSON array or pipe-separated values. The canonical path column is informational and is not written to the product record.

## Import feedback
The admin shows created, updated, and failed counts, plus row numbers and reasons for failures. Correct failed rows and upload again; successful rows do not need to be re-imported unless they are being intentionally updated.

## Safety
The importer matches existing products by SKU or database ID rather than name alone. It does not delete products. It checks slug and SKU conflicts before saving a row. Imports are limited to 200 rows per upload and 2 MB per CSV.

## Large import request fix

The admin now sends CSV imports as raw `text/csv` instead of wrapping the entire file in a JSON object. This avoids the Express JSON parser rejecting larger CSV files before the import route receives them. The backend JSON parser limit is 5 MB for SEO JSON bulk imports, and oversized requests return a clear JSON 413 message. The admin import UI displays the returned error instead of a blank `Null` response.
