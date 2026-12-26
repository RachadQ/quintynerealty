# Frontend agent guidance

## Working in this repository

- Start with `.agents/project-index.md` and search the relevant folder map under `.agents/code-map/` for the symbol or route. Check current source before editing. Update affected map entries when symbols move or change.
- Read the relevant sections of `.agents/rules/project-guidelines.md` and `.agents/rules/project-structure.md`. Paths in this guide are relative to the repository root.
- Keep plans short and searches focused. Reuse existing findings and avoid unrelated scans, refactors, dependency changes and formatting churn. Delegate only when requested.
- Trace the affected workflow from the triggering action through callbacks, API contracts, persistence and error handling. Check the other repository when changing a shared field or endpoint.
- Give each module one clear responsibility. Preserve public interfaces and follow the existing directory layout. Ask before destructive database or infrastructure changes.
- Run targeted checks and `git diff --check`. Report changed files, checks, results and any limitations. Distinguish existing failures from new ones.
- Keep the agent entry files in sync when changing shared instructions. They are AGENTS.md, CLAUDE.md, GEMINI.md, antigravity.md and .github/copilot-instructions.md.

This is the mobile-first React client for the Quintyne Realty inc FastAPI service. The primary users work from phones while travelling or on job sites. Desktop support remains important, but phone usability takes precedence.

## Stack and commands

- React 18 with Vite.
- API wrapper: `src/api.js`.
- Main interface and workflows: `src/App.jsx`.
- Shared responsive styling: `src/index.css`.
- Development server: `npm run dev` on port 5174.
- Required verification: `npm run build`.

## Mobile requirements

- Design and review at approximately 360×800 and 390×844 before considering a feature complete.
- Keep the fixed mobile header and five-item bottom navigation usable with one hand.
- Put frequent actions such as receipt scanning and RFI capture near the bottom-right thumb area.
- Respect `env(safe-area-inset-bottom)` for bottom navigation, sticky actions, and full-screen dialogs.
- Interactive controls must be at least 44×44 CSS pixels; primary form controls should be about 48 pixels high.
- Form input text must remain at least 16px on mobile to prevent automatic browser zoom.
- Do not rely on hover, right-click, or drag-only interactions.
- Avoid horizontal scrolling except for legacy data tables where a card layout is impractical.
- Keep mobile forms full-screen and place their primary action in a sticky footer.
- Preserve keyboard access, visible labels, useful `aria-label` values, and adequate contrast.
- Test long filenames, long vendor names, empty states, loading states, errors, and slow uploads.

## Receipt and RFI capture

- Preserve `accept="image/jpeg,image/png,image/webp,application/pdf"` and `capture="environment"` on the upload input.
- File selection must call `/receipts/preview` and show the original image alongside editable OCR output before final upload.
- Vendor, amount, category, date, transaction type, OCR text, and job/quote/estimate reference must remain correctable.
- Never save automatically after OCR. Require an explicit “Confirm & upload” action.
- Disable confirmation while OCR or upload processing is active and show a clear progress state.
- RFIs are documents, not financial transactions, and must not appear in profit/loss totals.
- Maintain a usable manual-entry path when OCR finds nothing or the user uploads a PDF.

## API conventions

- Use the `api()` helper rather than direct `fetch` calls.
- Keep `credentials: "include"` behavior and CSRF handling intact.
- Display backend `detail` messages in a user-readable notice.
- Gate controls with the corresponding permissions rather than only hiding navigation.
- The default API is `http://localhost:8002`, configurable with `VITE_API_URL`.

## Automatic updates

- Show every successful create, edit, and delete immediately in affected lists, details, counts and reports. Use the saved response or refetch the affected data through api(). Never require a manual page refresh.
- Keep other tabs and active views current using the shared change events and useLiveQuery or an existing activity feed. Preserve permission checks, filters, drafts, uploads and scroll position. Prevent stale responses from overwriting newer edits.
- Keep the production release check working. Apply new builds automatically when idle and safe. Do not reload during edits, pending writes or uploads. Keep Vite hot updates enabled in development.
- Verify the saved result without a manual reload and check another open view or tab where applicable.

## Change discipline

- Reuse existing components and visual tokens before adding a dependency.
- Keep desktop navigation and mobile bottom navigation synchronized when adding a view.
- Do not remove phone safe-area rules, camera capture, OCR correction, or sticky form actions during refactors.
- Run the production build after every UI change.

## Responsive UI requirements

- Every new or changed screen, component and state must work on phones, tablets and desktops. This includes navigation, dialogs, tables, charts, maps, uploads, loading indicators and errors.
- Use responsive CSS in the frontend's `src/index.css`. Reuse the existing `@media (max-width: 700px)` rules for phone layouts. Add scoped media queries where content needs another breakpoint. Use CSS for layout instead of JavaScript screen-width checks.
- Let columns stack, controls wrap and images shrink to fit. Wrap long filenames and messages. Keep page content free of horizontal scrolling. Contain any necessary wide-table scrolling within the table region.
- Keep touch targets at least 44 by 44 CSS pixels and mobile input text at least 16px. Preserve safe-area padding, keyboard access, sticky actions and access to all desktop functions without hover.
- Check changed views at 360 by 800, 390 by 844, tablet and desktop widths. Resize across the affected breakpoints and check for clipping, overlapping controls and hidden actions. Report which sizes you verified and any untested layouts.
- For API changes that affect displayed data, check the corresponding frontend views with long values, missing fields and error responses. Keep presentation rules in the frontend.
