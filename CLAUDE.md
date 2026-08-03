# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run build      # compile TypeScript → dist/
npm run dev        # run via tsx without building (development)
npm run typecheck  # type-check only, no emit
```

No test suite. Run `npm run typecheck` after changes.

**Keep `README.md` in sync, in the same change.** It's the public-facing description of the architecture (skills, XState machines, branch model, Mermaid diagrams) — whenever a change alters workflow states, skill behavior, GitLab integration, or CLI commands, update the corresponding README section/diagram as part of that same change, not as a follow-up. If a diagram's state names or flow no longer match the code, fix the diagram. Validate any modified Mermaid diagram (e.g. via the Mermaid Chart MCP tool if available) before considering the change done.

### Using it in another repo (devDependency, no Docker)

Published as a public package (Apache-2.0, github.com/Clark06110/ai-state-manager). In any target repo:

```bash
npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git
npx ai-sm run
```

`npm install` alone is enough: a `postinstall` hook (`scripts/provision-skills.cjs`) scaffolds `.claude/skills/{grill,to-prd-issues,tdd,k8s-diagnose}` into the target repo automatically, and a `prepare` hook (`scripts/prepare.cjs`) builds `dist/` — required because `dist/` is gitignored and a `git+https://...` install ships no prebuilt output. Both are plain `.cjs` scripts with no build-order dependency of their own: `provision-skills.cjs` only copies from `templates/skills/`, and `prepare.cjs` no-ops if `src/`/`tsconfig.json` aren't present (the case for the `Dockerfile`'s runtime stage, which gets `dist/` from the builder stage instead). Both also no-op when the install target resolves to `ai-state-manager`'s own package root (`INIT_CWD` check) — i.e. developing this repo itself, or either `Dockerfile` stage's own `npm ci` — so they never fire for the wrong reason. `npx ai-sm init [--force]` still exists to re-scaffold a skill you've deleted or customized.

Run from the target repo's root — `workingDir` defaults to `process.cwd()`, so `develop`'s `/tdd` sessions edit that repo's files directly, no bind-mounted volume involved. `ai-sm` loads `.env` then `.env-dev` from the current working directory on startup (`process.loadEnvFile()`, Node ≥20.6, no dependency). Put a GitLab PAT as `GITLAB_TOKEN` in the target repo's own `.env-dev` (gitignored, see `.env-dev.example`) — inherited by every subprocess (the interactive skill session, `glab`, `git`), so nothing needs to be re-entered at a prompt. There's no `remoteUrl` field anywhere: `glab` auto-detects the project from `git remote -v`.

This requires `claude`, `git`, and `glab` installed and configured on the machine running it — Docker (below) remains the reproducible alternative when that's not the case (e.g. CI).

### Docker

```bash
docker compose build
docker compose run --rm -it login                    # authenticate once (OAuth)
docker compose run --rm -it ai-sm init                # scaffold /grill, /to-prd-issues, /tdd, /k8s-diagnose into .claude/skills/ (idempotent)
docker compose run --rm -it ai-sm run                # interactive orchestrator (recommended)
docker compose run --rm -it --service-ports ai-sm run --inspect  # avec inspector sur localhost:4444
docker compose run --rm ai-sm start <workflow> --input '<json>'
docker compose run --rm ai-sm list
```

**Output files**: the container's `WORKDIR` is `/workspace`, bind-mounted to `./workspace/` by default.
All workflows write their files there (PRD, issues, reports). To use a different host path:

```bash
docker compose run --rm -v /my/project:/workspace -it ai-sm run
# or set WORKSPACE_DIR=/my/project in .env
```

Output locations per workflow:
- `grill` → `/workspace/docs/Context.md`, `/workspace/docs/adr/*.md`
- `to-prd-issues` → `/workspace/docs/prd/<projectSlug>.prd.md`, `/workspace/docs/issues/*.md`, a pushed `prdBranch`, and matching GitLab work items (if a GitLab remote is configured)
- `develop` → code files in `workingDir` (defaults to `/workspace`)
- `code-review` → `/workspace/code-review-report.md`
- `k8s-diagnose` → `/workspace/docs/k8s-diagnosis/<slug>.md` — read-only `kubectl` inspection, never mutates cluster state

## Architecture

**`ai-sm` CLI** orchestrates dev workflows modeled as **XState v5 state machines** that delegate cognitive work to **Claude Code CLI**. State is persisted to disk on every transition, enabling pause/resume.

### Workflow pipeline: `grill` → `to-prd-issues` → `develop`

The conversational steps run as **interactive Claude Code sessions** (`interactiveClaudeActor.ts`, stdio inherited — the human talks directly to Claude), invoking one of four skills bundled under `templates/skills/*/` (`SKILL.md` plus annex files — `grill/{ADR-FORMAT,CONTEXT-FORMAT}.md`, the shared `PATHS.md` — copied file-by-file into the target repo's `.claude/skills/`, via `ai-sm init` or automatically on first run of `grill`/`to-prd-issues`/`develop`/`k8s-diagnose`, see `skillProvisionActor.ts`). Before spawning `claude` for `grill`/`to-prd-issues`/`k8s-diagnose`, the machine asks for optional free-text extra instructions (`humanActor.ts`), appends them to the computed slash-command prompt, and prints the exact result before sending it — see the `composingPrompt` state in `grill.machine.ts`/`toPrdIssues.machine.ts`/`k8sDiagnose.machine.ts`. XState never sees that conversation — after the session exits, it verifies success purely from artifacts on disk (and, for `develop`, by independently re-running the real test suite — never by trusting the agent's self-report).

