# Instructions for agents and contributors

Read `ENGINEERING_STANDARDS.md` before you start and check it before you open a pull request. This file does not repeat the rules, so the two cannot drift apart. Known accepted deviations are in `docs/engineering/exceptions.md`; the rollout of the automated gates is in `docs/engineering/rollout.md`.

## Checks to run locally

```
npm ci
npm run typecheck
npm run typecheck:strict
npm run check:i18n
npm run audit:frontend
npm run test:ci
npm run build:prod
```

`test:ci` needs Chrome headless. Say in the pull request which checks you ran and which you could not.

A local run is not approval to merge or deploy. The required checks on the pull request decide.

## Project facts that are easy to get wrong

- Default branch is `main`; the production branch is `release`. Nothing deploys automatically: production is a `main` to `release` pull request plus a Netlify publish, and Android uses the `Promote to production` and release workflows.
- Do not add "Co-Authored-By", session links or "Generated with" lines to commits, pull request bodies or comments in this repository.
- Pull request template: `.github/pull_request_template.md`.
