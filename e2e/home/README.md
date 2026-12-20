# Home-page protection tests

Permanent Playwright tests for the home page and the shell around it (header, footer, page gutter).
They serve the **production build** and stub the API in the browser: no backend, no network, no real data.

```bash
npm run build:prod          # once, or after any change to the app
npm run test:home           # everything (about 1 minute)
npm run test:home -- header search          # only some files
npm run test:home:update    # ONLY by a person, after looking at the diff: rewrites the visual references
```

Locally in a container without a sandbox: `PW_CHROMIUM=/path/to/chromium PW_NO_SANDBOX=1 npm run test:home`.

| File | Guards |
| --- | --- |
| `header.spec.ts` | header fixed at the top after scrolling (300/900/1800 px), same height, never covered, menus above the page, logo keeps its ratio and never shows the fallback image (header and footer, light and dark) |
| `search.spec.ts` | search is the first block after the header and fully on the first screen at 320x720 … 1920x1080, every field usable, nothing on top of it, hero not a wall of 1100 px, the search still works |
| `duplicates.spec.ts` | one promotion per goal (buy/rent request, add property, valuation, browse), in ar/en/de/tr, with and without listings |
| `responsive.spec.ts` | 9 viewports: no horizontal overflow (4 languages), no stretched image, no clipped text, no overlapping controls, AI button never on a control, full-width bands, no dead gaps |
| `i18n.spec.ts` | RTL/LTR, logo side, icon order, no raw translation keys, no Arabic left in other languages, headline/button wrapping |
| `quality.spec.ts` | no console/page/network errors, alt text, image weight, lazy images, CLS < 0.1, keyboard order and focus ring, tap targets, WCAG AA contrast (light and dark) |
| `visual.spec.ts` | pixel comparison with the approved screenshots (390, 360, 1440; fixed header after scroll; LTR; dark) |

Named regressions these exist for: header that scrolls away, logo stretched or replaced by the fallback, search
below the fold, horizontal overflow, the same call to action three times, a hero 1100 px tall, RTL/LTR breakage,
footer without the logo.

Visual references are never rewritten by a normal run (`updateSnapshots: 'none'`). A changed screenshot is a failing
test until a person reviews it and runs `test:home:update`, then commits the new images with the change.

## In CI (job `home-protection`, not yet run on a runner)

- Builds the production bundle inside the Playwright container, then runs `header search duplicates responsive i18n quality logout`
  (blocking) and `visual` (non-blocking while the repository variable `HOME_VISUAL_BLOCKING` is not `true`).
- Reference images are never updated automatically. To get candidates rendered on the runner, start the workflow by hand with
  `regenerate_visual_baselines`; the images come back as the artifact `home-visual-candidates`. A person reviews them and commits
  them. Only after that is `HOME_VISUAL_BLOCKING` set to `true`.
- On failure the artifact `home-protection-failure` holds the screenshots, traces and the HTML report.
- The header device-profile and large-text cases are Chromium emulation. They are not Android WebView or iOS WKWebView evidence.
