# Checkout variation error fix

## Root cause

The storefront's old `variantFor()` helper dereferenced `product.variationsEnabled` and `product.variants` without checking that the product/configuration existed. `productPrice()` then fell back to the base product sale price when a selected variation could not be resolved. Checkout also rendered every localStorage cart row as if its product and price were valid. Old cart rows may use `model` rather than `variant`, and older catalogue rows may use `models` rather than `variants`.

## Changes

- Added shared defensive pricing/cart resolution helpers in `frontend/js/cart-pricing.js`.
- Made standard and variable product pricing explicit. Missing/unknown variation selections now return an invalid result rather than using the product base price.
- Kept compatibility with legacy `models` catalogue data and cart `model` values, including legacy options whose historical price is the product price.
- Preserved old cart records during catalogue refresh; malformed rows are shown for review instead of silently disappearing.
- Made cart drawer and checkout summary render each line independently. Invalid rows show an actionable message and do not crash the entire checkout.
- Blocked checkout and WhatsApp ordering while any cart row is invalid.
- Sent normalized, validated cart lines to the order API.
- Hardened server-side order building so enabled-but-unconfigured variations and variants without their own price are rejected. Server pricing remains authoritative.
- Added unit and order-builder regression tests.

## `getSelection` investigation

No `getSelection` call or reference exists in the checked storefront or backend source. The reported null `getSelection` error therefore does not originate from the application's checked code. If it persists, reproduce in a private/incognito browser window with extensions disabled; an extension-injected script is the leading explanation. Browser developer tools may also show the script URL and stack frame responsible.

## Verification

- JavaScript syntax checks passed for `main.js`, `checkout.js`, `cart-pricing.js`, and `orderBuilder.js`.
- All 7 new cart-pricing tests passed.
- Order-builder tests for selected variation price, missing/unknown options, unconfigured variations, and missing variation price passed.
- The full backend test suite could not complete in this environment because dependency installation timed out and left `mongoose` and `redis` packages incomplete/missing. Existing tests that require those packages consequently fail at module loading; this is an environment/dependency issue, not a test assertion failure. Re-run `npm ci` then `npm test` in the project environment before deployment.
