# Accepted deviations from ENGINEERING_STANDARDS.md

Each entry has a reason and an owner. Remove an entry when the deviation is fixed. Added 2026-12-17 from the engineering standards audit (`ENG-` ids).

| Deviation | Where | Reason | Owner |
|---|---|---|---|
| Base `tsconfig.json` has `strict: false` | `tsconfig.json` | Strict checking runs separately as `typecheck:strict` in CI (spec files excluded). A trial of `strict: true` on the base config comes in gate 3 (ENG-003) | Naeem |
| No ESLint configuration yet | repository root | Added in gate 3 with a short rule list, warnings first | Naeem |
| Prettier configured but not run | `package.json` | Gate 3 checks only the files a change touches, to avoid a repository-wide reformat | Naeem |
| Large existing pages that may not grow without a written reason | `property-form.page.ts` (1523 lines), `property-list.page.ts` (1316), `agency-public.page.ts` (1112), `property-detail.page.ts` (1046) | Grew by feature over time; splitting only to satisfy a number is not wanted (ENG-007) | Naeem |
| `HttpClient` used directly in a page | `src/app/features/legal/legal-document.page.ts` | Loads static legal text; move to a service when the page is next changed | Naeem |
| `npm audit` is report-only | `.github/workflows/frontend-ci.yml` | Known decision: it should not block a merge on a transitive advisory without a fix | Naeem |
| One `any` in a pipe signature | `src/app/pipes/enum-translate.pipe.ts` | Accepts any enum id; narrow when the pipe is next changed | Naeem |
| Visible text in a TypeScript constant instead of translation keys (ar, en, de, tr) | `src/app/core/consent/measurement-consent-fallback-texts.ts` | The measurement consent banner must still be shown in full, in the language of the interface, when the language files cannot be loaded, so its five texts exist once per language in code as the built-in fallback. `measurement-consent-banner.component.spec.ts` fails if any entry differs from `MEASUREMENT.*` in `public/i18n/<lang>.json`. Remove if the language files are ever bundled with the app | Naeem |
