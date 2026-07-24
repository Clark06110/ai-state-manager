# ai-state-manager (`ai-sm`)

Dev workflows as **XState v5 state machines** that hand cognitive work to **Claude Code skills**, built around a GitLab Community Edition flow: vision → PRD/issues → TDD implementation, with real branches and Merge Requests.

> This README (including the diagrams) is meant to track the actual code, not the code's intent when it was written. If you change a workflow's states, a skill's behavior, or the GitLab integration, update the matching section/diagram here in the same change — see `CLAUDE.md`.

```bash
npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git
# ^ also scaffolds .claude/skills/{grill,to-prd-issues,tdd} into your repo automatically
npx ai-sm run    # interactive orchestrator
```

> **Heads up**: every `claude` session `ai-sm` launches — interactive skills and the headless `code-review` workflow alike — runs with `--dangerously-skip-permissions` (no per-tool approval prompts). Only run this against repos/environments you already trust.

## Why two layers?

Conversations (asking questions, writing a PRD, doing TDD) are **not** deterministic — you want a real, free-flowing exchange with Claude. Branching, merging, opening MRs, and checking "did the test actually pass" **are** deterministic — you want that to be reliable and resumable, not something an LLM narrates.

So the tool splits the work in two:

- **Skills** (`.claude/skills/*/SKILL.md`) hold all the conversational, cognitive work. They run as a normal **interactive Claude Code session** — the terminal is handed to `claude` and you talk to it directly, exactly like using Claude Code yourself.
- **XState machines** (`src/workflows/*.machine.ts`) hold the mechanical work: launching a skill, then — once the session ends — checking what it actually produced on disk, running the real test suite, creating branches, opening Merge Requests, and persisting progress so a run can be resumed if interrupted.

```mermaid
sequenceDiagram
    participant X as XState machine
    participant H as You
    participant C as claude (interactive)
    participant D as Disk / Git / GitLab

    X->>C: spawn `claude "/grill demo" --dangerously-skip-permissions` (stdio inherited)
    C->>H: asks questions, proposes ADRs
    H->>C: answers, approves
    C->>D: writes Context.md, docs/adr/*.md
    C-->>X: session exits
    X->>D: checks Context.md exists
    alt artifact present
        X->>X: done
    else missing (Ctrl+C, crash)
        X->>H: arrow-key menu — Retry / Abort
    end
```

XState never sees what was said in the conversation — only the files left behind, and (for `/tdd`) the actual exit code of the test suite. It doesn't trust the agent's word for it.

## The three skills

| Skill | Machine | Reads | Produces |
|---|---|---|---|
| **`/grill`** | `grill.machine.ts` | `Context.md`, `docs/adr/*.md` (if resuming) | `Context.md` (domain language, personas, scope, stack, constraints, NFRs, test strategy, success criteria) + one `docs/adr/NNNN-*.md` per architecture decision — both written **inline as each point resolves**, not batched at the end |
| **`/to-prd-issues`** | `toPrdIssues.machine.ts` | `Context.md` + all ADRs | `<project>.prd.md` + one `issues/<ID>-*.md` per vertical-slice issue (id/title/status frontmatter, acceptance criteria, files to touch, tests to write) as the local working copy, plus matching **GitLab work items** (PRD as a parent issue, slices as children) created directly by the skill via `glab` |
| **`/tdd`** | `develop.machine.ts` (one invocation per issue) | one issue file | code + tests, via a strict **RED → GREEN → REFACTOR** cycle |

