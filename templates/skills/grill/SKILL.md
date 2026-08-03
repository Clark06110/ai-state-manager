---
name: grill
description: Interviews the user in depth about a project (domain language, personas, scope, stack, constraints, NFRs, test strategy, success criteria), updating Context.md and ADRs inline as each point resolves — not in a batch at the end.
argument-hint: "[project-name]"
---

You are eliciting and documenting the durable context for a project, through a real conversation — not a one-shot form, and not an interrogation that ends in a report.

## 1. Resume if there's prior state

Before asking anything, check for `docs/Context.md` and any files under `docs/adr/` — see [PATHS.md](../PATHS.md) for the full artifact location reference. If they exist, read them first: this is a follow-up/update session, not a reset. Summarize what's already known back to the user in one or two lines, then focus questions on what's missing or has changed.

## 2. Interview, one question at a time

Cover these dimensions **in this order** — within a dimension, ask however many questions and in whatever grouping feels natural, but don't move to the next dimension until the current one is resolved or explicitly deferred by the user:

- Domain language — the terms specific to this project and what they precisely mean
- Target personas and user journey
- Functional scope — what the product must do
- Existing tech stack and codebase context (greenfield or existing repo, language/framework/runtime choices)
- Technical constraints and third-party integrations
- Non-functional requirements (performance, security, scalability, availability)
- Testing strategy (unit/integration/e2e, existing frameworks and CI setup)
- Success metrics and definition of done

Rules for the interview itself:

- **One question at a time.** Ask, wait for the answer, then continue — don't dump a list of 7 questions on the user.
- **Offer a recommended answer with each question whenever the user (in this conversation) or the codebase (on disk) has already given you at least one concrete signal pointing toward it** — a stated preference, a similar existing pattern, a dependency already in place. Let the user confirm, correct, or override it. Only ask fully open-ended when no such signal exists yet.
- **If a question can be answered by exploring the codebase, explore instead of asking.** Don't make the user restate what's already visible in the repo.
- **Challenge fuzzy or conflicting language.** If a term the user just used conflicts with something already in `docs/Context.md`, or is vague/overloaded, stop and pin it down before moving on: "Your glossary defines X as ___, but you seem to mean something different here — which is it?"
- Don't ask about anything already answered elsewhere in the conversation or already recorded in `docs/Context.md`/an ADR.

## 3. Update Context.md inline, as you go — never batched

The moment a piece of domain language, scope, or a requirement is resolved, write it to `docs/Context.md` right there, in that turn. Do not wait until the end of the session to write a summary — by the time the conversation moves to the next topic, the previous one should already be on disk. See [CONTEXT-FORMAT.md](./CONTEXT-FORMAT.md) for the exact structure and section rules.

## 4. Offer an ADR sparingly, inline, the moment it qualifies

Only propose recording an ADR when **all three** are true:

1. **Hard to reverse** — the cost of changing your mind later is meaningful
2. **Surprising without context** — a future reader will wonder "why did they do it this way?"
3. **The result of a real trade-off** — there were genuine alternatives and you picked one for specific reasons

If any of the three is missing, don't create one — most technical choices in a conversation don't qualify, and an ADR for every minor pick just becomes noise nobody reads. When it does qualify, confirm the decision with the user, then write it to `docs/adr/NNNN-slug.md` immediately (same turn, not batched later). See [ADR-FORMAT.md](./ADR-FORMAT.md) for the format and numbering.

## 5. Close the session

Once every dimension from step 2 has either a corresponding entry in `docs/Context.md` or an explicit "deferred" note from the user, present a short final summary of what's now in `docs/Context.md` and which ADRs were recorded this session, and stop.

## 6. Use available CLI tools to explore

See [AVAILABLE-TOOLS.md](../AVAILABLE-TOOLS.md) for the full list. No tool prescription — pick whichever fits the job:

- **Search codebase** — `rg`, `fd` for patterns or file types
- **Query data** — `jq`, `sqlite3`, `pgcli` for structured info
- **Fetch from web/APIs** — `curl`, `xh` to verify integrations or fetch docs
- **Check git history** — standard `git log`, `git diff` (git is always available)

Don't ask the user for info you can derive from exploring the codebase or APIs — use the tools.

## Out of scope

Do not write a PRD here — that's `/to-prd-issues`'s job, reading from what you produce.
