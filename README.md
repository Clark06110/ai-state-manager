# ai-state-manager (`ai-sm`)

**Reproducible, resumable dev workflows** — XState v5 state machines orchestrating Claude Code skills.

Bridge the trust gap: Claude does the creative work (interviews, PRD writing, TDD), XState verifies every step (artifacts on disk, test suite actually passes, branches merge). Built on GitLab CE but works anywhere: vision → PRD/issues → TDD, with real branches and Merge Requests (or direct git merge).

**Why this over raw Claude?**
- **Resumable** — crash mid-way? Snapshot saved, restart from where you left off.
- **Verifiable** — not trusting the agent's word: checking actual artifacts, running real test suite, verifying MR status.
- **Integrated** — branches, commits, PRs, issues — all wired together, not a manual workflow between terminal and web.
- **Programmable** — workflows are XState machines; extend, script, CI/CD, or use as a library.

> This README (including the diagrams) is meant to track the actual code, not the code's intent when it was written. If you change a workflow's states, a skill's behavior, or the GitLab integration, update the matching section/diagram here in the same change — see `CLAUDE.md`.

```bash
npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git
# ^ also scaffolds .claude/skills/{grill,to-prd-issues,tdd,k8s-diagnose} into your repo automatically
npx ai-sm run    # interactive orchestrator
```

### Quick start (5 minutes)

```bash
cd my-project/
npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git
npx ai-sm run
# → Pick "grill" → answer interview questions → writes docs/Context.md + ADRs
# → Pick "to-prd-issues" → writes PRD + issues → optionally creates GitLab work items
# → Pick "develop" → implements each issue via red-green-refactor, opens MRs
```

That's it. No config, no credentials to paste — `claude` reads OAuth from `~/.claude/`, `git` from `git remote`, `glab` from `GITLAB_TOKEN` in `.env-dev` (optional).

> **Heads up**: every `claude` session `ai-sm` launches — interactive skills and the headless `code-review` workflow alike — runs with `--dangerously-skip-permissions` (no per-tool approval prompts). Only run this against repos/environments you already trust.

## How it works

**Skills + State Machines = Workflow**

- **Skills** (`.claude/skills/*/SKILL.md`): Conversational work you do with Claude. `grill` asks questions, `to-prd-issues` synthesizes PRD, `develop` writes code. You talk directly to Claude, just like Claude Code CLI.
- **Machines** (`src/workflows/*.machine.ts`): Orchestrate skills, verify outputs, persist progress. After each skill finishes, machine checks: "Did it produce Context.md? Did tests pass? Merge OK?" If not, offer retry.

**Why split?**
- Conversations aren't deterministic — you want real back-and-forth with Claude
- Verification *is* deterministic — test suites pass or fail, files exist or don't
- Splitting lets Claude do the hard thinking, XState do the reliable checking + resuming

**What happens when you run a step:**

```
1. You pick "grill" from menu
2. XState machine starts
3. Machine spawns: claude /grill myproject --dangerously-skip-permissions
4. You talk to Claude (normal Claude Code session)
5. Claude writes docs/Context.md + docs/adr/*.md
6. Session ends
7. Machine checks: "Does Context.md exist?"
   ✓ Yes → mark as done, show menu
   ✗ No → offer "Retry" or "Abort"
8. You pick next step or exit
```

## The dev-pipeline workflow

**Purpose**: Build a feature end-to-end: vision → design → implementation → merge.

**How to use**:

```bash
npx ai-sm run
# → Select "dev-pipeline"
# → Enter: projectName, workingDir, baseBranch
# → Menu appears:
#   ✓ grill
#     to-prd-issues
#     develop
#     Done
```

**The three steps** (run in any order, repeat as needed):

1. **grill** — Interview: "What's the system? Who uses it? How tested?" → outputs `docs/Context.md` + `docs/adr/*.md`

2. **to-prd-issues** — Design: Reads Context.md/ADRs → outputs `docs/prd/*.md` + `docs/issues/*.md` (vertical-slice issues, each implementable in one session)

3. **develop** — Code: Reads issues → red-green-refactor per issue (3 retries max) → verify tests pass → merge into feature branch → final merge to main

**After each step**: Machine shows menu again. You pick next (grill, to-prd-issues, develop, Done) or exit.

**Example flows**:
- Typical: grill → to-prd-issues → develop
- Already have PRD: skip grill, start with to-prd-issues
- Iterate: finish develop, re-run to-prd-issues (overwrites PRD), develop again

## Individual workflows

If you want one step in isolation (e.g., just code review, no interview):

