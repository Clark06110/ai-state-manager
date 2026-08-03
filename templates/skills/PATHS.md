# File & Directory Conventions

Every skill in this pipeline (`/grill`, `/to-prd-issues`, `/tdd`, `/k8s-diagnose`) reads and
writes durable project artifacts at fixed, predictable locations under `docs/` at the repo
root. No skill should invent a different location — if a new artifact type is ever needed,
add it here first.

| Artifact | Location | Written by | Read by |
|---|---|---|---|
| Durable project context | `docs/Context.md` | `/grill` | `/to-prd-issues` |
| Architecture decision records | `docs/adr/NNNN-slug.md` | `/grill` | `/to-prd-issues` |
| Product requirements doc | `docs/prd/<slug>.prd.md` | `/to-prd-issues` | humans, future sessions |
| Implementation issues | `docs/issues/<ID>-slug.md` | `/to-prd-issues` | `/tdd` |
| Kubernetes diagnosis reports | `docs/k8s-diagnosis/<slug>.md` | `/k8s-diagnose` | humans |

Rules:

- Create each directory lazily — only when the first file in it is actually written.
- All paths are relative to the repo root (the working directory the skill was invoked in),
  never absolute.
- `<slug>` is the kebab-case project name. `<ID>` is `<PROJECT>-NNN` (see
  `to-prd-issues/SKILL.md` for how `<PROJECT>` is derived).
- When invoked through `ai-sm`, the exact `Context.md`/ADR/PRD/issues paths are also passed
  explicitly in the prompt — this file is the fallback convention for a manual, standalone
  invocation (e.g. typing `/grill my-project` directly in Claude Code without `ai-sm`).
