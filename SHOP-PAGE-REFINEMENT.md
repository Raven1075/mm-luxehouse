# Shop page refinement — 5 December 2026

## Changes
- Catalogue filter drawer now starts collapsed on both mobile and desktop. Existing selected filter values remain in state when the drawer is collapsed or reopened.
- Reduced filter dropdown heights, padding, border radius and typography; compacted the filter panel and clear button.
- Refined All / Watches / Perfumes category controls into compact pills with a muted teal selected state and subtle neutral unselected state.
- Restored Shop by Brand visibility across the general shop and collection/category views. Brand choices are sourced from product brand names and active public Admin brand records; available logo URLs are displayed in contained square tiles.
- Kept the brand panel's existing collapsible behaviour and selection behaviour.
- Bumped the shop page CSS and catalogue script asset versions to avoid stale browser cache.

## Verification
- `node --check frontend/js/catalogue.js` passed.
- `node --test backend/tests/storefrontCollection.test.js backend/tests/webPush.test.js` passed (5 tests).
- This is a source/package verification only. No live Render deployment or real Android browser visual test was performed.
