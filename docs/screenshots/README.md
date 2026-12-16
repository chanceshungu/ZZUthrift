# Marketplace visual checks

Baseline from `2fa2080`, using the production Vite demo build and an isolated
database with seeded items. Playwright captured each page at 390, 768 and
1280 CSS pixels in both themes. Use a guest for Home and Login, and Avery
for Inbox, Create listing and another seller's Listing detail. Each full-page
capture places the mobile navigation at the bottom of the document.

| Check | Baseline result |
| --- | --- |
| pytest and Ruff | 26 tests passed, one TestClient deprecation warning, no lint findings |
| npm ci, Vitest, Vite build | Passed, 4 tests |
| npm audit | 8 findings across the dependency tree (1 critical, 4 high, 3 moderate) |
| pip-audit | 44 rows in Pillow 12.3.0 and pytest 8.4.2, 43 unique advisory IDs. The local project has no PyPI entry. |