| Workflow | Skill invoked | Produces |
|---|---|---|
| `grill.machine.ts` | `/grill` | `docs/Context.md` + `docs/adr/*.md`, updated **inline as the conversation progresses** (never batched) — see `templates/skills/grill/{CONTEXT-FORMAT,ADR-FORMAT}.md` and `templates/skills/PATHS.md` |
| `toPrdIssues.machine.ts` | `/to-prd-issues` | `docs/prd/<project>.prd.md` + `docs/issues/*.md` (vertical-slice issues) as the local working copy, plus matching **GitLab work items** (PRD = parent issue, issues = children) created by the skill itself via `glab` — XState only creates + pushes the `prdBranch` (`feature/<slug>`) afterward |
| `develop.machine.ts` | `/tdd` per issue | Implements each issue via a red-green-refactor cycle, verified by actually re-running the test suite (`testRunnerActor.ts`), then merges into `prdBranch` — as a GitLab Merge Request with auto-merge if a GitLab remote + `GITLAB_TOKEN` are detected (`mergeRequestActor.ts`), otherwise a direct `git merge --no-ff` (`gitActor.ts`) |

Once every issue is merged, `develop` opens a final MR from `prdBranch` into `baseBranch` (only when a GitLab remote was detected).

`k8sDiagnoseMachine.ts` and `codeReview.machine.ts` are both separate, standalone workflows — not part of the grill → to-prd-issues → develop pipeline, no `next` chaining. `k8sDiagnose.machine.ts` invokes the `/k8s-diagnose` skill (interactive, like grill) which is restricted to read-only `kubectl` subcommands (`get`/`describe`/`logs`/`events`/`top`/`cluster-info`/`api-resources`/`explain`/`version` — see `templates/skills/k8s-diagnose/SKILL.md` §0) and writes one `docs/k8s-diagnosis/<slug>.md` report per run; since the report's filename isn't predictable ahead of time (unlike `Context.md`), artifact verification diffs the directory listing before/after the session instead of checking a fixed path. `codeReview.machine.ts` is headless (`claudeActor.ts`'s `--print` mode, no skill file) — analyze → suggest fixes → report.

The three interview-style skills' content (`grill`, `to-prd-issues`, `tdd` — ADR/Context conventions, vertical-slice issue breakdown) is adapted from [Loulen/prompt-driven-software-factory](https://github.com/Loulen/prompt-driven-software-factory) — worth reading directly for the reasoning behind those conventions. `k8s-diagnose` is unrelated to that lineage.

### Data flow

```
ai-sm start <workflow> --input '{"key":"val"}'
  → startCommand → workflowRegistry[name]
  → startWorkflow(machine, name, input)
    → createActor(machine, { input: { runId, ...input } })
    → actor.subscribe(snapshot → SnapshotStore.save + RunRegistry.update)
    → actor.start()  — machine runs to terminal state, all I/O via actors
```

### Key modules

| Path | Role |
|---|---|
| `src/actors/claudeActor.ts` | `spawnClaude(args, opts?)` — headless `claude --print`/`-p` subprocess, returns `Promise<StepOutput>` (used by `codeReview.machine.ts` only now) |
| `src/actors/interactiveClaudeActor.ts` | `spawnClaudeInteractive({prompt, cwd})` — hands the terminal to `claude` (stdio inherited) to run a skill conversationally; never rejects on non-zero exit, only on a failed spawn |
| `src/actors/claudeBinary.ts` | Shared `CLAUDE_BIN` resolution, used by both claude actors |
| `src/actors/humanActor.ts` | `humanActor` — reads stdin from user, returns `Promise<string>` |
| `src/actors/gitActor.ts` | `createBranchActor`, `pushBranchActor`, `commitAndPushActor`, `getDiffActor`, `mergeIntoBranchActor` (fallback merge path when GitLab isn't detected) |
| `src/actors/mergeRequestActor.ts` | `detectGitlabRemoteActor` (static check: does `git remote` look like GitLab and is `GITLAB_TOKEN` set — no network preflight), `createMergeRequestActor`, `mergeRequestStatusActor`, `createAndMergeMergeRequestActor` — GitLab MRs via `glab mr create`/`glab mr merge --auto-merge`, with polling |
| `src/actors/testRunnerActor.ts` | `runTestSuiteActor` — detects and actually re-runs the test suite (Node/Python/Go/Rust/Java-Maven/Java-Gradle/Ruby/PHP/.NET — see its `detectTestCommand`), independent of the `/tdd` session's own report |
| `src/actors/skillProvisionActor.ts` | `provisionSkills(workingDir)` / `ensureSkillsActor` — idempotently copies every file of `templates/skills/*` (plus the shared `PATHS.md`) into `.claude/skills/`, per file rather than per skill, so a previously-scaffolded skill still picks up newly added annex files |
| `src/workflows/docPaths.ts` | Single source of truth for target-repo artifact paths (`getContextPath`/`getAdrDir`/`getPrdPath`/`getIssuesDir`/`getK8sDiagnosisDir`) — mirrors `templates/skills/PATHS.md`, consumed by `grill.machine.ts`/`toPrdIssues.machine.ts`/`k8sDiagnose.machine.ts` |
| `src/workflows/markdownArtifact.ts` | Shared issue frontmatter parser (`parseIssueFile`/`parseIssueBlocks`), `updateFrontmatterField`, `extractProjectCode`/`extractProjectSlug` |
| `src/workflows/machineHelpers.ts` | `failOnError()` — shared `onError` transition (assign error → `failed`) |
| `src/runner/WorkflowRunner.ts` | `startWorkflow` / `resumeWorkflow` — XState lifecycle + persistence |
| `src/runner/SnapshotStore.ts` | Per-run: `snapshot.json` (XState state) + `meta.json` (metadata) |
| `src/runner/RunRegistry.ts` | Global `registry.json` flat index of all runs |
| `src/workflows/index.ts` | `workflowRegistry` — map of name → `AnyStateMachine` |

### UX principle — text input vs menus

**Rule**: text input from the user is reserved exclusively for conversing with the AI (i.e. inside `humanActor` — answering Claude's open-ended questions, describing requested changes). Every other interaction — navigation, binary/ternary choices, confirmations, structured selections — must use `selectMenu`, **even when it's embedded inside what feels like a review step**: a diff review's verdict (Approve / Request changes / Abort) and a failed session's retry choice (Retry / Abort) are fixed-option decisions, so they're `selectMenu`; only the free-text description that follows "Request changes" is `humanActor`.

| Interaction | Use |
|---|---|
| Retry/abort after a failed session, diff-review verdict (Approve/Request changes/Abort) | `selectMenu` from `src/cli/menu.ts` |
| Choosing a workflow, action, or option from a fixed list | `selectMenu` from `src/cli/menu.ts` |
| Open-ended Q&A during a skill session, or free-text feedback once "Request changes" is picked | `humanActor` (multiline or single-line text) |
| Collecting a free-text value with no predefined options | `askLine` (last resort — only when truly open-ended) |

`selectMenu(title, items)` renders an arrow-key / Enter selector. Falls back to numbered input when stdin is not a TTY.

Never add a raw Y/n or plain-text `askLine` for anything that has a predictable set of answers — model it as a `selectMenu` instead.

---

### Adding a workflow

1. Create `src/workflows/<name>.machine.ts`:
   - `setup({ types: { context, events, input }, actors }).createMachine(...)`
   - Actors: `fromPromise` wrapping `spawnClaude(['--print', prompt])` for single-shot text generation, `interactiveClaudeActor` for a conversational skill (`/skill-name args`, stdio inherited), or `humanActor` for a plain stdin prompt/approval
   - Chain outputs via `context.stepOutputs[stateName]` or machine-specific context fields
   - Prefer `failOnError()` (`machineHelpers.ts`) over hand-rolled `onError: {target:'failed', actions: assign(...)}` boilerplate
2. Register in `src/workflows/index.ts`.

### `spawnClaude` vs `spawnClaudeInteractive`

- **`spawnClaude` (`claudeActor.ts`, headless)** — Linux/Docker: direct `child_process.spawn`, reads OAuth creds from `~/.claude/` (file-based). Windows dev: `node-pty` pseudo-TTY → Windows Credential Manager. Only used by `codeReview.machine.ts` now (single-shot `--print` prompts with no human back-and-forth).
- **`spawnClaudeInteractive` (`interactiveClaudeActor.ts`)** — used by `grill`/`toPrdIssues`/`develop`/`k8sDiagnose` to run a skill (`/grill`, `/to-prd-issues`, `/tdd`, `/k8s-diagnose`) conversationally: `spawn(CLAUDE_BIN, [prompt], { cwd, stdio: 'inherit' })`, same on every platform (no `node-pty` needed — the real terminal is inherited directly). The calling XState machine can't see what was said; it only checks artifacts on disk (and, for `/tdd`, re-runs the test suite) once the session exits.

Both actors unconditionally append `--dangerously-skip-permissions` to every `claude` invocation — no tool-use approval prompts, ever, interactive or headless. There is no flag/env var to turn this off; if that's ever needed, it has to be added deliberately, not assumed. Only run `ai-sm` against repos/environments you already trust.

### Persistence

Every XState transition → `SnapshotStore.saveSnapshot()` → `~/.ai-state-manager/runs/<runId>/snapshot.json`.
Resume: `createActor(machine, { snapshot })` restores exact state, re-invokes the active `fromPromise` actor.

### Status derivation (`WorkflowRunner.ts`)

Terminal state named `failed` → status `'failed'`. Any other terminal state → `'done'`. Non-terminal → `'running'`.
