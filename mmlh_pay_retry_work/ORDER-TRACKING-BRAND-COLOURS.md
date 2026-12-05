# Order tracking brand colours update

- Replaced the tracking page's generic blue/rose palette with the storefront brand palette: navy `#102b62`, deep navy `#091d46`, rose-gold `#b87963` / `#d5a58f`, and the storefront neutral backgrounds.
- Kept explicit readable text, borders, focus states and button contrast in light and dark themes.
- Added distinct status colours to both the current status badge and the corresponding completed/current timeline marker:
  - Order placed: slate
  - Order confirmed: blue
  - Processing: amber
  - Dispatched: purple
  - Delivered: green
  - Cancelled: red
- The existing five-second tracking refresh behaviour and API logic are unchanged.

## Deployment
Deploy the Backend + Storefront Render service using this complete project ZIP. The Admin service does not need redeployment for this storefront-only styling update.
