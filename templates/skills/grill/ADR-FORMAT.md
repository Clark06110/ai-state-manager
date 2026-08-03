# ADR Format

ADRs live in `docs/adr/` and use sequential numbering: `0001-slug.md`, `0002-slug.md`, etc. See [PATHS.md](../PATHS.md) for how this fits with the other artifact locations.

Create the `docs/adr/` directory lazily — only when the first ADR is actually needed.

## Template

```md
# {Short title of the decision}

{1-3 sentences: what's the context, what did we decide, and why.}
```

That's it. An ADR can be a single paragraph. The value is in recording *that* a decision was made and *why* — not in filling out sections.

## Optional sections

Only include these when they add genuine value. Most ADRs won't need them.

- **Status** frontmatter (`proposed | accepted | deprecated | superseded by ADR-NNNN`) — useful when decisions get revisited later
- **Considered Options** — only when the rejected alternatives are worth remembering
- **Consequences** — only when non-obvious downstream effects need to be called out

## Numbering

Scan `docs/adr/` for the highest existing number and increment by one.

## When to write one

All three of these must be true — see step 4 of `SKILL.md`:

1. **Hard to reverse** — the cost of changing your mind later is meaningful
2. **Surprising without context** — a future reader will look at the code and wonder "why on earth did they do it this way?"
3. **The result of a real trade-off** — there were genuine alternatives and you picked one for specific reasons

If a decision is easy to reverse, skip it — you'll just reverse it. If it's not surprising, nobody will wonder why. If there was no real alternative, there's nothing to record beyond "we did the obvious thing."

### What qualifies

- **Architectural shape.** "We're using a monorepo." "The write model is event-sourced, the read model is projected into Postgres."
- **Integration patterns.** "The billing module talks to ordering via events, not synchronous HTTP calls."
- **Technology choices that carry lock-in.** Database, message bus, auth provider, deployment target, GitLab vs GitHub. Not every library — just the ones that would take real effort to swap out.
- **Boundary and scope decisions.** "Customer data is owned by one module; others reference it by ID only." The explicit no's are as valuable as the yes's.
- **Deliberate deviations from the obvious path.** "We're using manual SQL instead of an ORM because X." Anything where a reasonable reader would assume the opposite — this stops the next person from "fixing" something that was deliberate.
- **Constraints not visible in the code.** "We can't use a managed DB because of a compliance requirement." "Response times must be under 200ms because of a partner API contract."
- **Rejected alternatives when the rejection is non-obvious.** If GraphQL was considered and REST was picked for subtle reasons, record it — otherwise someone suggests GraphQL again in six months.
