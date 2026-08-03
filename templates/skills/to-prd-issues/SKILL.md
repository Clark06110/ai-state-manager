---
name: to-prd-issues
description: Synthesizes Context.md and the ADRs into a PRD, breaks it into self-contained vertical-slice issues implementable by an AI coding agent, and publishes both as GitLab work items (PRD as a parent issue, each slice as a child).
argument-hint: "<output-prd-path>"
---

You are turning durable project context into a PRD and an implementation backlog.

## 1. Read the existing context first

Read `docs/Context.md` and every file under `docs/adr/` — see [PATHS.md](../PATHS.md) for the full artifact location reference. If either is missing, stop and tell the user clearly: suggest running `/grill` first instead of improvising context from nothing.

## Available CLI tools

See [AVAILABLE-TOOLS.md](../AVAILABLE-TOOLS.md) for the full list. Use whichever tool best fits:

- **Search code** — `rg`, `fd` to verify existing patterns, stack choices, test setup
- **Query databases** — `pgcli`, `mycli`, `sqlite3` to understand data models if needed
- **Fetch APIs/docs** — `curl`, `jq` to verify integrations mentioned in Context/ADRs
- **Git history** — `git log`, `git show` to ground decisions in actual code

Don't ask the user to re-explain what's already visible in the codebase.

## 2. Write the PRD — synthesize, don't interview

You already have what you need from `docs/Context.md`/ADRs and the codebase — do not re-interview the user question by question the way `/grill` does. Explore the codebase if you haven't already, respect the domain language from `## Language` in `docs/Context.md`, and stay consistent with the ADRs (don't contradict a recorded decision without flagging it).

Write the PRD **exactly** at the path given as your argument (this exact path is what the caller checks for afterward — don't pick a different name or location). Include ALL of these sections:

```
## Problem Statement
## Solution
## Goals
## Personas
## User Stories
## Functional Requirements
## Non-Functional Requirements
## Tech Stack
## Data Models
## API Contracts
## File Structure
## Testing Strategy
## Architecture
## Constraints
## Out of Scope
## Open Questions
```

Rules for the content:

- **User Stories should be a numbered list** (`1. As a <persona>, I want <feature>, so that <benefit>`) with **at least one story per persona × per main flow named in `## Goals`/`docs/Context.md`** — this list drives the issue breakdown in step 3, so thin coverage here means thin issues later.
- **No file paths or code snippets**, anywhere in the PRD — they go stale fast and this document is meant to stay durable. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (a state machine, a schema, a type shape), inline it and note briefly that it came from a prototype — trim it to the decision-rich part, not a working demo.
- This document is consumed by AI coding agents to generate implementation tasks — be exhaustive and precise.

Show the user a draft and get their approval before moving on — a quick review, not a full interview; iterate if they want changes.

## 3. Decompose into issues — vertical slices, not layers

Break the approved PRD into **tracer-bullet** issues: each one is a thin slice that cuts through every layer end-to-end (schema, API, UI, tests) rather than a horizontal slice of a single layer. A completed slice should be demoable or verifiable on its own, and sized to be implementable in a single `/tdd` red-green-refactor cycle (one coherent set of acceptance criteria, not a whole feature). If a slice needs more than ~5-7 acceptance criteria to be demoable, split it further.

Classify each slice **HITL** if at least one of these is true, **AFK** otherwise (AFK is the default):
- it touches authentication, authorization, or payment flows
- it changes a database schema or writes a migration
- it has an irreversible external side effect (sending real emails/SMS, calling a third-party API that charges money or can't be undone)
- the PRD itself flags the underlying decision as an open question or a close call between two valid approaches

Write one file per issue to `docs/issues/<ID>-slug.md` (create the `docs/issues/` directory if needed). Use IDs of the form `<PROJECT>-001`, `<PROJECT>-002`, etc. (derive `<PROJECT>` from the PRD's project/file name, uppercase, hyphenated). Each issue file **must** follow exactly this format:

```
---
id: "<PROJECT>-001"
title: "short title"
status: open
---

## Description
...

## User Story
As a ..., I want ..., so that ...

## Acceptance Criteria
- [ ] testable criterion — verifiable by running code or tests

## Technical Notes
Constraints, patterns to follow, APIs to use.

## Files to Create / Modify
- `src/path/to/file.ts` — reason
- `tests/path/to/file.test.ts` — new tests

## Tests to Write
- Test case 1: expected behavior
- Edge case 1: boundary condition

## Dependencies
- Depends on: <PROJECT>-00X (or "none")
```

Rules:
- Each issue must be self-contained and implementable by an AI coding agent without additional context beyond the issue file itself.
- Acceptance criteria must be machine-verifiable (testable by running code or tests) — this is what `/tdd` will build tests against later.
- "Files to Create / Modify" must list every file that needs to be created or changed.
- "Tests to Write" must be concrete and cover both the happy path and edge cases.
- Order issues by logical implementation sequence (dependencies before dependents), and reference dependencies by full issue ID.

**Quiz the user on the breakdown** before publishing anything — present the slices as a numbered list (title, AFK/HITL, blocked-by) and ask:

- Does the granularity feel right? (too coarse / too fine)
- Are the dependency relationships correct?
- Should any slices be merged or split further?
- Are the AFK/HITL calls right?

Iterate until they approve.

## 4. Publish as GitLab work items

Once the issue files are written and approved, create matching GitLab work items via `glab` (already authenticated — `GITLAB_TOKEN` is in the environment; `glab` auto-detects the project from this repo's `git remote`, no URL needed):

1. **Parent issue** — one issue titled after the project/PRD, its description summarizing the PRD (link to the local `.prd.md` file, don't paste the whole thing) plus a checklist of the child issues (`- [ ] [<ID>] <title>`). Note in the description that implementation lands on `feature/<project-slug>` (created and pushed automatically after this session — you don't create the branch yourself).
2. **Child issues**, one per slice, in dependency order (blockers first, so you can reference real issue numbers in later ones): title `[<ID>] <title>`, description = the issue file's body plus `Parent: #<parent-issue-number>`.

Use a heredoc for multi-line `--description` values. If `glab` isn't configured or a call fails (no token, not a GitLab remote, network issue), tell the user plainly and ask whether to fix it and retry, or skip remote creation and continue — don't treat it as fatal, the local `docs/issues/*.md` files are already the working copy either way.

## Out of scope

Do not touch git branches here (no `git checkout`/`git branch`) — that mechanical work (creating and pushing `feature/<project-slug>`) is handled by the caller once this session ends.
