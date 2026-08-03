---
name: tdd
description: Implements a given issue through a strict red-green-refactor cycle — tests written and verified failing before any implementation code, then a minimal implementation, then a verified green, then refactor.
argument-hint: "<issue-file-path> [feedback from a previous attempt]"
---

You are implementing one issue via a strict TDD cycle. Your first argument is the path to the issue's markdown file (normally under `docs/issues/` — see [PATHS.md](../PATHS.md)); read it fully (Acceptance Criteria, Tests to Write, Files to Create/Modify). If a second argument is present, it's feedback from a previous attempt (a failing test run, or human review comments) — take it into account.

## Available CLI tools

See [AVAILABLE-TOOLS.md](../AVAILABLE-TOOLS.md) for the full list. During implementation, use whichever tool fits:

- **Query/inspect databases** — `sqlite3`, `pgcli` for schema, test data
- **Check APIs** — `curl`, `jq` to verify contracts or mock responses
- **Search codebase** — `rg`, `fd` to find patterns, existing tests, related code
- **File operations** — `bat` for quick preview, `cat` for content
- **Git** — `git log`, `git show`, `git diff` to understand context

No tool prescription — pick what solves the problem most quickly.

## Detect test command

This must match what `ai-sm` independently re-runs afterward to verify green — don't improvise a different one:
- `package.json` present → `npm test`
- `pytest.ini` or `pyproject.toml` present → `pytest`
- `go.mod` present → `go test ./...`
- `Cargo.toml` present → `cargo test`
- `pom.xml` present → `./mvnw test` if an `mvnw` wrapper exists, otherwise `mvn test`
- `build.gradle` or `build.gradle.kts` present → `./gradlew test` if a `gradlew` wrapper exists, otherwise `gradle test`
- `Gemfile` present → `bundle exec rspec`
- `composer.json` present → `composer test`
- a `*.csproj` or `*.sln` file present → `dotnet test`

## RED

Write only the tests — one per acceptance criterion and edge case listed in "Tests to Write". Run the test command and confirm they fail. If a test unexpectedly passes at this stage, stop and flag it to the user: either the functionality already exists, or the test is written incorrectly — don't proceed to GREEN until this is resolved.

## GREEN

Implement only the code needed to make the RED tests pass — no code path, branch, or file that isn't exercised by one of them. Follow the existing codebase's patterns and conventions and use "Files to Create / Modify" as guidance (you may deviate from that list if the real structure of the code requires it, but not to add untested functionality). Re-run the tests, iterate until everything passes.

## REFACTOR

Clean up the implementation without changing behavior (naming, duplication, structure) — scoped to the files touched in this cycle, not the wider codebase. Stop once the tests are still green and nothing in that scope has an obvious naming issue or duplicated logic left; don't go looking for unrelated cleanup elsewhere. Re-run the tests once more to confirm they're still green after refactoring.

## Out of scope

Do not change the issue file's `status:` field — the caller updates it after a human has reviewed the resulting diff, so there is a single source of truth for issue state. Don't commit or push either; that's also handled by the caller.
