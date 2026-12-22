# Marketplace visual checks

[Home](#home) · [Listing detail](#listing-detail) · [Create listing](#create-listing) · [Inbox](#inbox) · [Login](#login) · [Lighthouse](#lighthouse) · [Baseline](#baseline)

## Screenshot gallery

Each row pairs the same page and viewport before and after the redesign.
Select a link to open a full-resolution JPEG. The [before](before/) and
[after](after/) folders each contain 30 screenshots.

Playwright used Chromium with reduced motion, disabled service workers and
viewports of 390 × 844, 768 × 1024 and 1280 × 900 CSS pixels. Both builds
used the Vite demo mode and isolated sample data. The after set includes
the safe-area, display preference and text reflow changes. Home and Login show a
guest session. Avery Chen's sample account shows Sam Okafor's monitor,
the first listing form step and a conversation with Jordan Reyes.

The capture script scrolled through each page to load images, waited for
fonts and image decoding, and returned to the top. For full-page screenshots,
it anchored fixed mobile controls to the document bottom so they would
leave the content visible. During normal use, those controls stay at the
bottom of the viewport.

### Home

| Width | Light theme | Dark theme |
| --- | --- | --- |
| 390 px | [Before](before/home-390-light.jpg) · [After](after/home-390-light.jpg) | [Before](before/home-390-dark.jpg) · [After](after/home-390-dark.jpg) |
| 768 px | [Before](before/home-768-light.jpg) · [After](after/home-768-light.jpg) | [Before](before/home-768-dark.jpg) · [After](after/home-768-dark.jpg) |
| 1280 px | [Before](before/home-1280-light.jpg) · [After](after/home-1280-light.jpg) | [Before](before/home-1280-dark.jpg) · [After](after/home-1280-dark.jpg) |

### Listing detail

| Width | Light theme | Dark theme |
| --- | --- | --- |
| 390 px | [Before](before/listing-detail-390-light.jpg) · [After](after/listing-detail-390-light.jpg) | [Before](before/listing-detail-390-dark.jpg) · [After](after/listing-detail-390-dark.jpg) |
| 768 px | [Before](before/listing-detail-768-light.jpg) · [After](after/listing-detail-768-light.jpg) | [Before](before/listing-detail-768-dark.jpg) · [After](after/listing-detail-768-dark.jpg) |
| 1280 px | [Before](before/listing-detail-1280-light.jpg) · [After](after/listing-detail-1280-light.jpg) | [Before](before/listing-detail-1280-dark.jpg) · [After](after/listing-detail-1280-dark.jpg) |

### Create listing

| Width | Light theme | Dark theme |
| --- | --- | --- |
| 390 px | [Before](before/create-listing-390-light.jpg) · [After](after/create-listing-390-light.jpg) | [Before](before/create-listing-390-dark.jpg) · [After](after/create-listing-390-dark.jpg) |
| 768 px | [Before](before/create-listing-768-light.jpg) · [After](after/create-listing-768-light.jpg) | [Before](before/create-listing-768-dark.jpg) · [After](after/create-listing-768-dark.jpg) |
| 1280 px | [Before](before/create-listing-1280-light.jpg) · [After](after/create-listing-1280-light.jpg) | [Before](before/create-listing-1280-dark.jpg) · [After](after/create-listing-1280-dark.jpg) |

### Inbox

| Width | Light theme | Dark theme |
| --- | --- | --- |
| 390 px | [Before](before/inbox-390-light.jpg) · [After](after/inbox-390-light.jpg) | [Before](before/inbox-390-dark.jpg) · [After](after/inbox-390-dark.jpg) |
| 768 px | [Before](before/inbox-768-light.jpg) · [After](after/inbox-768-light.jpg) | [Before](before/inbox-768-dark.jpg) · [After](after/inbox-768-dark.jpg) |
| 1280 px | [Before](before/inbox-1280-light.jpg) · [After](after/inbox-1280-light.jpg) | [Before](before/inbox-1280-dark.jpg) · [After](after/inbox-1280-dark.jpg) |

### Login

| Width | Light theme | Dark theme |
| --- | --- | --- |
| 390 px | [Before](before/login-390-light.jpg) · [After](after/login-390-light.jpg) | [Before](before/login-390-dark.jpg) · [After](after/login-390-dark.jpg) |
| 768 px | [Before](before/login-768-light.jpg) · [After](after/login-768-light.jpg) | [Before](before/login-768-dark.jpg) · [After](after/login-768-dark.jpg) |
| 1280 px | [Before](before/login-1280-light.jpg) · [After](after/login-1280-light.jpg) | [Before](before/login-1280-dark.jpg) · [After](after/login-1280-dark.jpg) |

## Lighthouse

The table shows the latest Lighthouse 13.8.0 run for each page, using Chrome
with simulated mobile throttling on the local production web build. The build used `VITE_DEMO=false` and
`VITE_API_BASE=/api`. FastAPI served isolated sample listings. Create
listing and Inbox used an authenticated session cookie.

| Page | Performance / 100 | Accessibility / 100 | Cumulative Layout Shift |
| --- | ---: | ---: | ---: |
| Home | 96 | 100 | 0 |
| Listing detail | 99 | 100 | 0 |
| Create listing | 100 | 100 | 0.00076 |
| Inbox | 100 | 100 | 0.00076 |
| Login | 99 | 100 | 0 |

All five runs met the targets of at least 90 for performance, at least 95
for accessibility and under 0.05 for layout shift. These single lab runs
cannot guarantee results on other devices or networks. No performance
baseline was recorded before the redesign.

## Baseline

The original build used commit `b35668d`.

| Check | Baseline result |
| --- | --- |
| pytest and Ruff | 26 tests passed, one TestClient deprecation warning, no lint findings |
| npm ci, Vitest, Vite build | Passed, 4 tests |
| npm audit | 8 findings across the dependency tree (1 critical, 4 high, 3 moderate) |
| pip-audit | 44 rows in Pillow 12.3.0 and pytest 8.4.2, 43 unique advisory IDs. The local project has no PyPI entry. |

[Back to gallery](#screenshot-gallery)