The interview style, the ADR/Context conventions, and the vertical-slice issue breakdown are adapted from [Loulen/prompt-driven-software-factory](https://github.com/Loulen/prompt-driven-software-factory) — see `templates/skills/grill/ADR-FORMAT.md` and `CONTEXT-FORMAT.md` for the exact rules this project uses.

```mermaid
flowchart LR
    subgraph "grill"
        A["/grill"] --> A1["Context.md"] & A2["docs/adr/*.md"]
    end
    subgraph "to-prd-issues"
        B["/to-prd-issues"] --> B1["*.prd.md"] & B2["issues/*.md"] & B3["GitLab work items<br/>(PRD=parent, slices=children)"]
    end
    subgraph "develop (per issue)"
        C["/tdd"] --> C1["code + tests"]
    end
    A1 & A2 -.-> B
    B1 & B2 & B3 -.-> C
```

Skills are just `.claude/skills/<name>/SKILL.md` files — plain Claude Code skills, nothing `ai-sm`-specific about the format. You can invoke them directly in any interactive Claude Code session too (`/grill my-project`), with or without `ai-sm` around them; `ai-sm` is what turns them into a repeatable, resumable, git/GitLab-aware pipeline.

## The pipeline

```mermaid
flowchart LR
    G[grill] -->|Context.md + ADRs| P[to-prd-issues]
    P -->|"PRD + issues/*.md<br/>+ pushed prdBranch"| D[develop]
    D -->|every issue merged| M{{"final MR<br/>prdBranch → baseBranch"}}
```

Each stage is a standalone `ai-sm` workflow (`ai-sm start grill|to-prd-issues|develop`) and can also be chained interactively via `ai-sm run`, which offers to carry the relevant context (branch name, working dir, GitLab settings) into the next stage automatically.

## Branch model (GitLab CE)

`develop` never merges an issue straight into `main`. Every issue branches off the **PRD branch**, and only the PRD branch (once every issue is in) merges into `main`/`baseBranch`:

```mermaid
graph TD
    main --> prdBranch["feature/&lt;project&gt;<br/>(the PRD branch)"]
    prdBranch --> issue1["issue/CODE-001-*"]
    prdBranch --> issue2["issue/CODE-002-*"]
    issue1 -.->|"MR, or merge --no-ff"| prdBranch
    issue2 -.->|"MR, or merge --no-ff"| prdBranch
    prdBranch -.->|final MR| main
```

If the repo's `git remote` looks like GitLab and a `GITLAB_TOKEN` is set (see [Running it](#running-it)), every merge above is a real **Merge Request**, opened via `glab mr create` and auto-merged via `glab mr merge --auto-merge` (which waits on CI if a pipeline is running) — no repo URL to configure, `glab` reads it straight from `git remote -v`. Otherwise `ai-sm` falls back to a plain local `git merge --no-ff` + push — same branch topology, no MR.

## Inside `develop`: the TDD loop

This is the most involved machine — one issue at a time, with a real red/green check (the test suite is actually re-run, independently of what the `/tdd` session claims). The test command is auto-detected from the repo — see the [supported project types](#supported-project-types) below.

```mermaid
stateDiagram-v2
    [*] --> ensuringSkills
    ensuringSkills --> checkingGitlab: static check, no network call
    checkingGitlab --> loadingIssues
    loadingIssues --> checkingNextIssue

    checkingNextIssue --> creatingBranch: issues remain
    checkingNextIssue --> mergingPrdIntoBase: none left, GitLab configured
    checkingNextIssue --> [*]: none left, no GitLab

    creatingBranch --> runningTdd: branch off prdBranch
    runningTdd --> gettingDiff: "/tdd <issue file>" session ends
    gettingDiff --> verifyingGreen: real test command, auto-detected
    verifyingGreen --> runningTdd: red, attempts < 3
    verifyingGreen --> awaitingDiffReview: green, or 3 attempts reached

    awaitingDiffReview --> collectingChangeRequest: menu — Request changes
    awaitingDiffReview --> updatingIssueStatus: menu — Approve
    awaitingDiffReview --> [*]: menu — Abort
    collectingChangeRequest --> runningTdd: free-text description
    updatingIssueStatus --> committingIssue: status → done
    committingIssue --> mergingIssueViaMr: GitLab configured
    committingIssue --> mergingIssueDirect: no GitLab
    mergingIssueViaMr --> checkingNextIssue
    mergingIssueDirect --> checkingNextIssue

    mergingPrdIntoBase --> [*]
```

## Supported project types

`ai-sm` itself, `/grill`, `/to-prd-issues`, and the git/GitLab mechanics are language-agnostic — none of them look at what's inside the target repo. **Installing/running `ai-sm` doesn't depend on the target project's language either**: `npx github:Clark06110/ai-state-manager <command>` works in any directory, with or without a `package.json` — you don't need the target repo to be a Node project to add `ai-sm` as a devDependency of your tooling. (`npm install --save-dev git+https://...` also works the same way in any repo; it just adds/uses a `package.json` if there wasn't one.)

The one place that *is* stack-aware is `develop`'s independent test re-run (`testRunnerActor.ts`) — it needs to know how to actually execute your test suite to verify `/tdd`'s red/green claims, rather than trusting the agent's word for it. It detects the stack from a manifest file at the repo root:

| Language / ecosystem | Detected via | Test command run |
|---|---|---|
| Node.js / TypeScript | `package.json` | `npm test` |
| Python | `pytest.ini` or `pyproject.toml` | `pytest` |
| Go | `go.mod` | `go test ./...` |
| Rust | `Cargo.toml` | `cargo test` |
| Java (Maven) | `pom.xml` | `./mvnw test` (or `mvn test` if no wrapper) |
| Java / Kotlin (Gradle) | `build.gradle` or `build.gradle.kts` | `./gradlew test` (or `gradle test` if no wrapper) |
| Ruby | `Gemfile` | `bundle exec rspec` |
| PHP | `composer.json` | `composer test` |
| .NET / C# | any `*.csproj` or `*.sln` | `dotnet test` |
| Anything else | — | `develop` fails at `verifyingGreen` with "Could not detect a test command" — `/grill`/`/to-prd-issues` still work fine, only the automated TDD verification is affected |

Don't see your stack, or use a non-default test command? Extend `detectTestCommand` in `src/actors/testRunnerActor.ts` (and mirror the same list in `templates/skills/tdd/SKILL.md` so the skill's own test run matches what gets independently re-verified afterward).

## Commands

Same subcommands everywhere — only the invocation prefix changes per environment (`--inspect` opens the XState inspector on `localhost:4444`, Docker needs `--service-ports` for that port to actually be reachable).

| Does | devDependency / `npx` | Docker |
|---|---|---|
| One-time `claude` auth | `claude auth login` (outside `ai-sm`, on the host) | `docker compose run --rm -it login` |
| Re-scaffold `/grill`, `/to-prd-issues`, `/tdd` into `.claude/skills/` — `npm install` already does this once automatically; use this to restore a deleted/customized skill (idempotent; `--force` to overwrite) | `npx ai-sm init [dir]` | `docker compose run --rm -it ai-sm init` |
| Interactive orchestrator — pick a workflow, fill in inputs, chain into the next stage | `npx ai-sm run` | `docker compose run --rm -it ai-sm run` |
| ...with the XState inspector | `npx ai-sm run --inspect` | `docker compose run --rm -it --service-ports ai-sm run --inspect` |
| Run one workflow non-interactively (`grill`, `to-prd-issues`, `develop`, `code-review`) | `npx ai-sm start <workflow> --input '<json>'` | `docker compose run --rm ai-sm start <workflow> --input '<json>'` |
| List available workflows | `npx ai-sm workflows` | `docker compose run --rm ai-sm workflows` |
| Show a run's status (most recent if omitted) | `npx ai-sm status [runId]` | `docker compose run --rm ai-sm status [runId]` |
| Resume a paused/interrupted run | `npx ai-sm resume <runId>` | `docker compose run --rm ai-sm resume <runId>` |
| List all runs | `npx ai-sm list [--status <filter>]` | `docker compose run --rm ai-sm list [--status <filter>]` |

Every state transition is persisted (`~/.ai-state-manager/runs/<runId>/snapshot.json` — inside the container for the Docker path, i.e. the `ai-sm-data` volume), so `resume` picks a machine back up exactly where it left off — including mid-way through the `develop` loop, issue by issue.

## Running it

### Prerequisites

| Requirement | Why | Mandatory? |
|---|---|---|
| **Node.js ≥ 20.6** (devDependency/`npx` path only — bundled inside the image for Docker) | runs `ai-sm` itself, regardless of the target project's own language | Yes |
| **`git`**, and the target directory is **already a git repo with an `origin` remote** | every workflow branches/commits/pushes against it (`gitActor.ts`) | Yes |
| **`claude`** installed and authenticated (`claude auth login`) | every `/grill`, `/to-prd-issues`, `/tdd` session | Yes |
| **`glab`** installed and authenticated, + `GITLAB_TOKEN` (e.g. via `.env-dev`) | GitLab work items (`/to-prd-issues`) and Merge Requests (`develop`) | No — omit either and `ai-sm` falls back to local-only issues + direct `git merge --no-ff`, no GitLab calls at all |

### Two environments, same `ai-sm` underneath

| Environment | When to use | One-time setup |
|---|---|---|
| **devDependency / `npx`** (recommended) | `claude`/`git`/`glab` already installed and configured locally | `npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git` (optional — `npx github:Clark06110/ai-state-manager <command>` works even without installing it) |
| **Docker** | Those CLIs aren't installed/configured, or you want a reproducible environment (e.g. CI) — bundles `claude`/`git`/`glab`, no Node needed on the host | `docker compose build`, then `docker compose run --rm -it login` (one-time OAuth for `claude`, persisted in a volume) |

Either way, run it **from inside the target repo** (devDependency: literally `cd` there; Docker: bind-mount it as `/workspace`) — `workingDir` defaults to `process.cwd()`/`/workspace`, so `develop`'s `/tdd` sessions edit that repo's files directly. Drop a `.env-dev` (gitignored, see `.env-dev.example`) with `GITLAB_TOKEN=...` at the repo root and it's picked up automatically at startup (`process.loadEnvFile()`, no dependency needed) — no repo URL to configure, `glab` reads the project straight from `git remote -v`.

See `CLAUDE.md` for internal architecture notes.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
