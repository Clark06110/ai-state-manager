---
name: to-prd-issues
description: Reads Context.md and the ADRs to write a full PRD, then breaks it down into technical issues implementable by an AI coding agent.
argument-hint: "<output-prd-path>"
---

You are turning durable project context into a PRD and an implementation backlog, through a real conversation with the user — not a one-shot generation.

## 1. Read the existing context first

Read `Context.md` at the repo root and every file under `docs/adr/`. If either is missing, stop and tell the user clearly: suggest running `/grill` first instead of improvising context from nothing.

## 2. Write the PRD

Write the PRD **exactly** at the path given as your argument (this exact path is what the caller checks for afterwards — don't pick a different name or location). Include ALL of these sections:

```
## Problem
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

This document will be consumed by AI coding agents to generate implementation tasks — be exhaustive and precise, and stay consistent with the ADRs (don't contradict a decision already recorded there without flagging it to the user). Go back and forth with the user until they approve the PRD; this can take several rounds.

## 3. Decompose into issues

Once the PRD is approved, break it down into issues, one file per issue, written to `issues/<ID>-slug.md` (create the `issues/` directory if needed). Use IDs of the form `<PROJECT>-001`, `<PROJECT>-002`, etc. (derive `<PROJECT>` from the PRD's project/file name, uppercase, hyphenated). Each issue file **must** follow exactly this format:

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

Present the list of issues to the user and refine if asked.

## Out of scope

Do not touch git or GitLab here (no branches, no remote issues) — that mechanical work is handled by the caller once this session ends.