| Workflow | What it does |
|---|---|
| `grill` | Interview only; produces Context.md + ADRs |
| `to-prd-issues` | Design only; reads Context, writes PRD + issues |
| `develop` | Code only; reads issues, implements + tests + merges |
| `code-review` | Review a code snippet (headless, no Claude conversation) |
| `k8s-diagnose` | Debug a Kubernetes cluster (read-only, never mutates) |

### Available CLI tools in skills

Each skill has access to a curated set of CLI tools (email, web search, social media, databases, file search, git, task management, chat) — see `templates/skills/AVAILABLE-TOOLS.md`. Claude is **not prescriptively told which tool to use** for each task; instead, it's given the full list and can pick whichever tool best solves the problem. This allows organic tool choice without needing separate prompts for each variant:

- `/grill` uses tools to explore the codebase instead of asking the user to restate what's already visible
- `/to-prd-issues` can query databases, fetch APIs, or search git history to verify design decisions
- `/tdd` can inspect databases, check existing tests, or call APIs while implementing
- `/k8s-diagnose` uses `kubectl` (read-only) for diagnosis, then can use general tools for follow-up analysis

`/k8s-diagnose` is standalone, like `code-review` below — it doesn't chain into anything and isn't part of the `grill → to-prd-issues → develop` pipeline.

```mermaid
flowchart LR
    subgraph "grill"
        A["/grill"] --> A1["docs/Context.md"] & A2["docs/adr/*.md"]
    end
    subgraph "to-prd-issues"
        B["/to-prd-issues"] --> B1["docs/prd/*.prd.md"] & B2["docs/issues/*.md"] & B3["GitLab work items<br/>(PRD=parent, slices=children)"]
    end
    subgraph "develop (per issue)"
        C["/tdd"] --> C1["code + tests"]
    end
    subgraph "k8s-diagnose (standalone)"
        K["/k8s-diagnose"] --> K1["docs/k8s-diagnosis/*.md"]
    end
    A1 & A2 -.-> B
    B1 & B2 & B3 -.-> C
```

Skills are just plain files under `.claude/skills/` — mostly `<name>/SKILL.md`, plus a couple of annex files (`grill/ADR-FORMAT.md`, `grill/CONTEXT-FORMAT.md`, and the shared `PATHS.md`) — nothing `ai-sm`-specific about the format. You can invoke them directly in any interactive Claude Code session too (`/grill my-project`), with or without `ai-sm` around them; `ai-sm` is what turns them into a repeatable, resumable, git/GitLab-aware pipeline.

## Running workflows

**Three ways:**

1. **Interactive menu** (recommended)
   ```bash
   npx ai-sm run
   ```
   Pick workflow from menu, then pick steps. Guided, hard to mess up.

2. **Single workflow**
   ```bash
   npx ai-sm run → Select "grill" (or to-prd-issues, develop, code-review, k8s-diagnose)
   ```
   Run one workflow, one time, then exit.

3. **Resume interrupted run**
   ```bash
   npx ai-sm status         # See all runs, their IDs, status (done/failed)
   npx ai-sm resume <runId> # Continue from where you left off
   ```
   Every step saves state to disk. If Claude crashes, you don't restart from zero.

**All runs are persistent**: `~/.ai-state-manager/runs/<runId>/`

```mermaid
stateDiagram-v2
    [*] --> validating: Input projectName<br/>workingDir, baseBranch
    validating --> menu: Validation ok
    
    menu --> grill: Pick grill
    menu --> prd: Pick to-prd-issues
    menu --> dev: Pick develop
    menu --> [*]: Pick Done
    
    grill --> menu: grill done → menu
    prd --> menu: prd done → menu
    dev --> menu: develop done → menu
    
    note right of menu
        Menu shows:
        ✓ grill (if done)
        to-prd-issues
        develop
        Done
    end note
    
    note right of grill
        Interview → Context.md + ADRs
    end note
    
    note right of prd
        Read Context → PRD + issues
    end note
    
    note right of dev
        Red-green-refactor per issue
    end note
```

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
| Re-scaffold `/grill`, `/to-prd-issues`, `/tdd`, `/k8s-diagnose` into `.claude/skills/` — `npm install` already does this once automatically; use this to restore a deleted/customized skill (idempotent; `--force` to overwrite) | `npx ai-sm init [dir]` | `docker compose run --rm -it ai-sm init` |
| Interactive orchestrator — pick a workflow, fill in inputs, chain into the next stage | `npx ai-sm run` | `docker compose run --rm -it ai-sm run` |
| ...with the XState inspector | `npx ai-sm run --inspect` | `docker compose run --rm -it --service-ports ai-sm run --inspect` |
| Run one workflow non-interactively (`grill`, `to-prd-issues`, `develop`, `code-review`, `k8s-diagnose`) | `npx ai-sm start <workflow> --input '<json>'` | `docker compose run --rm ai-sm start <workflow> --input '<json>'` |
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
| **`claude`** installed and authenticated (`claude auth login`) | every `/grill`, `/to-prd-issues`, `/tdd`, `/k8s-diagnose` session | Yes |
| **`glab`** installed and authenticated, + `GITLAB_TOKEN` (e.g. via `.env-dev`) | GitLab work items (`/to-prd-issues`) and Merge Requests (`develop`) | No — omit either and `ai-sm` falls back to local-only issues + direct `git merge --no-ff`, no GitLab calls at all |
| **`kubectl`** installed and pointing at a valid context (`kubectl config current-context`) | `/k8s-diagnose`'s read-only cluster inspection | No — only needed if you use `/k8s-diagnose`; irrelevant to the other three skills |

