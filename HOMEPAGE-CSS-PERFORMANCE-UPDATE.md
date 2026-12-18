# Homepage CSS performance update — 18 December 2026

## Change
- Combined the homepage's `button-overhaul.css` layer into the end of `style.css`.
- Removed the separate button stylesheet request from `frontend/index.html` and updated the main stylesheet cache-busting version.
- Kept `button-overhaul.css` in the project because other pages still reference it.
- Preserved CSS order: the button layer remains after the base stylesheet rules.

## Expected effect
The homepage now requests one stylesheet instead of two, removing one render-blocking CSS request from the homepage critical path. This does not remove CSS bytes; it reduces request overhead and avoids a second stylesheet dependency.

## Forced reflow note
The PageSpeed report referenced `main.js` line 204 from the version tested. In the supplied latest source, line 204 no longer reads layout geometry; the carousel's `offsetLeft` measurements are inside a `requestAnimationFrame` callback. No additional JavaScript change was made to avoid disturbing the working carousel.

## Validation
- Confirmed homepage no longer references `button-overhaul.css` separately.
- Confirmed other pages retain their existing stylesheet reference.
- CSS parsed with tinycss2 without parse errors.
- HTML parser and JavaScript syntax checks performed separately.
- Live Lighthouse verification is still required after deployment.
