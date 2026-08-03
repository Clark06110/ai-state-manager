# Context.md Format

`docs/Context.md` is the durable reference every other skill (`/to-prd-issues`, `/tdd`) reads before doing anything. It is not a spec, a scratchpad, or a place for implementation decisions — those go in the PRD or in code. It's the project's shared vocabulary and standing constraints. See [PATHS.md](../PATHS.md) for how this fits with the other artifact locations.

Create it lazily — only when the first point below is actually resolved. Update it **inline, section by section, as each point resolves in conversation** — never as a single write-up at the end of the session.

## Structure

```md
# {Project Name}

{One or two sentence description of what this project is and why it exists.}

## Language

**{Term}**:
{One or two sentence definition of the term.}
_Avoid_: {other words that mean the same thing and should not be used instead}

## Personas

{Who uses this, and their journey through it — one entry per persona.}

## Scope

{What the product must do. Explicit non-goals belong here too if they've been settled.}

## Tech Stack

{Languages, frameworks, runtimes, package manager, existing repo or greenfield.}

## Constraints & Integrations

{Technical constraints and third-party integrations.}

## Non-Functional Requirements

{Performance, security, scalability, availability.}

## Testing Strategy

{Unit/integration/e2e approach, existing frameworks, CI setup.}

## Success Criteria

{Success metrics and definition of done.}

## Decisions

- [0001-title](docs/adr/0001-title.md) — one-line summary
- [0002-title](docs/adr/0002-title.md) — one-line summary
```

## Rules

- **Be opinionated in `## Language`.** When multiple words exist for the same concept, pick the best one and list the others under `_Avoid_`.
- **Keep definitions tight.** One or two sentences max. Define what a term IS, not what it does.
- **Only project-specific terms belong in `## Language`.** General programming concepts (timeouts, error types, common patterns) don't belong even if the project uses them extensively. Before adding a term, ask: is this specific to this project's domain, or just a general programming concept? Only the former belongs.
- **Every other section stays high-level and durable.** No file paths, no code, no implementation detail — that decays fast and belongs in the PRD/code instead.
- **`## Decisions` is a running index, not a duplicate of the ADRs.** One line per ADR (title + link + one-line summary), appended the same turn the ADR file is written — never batched.
- **Sections can be partially filled.** It's fine for a section to be thin or absent early in a project; fill it in whichever order the conversation naturally goes.