### Two environments, same `ai-sm` underneath

| Environment | When to use | One-time setup |
|---|---|---|
| **devDependency / `npx`** (recommended) | `claude`/`git`/`glab` already installed and configured locally | `npm install --save-dev git+https://github.com/Clark06110/ai-state-manager.git` (optional — `npx github:Clark06110/ai-state-manager <command>` works even without installing it) |
| **Docker** | Those CLIs aren't installed/configured, or you want a reproducible environment (e.g. CI) — bundles `claude`/`git`/`glab`, no Node needed on the host | `docker compose build`, then `docker compose run --rm -it login` (one-time OAuth for `claude`, persisted in a volume) |

Either way, run it **from inside the target repo** (devDependency: literally `cd` there; Docker: bind-mount it as `/workspace`) — `workingDir` defaults to `process.cwd()`/`/workspace`, so `develop`'s `/tdd` sessions edit that repo's files directly. Drop a `.env-dev` (gitignored, see `.env-dev.example`) with `GITLAB_TOKEN=...` at the repo root and it's picked up automatically at startup (`process.loadEnvFile()`, no dependency needed) — no repo URL to configure, `glab` reads the project straight from `git remote -v`.

See `CLAUDE.md` for internal architecture notes.

## How skills stay synchronized

Each workflow has a **single WorkflowConfig** — all steps read/write from the same places:

```
dev-pipeline config:
├─ contextPath: docs/Context.md ← grill writes here, to-prd-issues reads here
├─ adrDir: docs/adr ← grill writes here, to-prd-issues reads here
├─ prdPath: docs/prd ← to-prd-issues writes here
├─ issuesDir: docs/issues ← to-prd-issues writes here, develop reads here
└─ k8sDiagnosisDir: docs/k8s-diagnosis ← k8s-diagnose writes here
```

No hardcoding in skills. Machine passes paths to each step. Easy to customize or extend.

## What gets created

When you run dev-pipeline, files go here:

```
your-repo/
├─ docs/
│  ├─ Context.md ← from grill (interview output)
│  ├─ adr/ ← ADR files from grill
│  ├─ prd/ ← PRD from to-prd-issues
│  ├─ issues/ ← Issue files from to-prd-issues
│  └─ k8s-diagnosis/ ← K8s reports (if you use k8s-diagnose)
├─ .claude/
│  └─ skills/ ← Scaffolded skills (grill, to-prd-issues, tdd, k8s-diagnose)
└─ src/ ← Code written by develop (implements issues)
```

All files readable by Claude in next run. Each step reads previous step's outputs.

## Building your own workflows

The pattern is simple: **one workflow = one state machine = one line of conduct**.

Example: social media pipeline

```typescript
// src/workflows/socialMediaPipeline.machine.ts
export const socialMediaPipelineMachine = setup({
  // ... actors for each skill
}).createMachine({
  initial: 'selectingStep',
  states: {
    selectingStep: {
      // Show menu: analyze | generate | post | done
    },
    analyzing: {
      // Run /analyze-platform skill
    },
    generating: {
      // Run /generate-content skill
    },
    posting: {
      // Run /schedule-posts skill
    },
    done: { type: 'final' }
  }
});

// Register in src/workflows/index.ts
export const workflowRegistry = {
  'social-media-pipeline': { machine: socialMediaPipelineMachine, ... },
  ...
};
```

Same principle as dev-pipeline: define steps, let user choose order, verify outputs, persist state.

## Prerequisites

| Requirement | Why | Mandatory? |
|---|---|---|
| **Node.js ≥ 20.6** | runs `ai-sm` itself | Yes |
| **`git`** + working `git remote` | branching, commits, pushes | Yes |
| **`claude` CLI** authenticated | every skill | Yes |
| **`glab`** + `GITLAB_TOKEN` | GitLab issues/MRs | No — falls back to local-only |
| **`kubectl`** | k8s-diagnose | No — only if using that workflow |

## License

Apache-2.0 — see [LICENSE](./LICENSE).
