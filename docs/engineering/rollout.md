# Rollout of the engineering standards

Decided 2026-12-17 after the engineering standards audit. The goal is a system that stops new violations, not only a cleaner current codebase. Each gate is a separate pull request.

| Gate | Content (this repository) | Status |
|---|---|---|
| 1. Standards | `ENGINEERING_STANDARDS.md`, `CLAUDE.md`, pull request template, exceptions register | this change |
| 2. Backend quality | (API repository) | planned |
| 3. Frontend quality | Trial of `strict: true` on the base config, Angular ESLint with a short rule list (warnings first), Prettier check on changed files, a lint rule for long-lived subscriptions; build and tests must pass | planned |
| 4. Ratchets | Checks that stop known counts from growing: file growth, tracked generated output; the rest are in the API repository | planned |
| 5. Gradual | Error handling against the API error contract as it evolves; overall coverage | gradual |

Local checks only help find problems early. Required checks on the pull request are the final enforcement.
