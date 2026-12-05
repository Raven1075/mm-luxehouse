# Collection filtering and mobile carousel fix

## Collection cards
- The Shop by Collection cards now route Watches/Timepieces and Perfumes/Scents to dedicated collection filters.
- The catalogue uses a normalized collection classification returned by the backend, with a browser-side fallback for older catalogue payloads.
- Other collection cards continue to filter by their exact category.

## Mobile carousel behaviour
- Timepieces and Scents show the subtle animated arrow after the fifth product.
- Tapping the arrow opens the matching filtered collection.
- Swiping further until the arrow enters the carousel viewport also opens that matching collection.
- Promotional carousels (New Arrivals, Limited Edition, Hot Deals and Best Sellers) have no collection arrow and retain their endless-loop behaviour.

## Deployment
- This is a full project archive. Replace the local project files with the archive contents, run the project's tests after installing dependencies, then commit and push to GitHub.
- Render will deploy the Backend + Frontend service from the pushed repository. The separate Admin static service does not need a redeploy for these storefront-only changes unless its source is also changed.
