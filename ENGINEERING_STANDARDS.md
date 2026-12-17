# Engineering Standards

Applies to every change in this repository, by a person or an agent. Read it before starting a task and check it before opening a pull request.

**Goal:** code that is correct, simple, clear, secure, testable and easy to change, with abstraction only where it pays for itself. Shorter code and more design patterns are not goals.

**How to read the tags**

- `[CI]` is enforced today by a test or a gate. A change that breaks it cannot pass the gate.
- `[PLANNED]` is a rule we want, with a gate scheduled in the rollout (see `docs/engineering/rollout.md`). Until the gate exists it is a `[REVIEW]` rule.
- `[REVIEW]` is checked by the reviewer with the pull request checklist.

**Local checks are not approval.** A local run of the quality gate helps you find problems early; it is not permission to merge or deploy. The required checks on the pull request decide, and while GitHub Actions is blocked a merge or deploy waits for them (or for an explicit decision by the owner).

## 0. Before, during and after every task

1. **Before:** write the root cause in one or two sentences. If you cannot, investigate further; do not patch the symptom.
2. **Before:** look for existing code that already does this (a rule, helper, service, test base) and reuse it. Name what you searched in the PR.
3. **During:** make the smallest correct change. One PR is one concern: do not mix a feature with CI, refactoring or cleanup work. `[REVIEW]`
4. **During:** write the test that fails first, or show how the old behaviour is reproduced, then the fix.
5. **After:** run the checks listed in `CLAUDE.md` and report what ran and what did not.
6. **After:** list what you did NOT verify. Never write "verified" for something that was not run.
7. Re-check the current commit, branch and open PRs before you start; reports and plans age quickly.

## 1. Abstraction (against under- and over-engineering)

- Repeated code becomes one implementation when it is a **security rule, an ownership or identity rule, or a business rule with one meaning**, even on the second occurrence. Visual similarity alone is not duplication; leave it, and say so in the PR when you chose not to abstract.
- Otherwise wait for the third occurrence before abstracting.
- No interface with one implementation and no second consumer, unless it is a seam for I/O that tests need to replace (clock, HTTP, storage, mail).
- No generic type, base class or design pattern without the concrete problem it solves in this change.
- File size is a review signal, not a verdict. A new file above 600 lines needs a design note in the PR. An existing large file may not grow without a written reason. Never split a file only to pass a check. `[PLANNED]` (ratchet)
- When a service keeps growing by one method per feature, prefer data (a catalogue, a table) or a new focused type over another method.


## Frontend (Angular and TypeScript)

- TypeScript is strict. `typecheck:strict` runs in CI today; the base `tsconfig.json` follows once a trial shows it builds. Avoid `any`; when unavoidable, add a comment. `[CI]` for the strict check, `[REVIEW]` for `any`.
- New components are standalone. Use `ChangeDetectionStrategy.OnPush` unless the component has a documented reason not to; follow the pattern of the surrounding feature and the Angular version in `package.json`.
- HTTP calls live in a service, not in a component. `[REVIEW]`
- Subscriptions: a long-lived or event stream subscription ends with `takeUntilDestroyed`, or is consumed with `async`/`toSignal`. An HTTP call that completes on its own does not need teardown. Judge by the Observable, not by a blanket rule. `[PLANNED]` (lint rule, warning first)
- No `innerHTML` or `bypassSecurityTrust*`, no secrets in source (`audit:frontend`). `[CI]` Tokens are never stored in `localStorage`. `[REVIEW]`
- Visible text uses the translation keys in all four languages. `[CI]` (`check:i18n`)
- A route that needs a signed-in user has a guard, and the API enforces the same rule.
- A page file that is already large does not grow without a reason; split by responsibility when you touch it for a feature. `[PLANNED]`
- Formatting: Prettier settings exist in `package.json`; the rollout checks only the files a change touches, so no repository-wide reformat. `[PLANNED]`

## Security (both repositories)

- The server enforces every authorization rule. The UI hiding a button is not authorization.
- Every endpoint that takes an object id checks ownership or role on the server. Add the 401, 403 and 404 tests that apply to that endpoint's permissions; do not invent cases that cannot occur for it.
- No secrets in code, configuration, tests or docs.
- Anything user-controlled that reaches a URL, a file path, SQL, HTML or a log is validated or encoded at the boundary.
- A new dependency needs a reason in the PR.
- A temporary waiver (a vulnerability, an analyzer rule, a skipped test) has an owner and an expiry date, and is listed in `docs/engineering/exceptions.md`.

## Tests

- Test behaviour through the public surface, not private structure.
- A bug fix comes with a test that fails without the fix.
- Rules about ordering or concurrency get a test that actually runs the competing operations.
- A test without an assertion is a defect.
- Changed production lines must reach the coverage thresholds already enforced for pull requests. `[CI]`

## Architecture decisions and exceptions

- A new module, dependency direction, background job, cache or external service gets a short note in `docs/` (context, decision, rejected alternative, how to roll back).
- An exception to any rule here is written in `docs/engineering/exceptions.md` with its reason and owner, and in a comment next to the code.

## Pull requests and review

- Aim for under about 400 lines of hand-written change. Generated files such as migration snapshots do not count. If the work is larger, split it into reviewable steps or explain why it cannot be split.
- The PR body answers: the root cause, what existing code was reused, what was added and why, the tests added, what was not verified, and how to roll back.
- The reviewer works through the checklist in the pull request template. "N/A" needs a reason.

## Technical debt

- New code does not increase a known count of violations (see the baseline once the ratchet gate exists).
- A TODO has an owner and a date, or a link to an issue.
- Generated output, bytecode, build output and local data are never committed.
