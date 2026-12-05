# M&M Luxe House — Admin UI Overhaul

This update refreshes the separate static admin application (`mm-luxe-admin`) without changing its API contract, authentication flow, role/permission checks, database models, or admin page workflows.

## Interface changes
- Reworked the visual system around a restrained navy, ivory, and rose-gold palette with coordinated dark mode.
- Refined the sidebar, grouped navigation, active states, account identity area, and workspace header.
- Improved page hierarchy, dashboard/stat cards, buttons, forms, tables, tabs, modals, and login presentation.
- Improved phone and tablet sizing for the sidebar, top bar, page actions, cards, forms, and tables.
- Updated the admin stylesheet cache version in `mm-luxe-admin/index.html`.

## Deployment
The admin is a separate Render Static Site. Deploy the updated `mm-luxe-admin` folder from the repository. Keep the existing Render service settings and API URL in `mm-luxe-admin/js/config.js`; no backend redeploy, database migration, or environment-variable change is required for this UI-only update.

## Verification
- All JavaScript files under `mm-luxe-admin/js/` pass `node --check`.
- Static source assertions for the new shell and stylesheet pass.
- The automated admin UI suite could not run in this workspace because `jsdom` is not installed (`Cannot find module 'jsdom'`). No browser-based visual test or live Render test is claimed.
