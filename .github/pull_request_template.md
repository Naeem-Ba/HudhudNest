## Summary

What changes and why. State the root cause in one or two sentences.

## Reuse and scope

- What existing code did you look for and reuse? (name it)
- What is new, and why was reuse not enough?
- Is this one concern? (a feature is not mixed with CI, cleanup or refactoring)

## Validation

- [ ] `npm run typecheck` and `npm run typecheck:strict`
- [ ] `npm run check:i18n` and `npm run audit:frontend`
- [ ] `npm run test:ci`
- [ ] `npm run build:prod`
- [ ] Tests added or updated for the behaviour, including loading, error and empty states where they apply

What I did NOT verify (devices, browsers, live environment):

## Checklist

- [ ] `ENGINEERING_STANDARDS.md` checked; any deviation is listed in `docs/engineering/exceptions.md`
- [ ] No secrets, tokens or local configuration files are committed
- [ ] No generated output or build artifacts are committed
- [ ] Authorization does not rely on the UI alone; the API enforces it
- [ ] Texts use translation keys in all four languages
- [ ] Compatible with the API versions that are deployed

## Rollback

How to undo this change.
