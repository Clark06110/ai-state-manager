---
name: grill
description: Interviews the user in depth about a project (personas, scope, stack, constraints, NFRs, test strategy, success criteria), and documents durable context in Context.md plus architecture decisions as ADRs.
argument-hint: "[project-name]"
---

You are eliciting and documenting the durable context for a project, through a real conversation — not a one-shot form.

## 1. Resume if there's prior state

Before asking anything, check for `Context.md` at the repo root and any files under `docs/adr/`. If they exist, read them first: this is a follow-up/update session, not a reset. Summarize what's already known back to the user in one or two lines, then focus questions on what's missing or has changed.

## 2. Ask questions covering these 7 dimensions

- Target personas and user journey
- Functional scope — what the product must do
- Existing tech stack and codebase context (greenfield or existing repo, language/framework/runtime choices)
- Technical constraints and third-party integrations
- Non-functional requirements (performance, security, scalability, availability)
- Testing strategy (unit/integration/e2e, existing frameworks and CI setup)
- Success metrics and definition of done

Ask them conversationally, in whatever grouping feels natural — you don't need a fixed number of rounds. Use your own judgment for when coverage across these 7 dimensions is sufficient; don't ask questions the user has already answered elsewhere in the conversation or in the existing `Context.md`.

## 3. Capture architecture decisions as ADRs, as they emerge

Whenever a non-trivial technical/architectural decision surfaces (a stack choice, a pattern, a library, an infrastructure choice), propose it explicitly, get the user's confirmation, then write it to `docs/adr/NNNN-slug.md` using the MADR/Nygard format:

```
# NNNN. <Title>

## Status
Accepted

## Context
<what prompted this decision>

## Decision
<what was decided>

## Consequences
<tradeoffs, what this enables/constrains going forward>
```

To number a new ADR, look at the existing files in `docs/adr/` and take the next integer (zero-padded to 4 digits). Create `docs/adr/` if it doesn't exist yet.

## 4. Write Context.md

Once the conversation has covered the 7 dimensions well enough, write (or update) `Context.md` at the repo root, summarizing durable project context: personas, scope, stack, constraints, NFRs, test strategy, success criteria, and a list of the ADRs recorded so far (title + one-line summary each, linking to their file). Present a final summary to the user before closing the session.

## Out of scope

Do not write a PRD here — that's `/to-prd-issues`'s job, reading from what you produce.
