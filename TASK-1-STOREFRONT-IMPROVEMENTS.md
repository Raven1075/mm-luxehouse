# Task 1 — Storefront layout and confirmation actions

## Changes
- Reordered the storefront navigation so Collections appears immediately before Track order on all pages with the main navigation.
- Replaced the plain-text Track this order and Message us links on the order confirmation screen with clearly separated, full-size action buttons.
- Kept Print receipt and Continue shopping as the primary confirmation actions; the tracking and WhatsApp support actions now appear in their own responsive group.
- Added a single-column layout for the two support buttons on narrow mobile screens.
- Updated checkout asset cache versions and regenerated the Brotli-compressed checkout CSS and JavaScript files served by the backend asset middleware.

## Scope
This ZIP contains Task 1 only. It does not implement tracking-token links in confirmation emails, the M-Pesa number dialog, or the terms checkbox removal; those remain separate tasks.

## Verification
- `node --check frontend/js/checkout.js` passed.
- HTML navigation order and Brotli asset parity checked.
- No live deployment or browser-based checkout test was performed.
